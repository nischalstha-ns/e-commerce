import { db, auth } from "../firebase";
import {
  collection,
  doc,
  deleteField,
  serverTimestamp,
  query,
  where,
  getDocs,
  writeBatch,
} from "firebase/firestore";
import {
  normalizePublishAt, normalizeSizeChart,
} from "@/lib/shop/discovery";
import { splitProductPrivate } from "@/lib/shop/productPrivacy";

/**
 * Product write layer (admin data-entry).
 * Persists the full fancy-shop shape: sizes, colors and a variant matrix
 * (per-variant size/color/stock/price/SKU), tags/featured/status,
 * tags/featured/status, multi-image URLs. SKU is auto-generated when blank
 * and uniqueness-checked against the products collection before every save.
 *
 * FIELD-SPLIT: costPrice/supplier are NEVER written to the public
 * `products` doc (world-readable). They go to `productPrivate/{id}`
 * (staff-only rules) in the same batch, and every update scrubs any
 * legacy copies off the public doc with deleteField().
 */

export const PRODUCT_STATUSES = ["active", "draft", "archived"];

const cleanStr = (v) => (typeof v === "string" ? v.trim() : v ?? "");
const toNum = (v, fallback = null) => {
  if (v === "" || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const toInt = (v, fallback = 0) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const cleanList = (v) =>
  Array.isArray(v)
    ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))]
    : typeof v === "string"
      ? [...new Set(v.split(/[,|]/).map((x) => x.trim()).filter(Boolean))]
      : [];

export function slugifySkuPart(value, max = 10) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** e.g. ("Cotton Kurti", "Women") -> "WOM-COTTON-KURTI" base. */
export function generateSkuBase(name, categoryName) {
  const cat = slugifySkuPart(categoryName, 3) || "NFS";
  const words = slugifySkuPart(name, 18) || "ITEM";
  return `${cat}-${words}`;
}

export function variantSku(baseSku, size, color) {
  return [baseSku, slugifySkuPart(size, 6), slugifySkuPart(color, 8)].filter(Boolean).join("-");
}

async function findProductIdsBySku(sku) {
  const snap = await getDocs(query(collection(db, "products"), where("sku", "==", sku)));
  return snap.docs.map((d) => d.id);
}

/** Throws if `sku` is already used by a different product. */
export async function assertSkuUnique(sku, excludeId = null) {
  if (!db) throw new Error("Firebase not initialized");
  const ids = await findProductIdsBySku(sku);
  if (ids.some((id) => id !== excludeId)) {
    throw new Error(`SKU "${sku}" is already used by another product`);
  }
}

/** Return a SKU based on `base` that no other product uses (base, base-2, ...). */
export async function uniqueSku(base, excludeId = null) {
  if (!db) throw new Error("Firebase not initialized");
  const root = slugifySkuPart(base, 40) || "NFS-ITEM";
  for (let i = 1; i <= 200; i++) {
    const candidate = i === 1 ? root : `${root}-${i}`;
    const ids = await findProductIdsBySku(candidate);
    if (!ids.some((id) => id !== excludeId)) return candidate;
  }
  return `${root}-${Date.now().toString(36).toUpperCase()}`;
}

export function normalizeVariants(variants, baseSku, fallbackPrice) {
  if (!Array.isArray(variants)) return [];
  const seen = new Set();
  const out = [];
  for (const v of variants) {
    const size = cleanStr(v?.size);
    const color = cleanStr(v?.color);
    if (!size && !color) continue;
    let sku = slugifySkuPart(v?.sku, 48) || variantSku(baseSku, size, color);
    if (seen.has(sku)) {
      let i = 2;
      while (seen.has(`${sku}-${i}`)) i++;
      sku = `${sku}-${i}`;
    }
    seen.add(sku);
    out.push({
      size,
      color,
      sku,
      stock: toInt(v?.stock, 0),
      price: toNum(v?.price, null) > 0 ? toNum(v.price) : toNum(fallbackPrice, 0),
    });
  }
  return out;
}

/** Validate + normalise raw form/CSV data into the stored product shape. */
export function normalizeProductData(data = {}) {
  const name = cleanStr(data.name);
  if (!name) throw new Error("Product name is required");
  const price = toNum(data.price);
  if (!price || price <= 0) throw new Error(`Valid price is required for "${name}"`);
  const salePrice = toNum(data.salePrice, null);
  if (salePrice !== null && (salePrice <= 0 || salePrice >= price)) {
    throw new Error(`Sale price must be lower than price for "${name}"`);
  }
  const sizes = cleanList(data.sizes);
  const colors = cleanList(data.colors);
  const sku = slugifySkuPart(data.sku, 48);
  const variants = normalizeVariants(
    data.variants,
    sku || generateSkuBase(name, data.categoryName),
    price
  );
  const stock = variants.length
    ? variants.reduce((sum, v) => sum + v.stock, 0)
    : toInt(data.stock, 0);
  const costPrice = toNum(data.costPrice, null);
  return {
    name,
    nameNe: cleanStr(data.nameNe),
    sku,
    description: cleanStr(data.description),
    price,
    salePrice,
    costPrice: costPrice !== null && costPrice >= 0 ? costPrice : null,
    supplier: cleanStr(data.supplier),
    stock,
    sizes,
    colors,
    variants,
    categoryId: data.categoryId || null,
    categoryName: cleanStr(data.categoryName),
    brandId: data.brandId || null,
    brandName: cleanStr(data.brandName),
    status: PRODUCT_STATUSES.includes(data.status) ? data.status : "active",
    featured: Boolean(data.featured),
    tags: cleanList(data.tags),
    // Scheduled publishing + size chart (validated; invalid throws).
    publishAt: normalizePublishAt(data.publishAt),
    sizeChart: normalizeSizeChart(data.sizeChart),
    // Branch allocation is managed via /api/branches/transfer; preserve it
    // when present so a product edit never wipes branch stock.
    ...(data.branchStock && typeof data.branchStock === "object"
      ? { branchStock: data.branchStock } : {}),
  };
}

