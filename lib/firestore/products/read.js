"use client";

import useSWRSubscription from "swr/subscription";
import useSWR from "swr";
import { db } from "../firebase";
import { isLiveProduct, isPublishedAt } from "../../shop/discovery";
import {
  mergePrivateProductData, stripPrivateProductFields,
} from "../../shop/productPrivacy";
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  where,
  limit,
  getDocs,
  getDoc,
  doc,
} from "firebase/firestore";

function toMillis(value) {
  if (!value) return 0;
  if (typeof value === "number") return value;
  if (value.seconds) return value.seconds * 1000;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : 0;
}

function matchesFilters(p, filters) {
  if (filters.tenantId && p.tenantId !== filters.tenantId) return false;
  if (filters.status && filters.status !== "all" && p.status && p.status !== filters.status)
    return false;
  if (filters.categoryId && p.categoryId !== filters.categoryId) return false;
  if (filters.brandId && p.brandId !== filters.brandId) return false;
  return true;
}

/**
 * All products (no silent 100-item cap). Callers paginate in the UI
 * (shop "load more"); pass filters.limit only when a caller truly wants
 * a bounded list. Falls back to an unordered read + client filter/sort
 * if the ordered/filtered query needs a missing index or timestamp.
 */
export function useProducts(filters = {}) {
  const result = useSWRSubscription(
    ["products", JSON.stringify(filters)],
    (_, { next }) => {
      if (!db) {
        next(null, []);
        return () => {};
      }
      let unsub = () => {};
      let unsubPrivate = () => {};
      let fellBack = false;
      let lastSnapshot = null;
      let privateById = null;

      const emit = (snapshot) => {
        lastSnapshot = snapshot;
        let products = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        // costPrice/supplier live in productPrivate (staff-only). Admin
        // callers pass {includePrivate:true} to merge them back; everyone
        // else gets them stripped even from legacy pre-split docs.
        products = filters.includePrivate
          ? products.map((p) => mergePrivateProductData(p, privateById?.[p.id]))
          : products.map((p) => stripPrivateProductFields(p));
        products = products.filter((p) => matchesFilters(p, filters));
        // Scheduled publishing: storefront callers pass {storefront:true}
        // to hide future-publishAt products; admin lists omit it.
        if (filters.storefront) products = products.filter((p) => isLiveProduct(p));
        products.sort(
          (a, b) => toMillis(b.timestampCreate) - toMillis(a.timestampCreate)
        );
        if (filters.limit) products = products.slice(0, filters.limit);
        next(null, products);
      };

      const subscribe = (q) => {
        unsub = onSnapshot(q, emit, () => {
          if (fellBack) {
            next(null, []);
            return;
          }
          fellBack = true;
          subscribe(query(collection(db, "products")));
        });
      };

      if (filters.includePrivate) {
        unsubPrivate = onSnapshot(
          collection(db, "productPrivate"),
          (snap) => {
            privateById = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
            if (lastSnapshot) emit(lastSnapshot);
          },
          () => { privateById = {}; }
        );
      }
      try {
        const constraints = [orderBy("timestampCreate", "desc")];
        if (filters.tenantId) constraints.push(where("tenantId", "==", filters.tenantId));
        if (filters.status && filters.status !== "all")
          constraints.push(where("status", "==", filters.status));
        if (filters.categoryId)
          constraints.push(where("categoryId", "==", filters.categoryId));
        if (filters.brandId) constraints.push(where("brandId", "==", filters.brandId));
        if (filters.limit) constraints.push(limit(filters.limit));
        subscribe(query(collection(db, "products"), ...constraints));
      } catch {
        subscribe(query(collection(db, "products")));
      }
      return () => { unsub(); unsubPrivate(); };
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: true,
      dedupingInterval: 2000,
      fallbackData: [],
      keepPreviousData: true,
    }
  );

  return {
    data: result.data || [],
    error: result.error?.message,
    isLoading: result.data === undefined,
    refresh: result.mutate ? () => result.mutate() : undefined,
  };
}

function searchHaystack(p) {
  return [
    p.name,
    p.description,
    p.sku,
    p.categoryName,
    p.brandName,
    p.brand,
    ...(Array.isArray(p.tags) ? p.tags : []),
    ...(Array.isArray(p.sizes) ? p.sizes : []),
    ...(Array.isArray(p.colors) ? p.colors : []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** Search across the whole catalogue (no 50-item alphabetical cap). */
export function useProductSearch(searchTerm) {
  const term = (searchTerm || "").trim().toLowerCase();
  const { data, error, isLoading } = useSWR(
    term.length >= 1 ? ["product-search", term] : null,
    async () => {
      if (!db) return [];
      const snapshot = await getDocs(query(collection(db, "products")));
      const all = snapshot.docs.map((d) =>
        stripPrivateProductFields({ id: d.id, ...d.data() }));
      const words = term.split(/\s+/).filter(Boolean);
      return all
        .filter((p) => {
          if (!isLiveProduct(p)) return false;
          const hay = searchHaystack(p);
          return words.every((w) => hay.includes(w));
        })
        .sort((a, b) => {
          const score = (p) =>
            (p.name || "").toLowerCase().startsWith(term)
              ? 0
              : (p.name || "").toLowerCase().includes(term)
                ? 1
                : 2;
          return score(a) - score(b);
        });
    },
    { revalidateOnFocus: false, dedupingInterval: 500 }
  );

  return { data: data || [], error: error?.message, isLoading };
}

export function useProduct(id) {
  const { data, error, isLoading } = useSWR(
    id ? ["product", id] : null,
    async ([, productId]) => {
      if (!db) throw new Error("Database unavailable");
      const snap = await getDoc(doc(db, "products", productId));
      if (!snap.exists()) return null;
      const data = stripPrivateProductFields({ id: snap.id, ...snap.data() });
      // Scheduled for a future publishAt: hidden until it goes live.
      if (!isPublishedAt(data)) return null;
      return data;
    },
    { revalidateOnFocus: false, dedupingInterval: 2000 }
  );

  return { data: data || null, error: error?.message, isLoading };
}

/** Same-category first, then same-brand, then newest. Excludes the product. */
export function useRelatedProducts(product, max = 8) {
  const key = product?.id
    ? ["related-products", product.id, product.categoryId || "", product.brandId || ""]
    : null;
  const { data, error, isLoading } = useSWR(
    key,
    async () => {
      if (!db) return [];
      const snapshot = await getDocs(query(collection(db, "products")));
      const all = snapshot.docs
        .map((d) => stripPrivateProductFields({ id: d.id, ...d.data() }))
        .filter((p) => p.id !== product.id && isLiveProduct(p));
      const score = (p) =>
        (product.categoryId && p.categoryId === product.categoryId ? 2 : 0) +
        (product.brandId && p.brandId === product.brandId ? 1 : 0);
      return all
        .sort(
          (a, b) =>
            score(b) - score(a) ||
            toMillis(b.timestampCreate) - toMillis(a.timestampCreate)
        )
        .slice(0, max);
    },
    { revalidateOnFocus: false, dedupingInterval: 5000 }
  );

  return { data: data || [], error: error?.message, isLoading };
}