/**
 * Upload one admin image via the authenticated server route only
 * (/api/upload: media:create + MFA, magic-byte validation). No unsigned
 * preset fallback — that bypassed auth and file validation.
 */
export async function uploadAdminImage(file, folder = "products") {
  const safeFolder = /^[a-zA-Z0-9_-]{1,64}$/.test(folder) ? folder : "uploads";
  const token = auth?.currentUser
    ? await auth.currentUser.getIdToken().catch(() => null)
    : null;
  if (!token) throw new Error("Please sign in to upload");
  const form = new FormData();
  form.append("file", file);
  form.append("folder", safeFolder);
  const res = await fetch("/api/upload", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.url) throw new Error(body.error || `Upload failed (${res.status})`);
  return { url: body.url };
}

async function resolveImageURLs(data, files, folder) {
  let urls = cleanList(
    Array.isArray(data.imageURLs) ? data.imageURLs : data.imageURL ? [data.imageURL] : []
  ).filter((u) => /^https?:\/\//i.test(u));
  if (files?.length) {
    const uploaded = await Promise.all(files.map((f) => uploadAdminImage(f, folder)));
    urls = [...urls, ...uploaded.map((r) => r.url)];
  }
  return [...new Set(urls)];
}

export async function createNewProduct({ data, images = [] }) {
  if (!db) throw new Error("Firebase not initialized");
  const clean = normalizeProductData(data);
  if (clean.sku) await assertSkuUnique(clean.sku);
  else clean.sku = await uniqueSku(generateSkuBase(clean.name, clean.categoryName));
  // Variant SKUs derive from the final base SKU unless explicitly given.
  clean.variants = normalizeVariants(data.variants || [], clean.sku, clean.price);
  if (clean.variants.length) clean.stock = clean.variants.reduce((s, v) => s + v.stock, 0);
  const imageURLs = await resolveImageURLs(data, images, "products");
  const { publicData, privateData } = splitProductPrivate(clean);
  const productData = {
    ...publicData,
    imageURL: imageURLs[0] || null,
    imageURLs,
    rating: 0,
    reviewCount: 0,
    timestampCreate: serverTimestamp(),
    timestampUpdate: serverTimestamp(),
  };
  const docRef = doc(collection(db, "products"));
  const batch = writeBatch(db);
  batch.set(docRef, productData);
  batch.set(doc(db, "productPrivate", docRef.id), {
    ...privateData,
    timestampUpdate: serverTimestamp(),
  });
  await batch.commit();
  // Callers (admin form/list) still see cost/supplier merged in memory.
  return { id: docRef.id, ...productData, ...privateData };
}

export async function updateProduct({ id, data, newImages = [] }) {
  if (!db) throw new Error("Firebase not initialized");
  if (!id) throw new Error("Product ID is required");

  // Partial updates (inline price/stock, archive, bulk status) stay partial;
  // a full form save carries `name` and is validated/normalised whole.
  let updateData;
  if (data?.name !== undefined) {
    const clean = normalizeProductData(data);
    if (!clean.sku) throw new Error("SKU is required");
    await assertSkuUnique(clean.sku, id);
    updateData = { ...clean };
  } else {
    updateData = {};
    const allowed = [
      "sku", "description", "nameNe", "categoryId", "categoryName", "brandId",
      "brandName", "status", "supplier", "featured",
    ];
    for (const key of allowed) {
      if (data?.[key] !== undefined) updateData[key] = data[key];
    }
    if (data?.price !== undefined) {
      const price = toNum(data.price);
      if (!price || price <= 0) throw new Error("Valid price is required");
      updateData.price = price;
    }
    if (data?.salePrice !== undefined) {
      const sale = toNum(data.salePrice, null);
      updateData.salePrice = sale !== null && sale > 0 ? sale : null;
    }
    if (data?.costPrice !== undefined) updateData.costPrice = toNum(data.costPrice, null);
    if (data?.stock !== undefined) updateData.stock = toInt(data.stock, 0);
    if (data?.sizes !== undefined) updateData.sizes = cleanList(data.sizes);
    if (data?.colors !== undefined) updateData.colors = cleanList(data.colors);
    if (data?.tags !== undefined) updateData.tags = cleanList(data.tags);
    if (data?.variants !== undefined) {
      updateData.variants = normalizeVariants(data.variants, data.sku || "", data.price);
      updateData.stock = updateData.variants.reduce((s, v) => s + v.stock, 0);
    }
    if (updateData.sku) {
      updateData.sku = slugifySkuPart(updateData.sku, 48);
      await assertSkuUnique(updateData.sku, id);
    }
    if (updateData.status && !PRODUCT_STATUSES.includes(updateData.status)) {
      throw new Error(`Invalid status: ${updateData.status}`);
    }
  }

  if (data?.imageURLs !== undefined || data?.imageURL !== undefined || newImages.length) {
    const imageURLs = await resolveImageURLs(data, newImages, "products");
    updateData.imageURLs = imageURLs;
    updateData.imageURL = imageURLs[0] || null;
  }
  // Field-split: private values go to productPrivate/{id}; the public
  // update always scrubs legacy costPrice/supplier off the public doc.
  const hasPrivate = updateData.costPrice !== undefined || updateData.supplier !== undefined;
  const { publicData, privateData } = splitProductPrivate(updateData);
  publicData.costPrice = deleteField();
  publicData.supplier = deleteField();
  publicData.timestampUpdate = serverTimestamp();
  const batch = writeBatch(db);
  batch.update(doc(db, "products", id), publicData);
  if (hasPrivate) {
    // Only overwrite the private fields this save actually carried, so a
    // supplier-only partial edit never nulls the stored cost price.
    const privatePatch = { timestampUpdate: serverTimestamp() };
    if (updateData.costPrice !== undefined) privatePatch.costPrice = privateData.costPrice;
    if (updateData.supplier !== undefined) privatePatch.supplier = privateData.supplier;
    batch.set(doc(db, "productPrivate", id), privatePatch, { merge: true });
  }
  await batch.commit();
  return { id, ...updateData };
}

export async function deleteProduct({ id }) {
  if (!db) throw new Error("Firebase not initialized");
  if (!id) throw new Error("Product ID is required");
  const batch = writeBatch(db);
  batch.delete(doc(db, "products", id));
  batch.delete(doc(db, "productPrivate", id));
  await batch.commit();
  return { success: true };
}

/** Clone a product as a draft with a fresh unique SKU. */
export async function duplicateProduct(product) {
  if (!product) throw new Error("Product is required");
  const { id, timestampCreate, timestampUpdate, rating, reviewCount, ...rest } = product;
  const base = `${slugifySkuPart(product.sku, 36) || generateSkuBase(product.name, product.categoryName)}-COPY`;
  const sku = await uniqueSku(base);
  return createNewProduct({
    data: {
      ...rest,
      name: `${product.name} (Copy)`,
      sku,
      status: "draft",
      variants: (product.variants || []).map((v) => ({ ...v, sku: "" })),
    },
    images: [],
  });
}

/**
 * Create many products (CSV import / bulk grid). Sequential so auto-SKU
 * uniqueness sees earlier rows. Returns per-row results; never throws for
 * a single bad row.
 */
export async function createManyProducts(rows, onProgress) {
  const results = [];
  for (let i = 0; i < rows.length; i++) {
    try {
      const created = await createNewProduct({ data: rows[i], images: [] });
      results.push({ index: i, ok: true, id: created.id, sku: created.sku, name: created.name });
    } catch (err) {
      results.push({ index: i, ok: false, name: rows[i]?.name || `Row ${i + 1}`, error: err.message });
    }
    onProgress?.(i + 1, rows.length);
  }
  return results;
}

/** Bulk patch (status/archive), chunked under Firestore batch limits. */
export async function updateManyProducts(ids, patch) {
  if (!db) throw new Error("Firebase not initialized");
  if (patch?.status && !PRODUCT_STATUSES.includes(patch.status)) {
    throw new Error(`Invalid status: ${patch.status}`);
  }
  const { publicData } = splitProductPrivate(patch || {});
  for (let i = 0; i < ids.length; i += 400) {
    const batch = writeBatch(db);
    for (const id of ids.slice(i, i + 400)) {
      batch.update(doc(db, "products", id), {
        ...publicData,
        costPrice: deleteField(),
        supplier: deleteField(),
        timestampUpdate: serverTimestamp(),
      });
    }
    await batch.commit();
  }
  return { success: true, count: ids.length };
}

export async function deleteManyProducts(ids) {
  if (!db) throw new Error("Firebase not initialized");
  // Two deletes per product (public + private) -> chunk at 200.
  for (let i = 0; i < ids.length; i += 200) {
    const batch = writeBatch(db);
    for (const id of ids.slice(i, i + 200)) {
      batch.delete(doc(db, "products", id));
      batch.delete(doc(db, "productPrivate", id));
    }
    await batch.commit();
  }
  return { success: true, count: ids.length };
}
