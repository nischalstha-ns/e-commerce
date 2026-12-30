"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LayoutGrid, List, RefreshCw, Search, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useProducts, useProductSearch } from "@/lib/firestore/products/read";
import { useCategories } from "@/lib/firestore/categories/read";
import { useBrands } from "@/lib/firestore/brands/read";
import { effectivePrice, formatRs, hasSale, variantOptions } from "@/lib/storefront";
import LoadingSpinner from "../components/LoadingSpinner";
import Header from "../components/Header.jsx";
import ProductCard from "./components/ProductCard";
import ShopHeader from "./components/ShopHeader";
import ShopSidebar from "./components/ShopSidebar";
import CompareTray from "../components/CompareTray";
import RecentlyViewed from "../components/RecentlyViewed";
import { isLiveProduct } from "@/lib/shop/discovery";

const PAGE_SIZE = 24;
const DEFAULT_FILTERS = {
  category: null,
  brand: null,
  priceRange: [0, 100000],
  availability: null,
  size: null,
  color: null,
  saleOnly: false,
};

function filtersFromParams(params) {
  const min = Number(params?.get("min"));
  const max = Number(params?.get("max"));
  return {
    category: params?.get("category") || null,
    brand: params?.get("brand") || null,
    priceRange: [
      Number.isFinite(min) && min > 0 ? min : 0,
      Number.isFinite(max) && max > 0 ? max : 100000,
    ],
    availability: params?.get("availability") || null,
    size: params?.get("size") || null,
    color: params?.get("color") || null,
    saleOnly: params?.get("sale") === "1",
  };
}

function ShopContent() {
  const { userRole, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [searchTerm, setSearchTerm] = useState(
    () => searchParams?.get("search") || searchParams?.get("q") || ""
  );
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm);
  const [filters, setFilters] = useState(() => filtersFromParams(searchParams));
  const [sortBy, setSortBy] = useState(() => searchParams?.get("sort") || "newest");
  const [viewMode, setViewMode] = useState("grid");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [mounted, setMounted] = useState(false);
  const firstUrlSync = useRef(true);

  const { data: products, isLoading, refresh } = useProducts({ storefront: true });
  const { data: searchResults, isLoading: searchLoading } =
    useProductSearch(debouncedSearch);
  const { data: categories } = useCategories();
  const { data: brands } = useBrands();

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(t);
  }, [searchTerm]);

  // Filters live in the URL so a filtered view is shareable / survives back.
  useEffect(() => {
    if (firstUrlSync.current) {
      firstUrlSync.current = false;
      return;
    }
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("search", debouncedSearch);
    if (filters.category) params.set("category", filters.category);
    if (filters.brand) params.set("brand", filters.brand);
    if (filters.availability) params.set("availability", filters.availability);
    if (filters.size) params.set("size", filters.size);
    if (filters.color) params.set("color", filters.color);
    if (filters.saleOnly) params.set("sale", "1");
    if (filters.priceRange[0] > 0) params.set("min", String(filters.priceRange[0]));
    if (filters.priceRange[1] !== 100000) params.set("max", String(filters.priceRange[1]));
    if (sortBy !== "newest") params.set("sort", sortBy);
    const qs = params.toString();
    router.replace(qs ? `/shop?${qs}` : "/shop", { scroll: false });
  }, [debouncedSearch, filters, sortBy, router]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [debouncedSearch, filters, sortBy]);

  useEffect(() => {
    if (!authLoading && userRole === "shop") router.replace("/admin/products");
  }, [userRole, authLoading, router]);

  const handleFilterChange = useCallback((patch) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleClearFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    setSearchTerm("");
    setSortBy("newest");
  }, []);

  const { sizes, colors } = useMemo(() => {
    const sizeSet = new Set();
    const colorSet = new Set();
    for (const p of products || []) {
      const opts = variantOptions(p);
      opts.sizes.forEach((s) => sizeSet.add(s));
      opts.colors.forEach((c) => colorSet.add(c));
    }
    return { sizes: [...sizeSet].sort(), colors: [...colorSet].sort() };
  }, [products]);

  const filtered = useMemo(() => {
    const base = debouncedSearch ? searchResults : products;
    const list = (base || []).filter((product) => {
      if (!isLiveProduct(product)) return false;
      if (filters.category && product.categoryId !== filters.category) return false;
      if (filters.brand && product.brandId !== filters.brand) return false;
      if (filters.availability === "in-stock" && !(Number(product.stock) > 0)) return false;
      if (filters.availability === "out-of-stock" && Number(product.stock) > 0) return false;
      if (filters.saleOnly && !hasSale(product)) return false;
      if (filters.size && !variantOptions(product).sizes.includes(filters.size)) return false;
      if (filters.color && !variantOptions(product).colors.includes(filters.color)) return false;
      const price = effectivePrice(product);
      if (price < filters.priceRange[0] || price > filters.priceRange[1]) return false;
      return true;
    });
    const time = (p) =>
      p.timestampCreate?.seconds ? p.timestampCreate.seconds * 1000 : 0;
    const realRating = (p) =>
      Number(p.reviewCount) > 0 ? Number(p.rating) || 0 : 0;
    return [...list].sort((a, b) => {
      switch (sortBy) {
        case "price-low":
          return effectivePrice(a) - effectivePrice(b);
        case "price-high":
          return effectivePrice(b) - effectivePrice(a);
        case "name":
          return (a.name || "").localeCompare(b.name || "");
        case "rating":
          return realRating(b) - realRating(a);
        default:
          return time(b) - time(a);
      }
    });
  }, [debouncedSearch, searchResults, products, filters, sortBy]);

  const chips = useMemo(() => {
    const out = [];
    const nameOf = (list, id) => list?.find((x) => x.id === id)?.name || id;
    if (debouncedSearch)
      out.push({ key: "search", label: `Search: ${debouncedSearch}`, clear: () => setSearchTerm("") });
    if (filters.category)
      out.push({ key: "category", label: nameOf(categories, filters.category), clear: () => handleFilterChange({ category: null }) });
    if (filters.brand)
      out.push({ key: "brand", label: nameOf(brands, filters.brand), clear: () => handleFilterChange({ brand: null }) });
    if (filters.size)
      out.push({ key: "size", label: `Size: ${filters.size}`, clear: () => handleFilterChange({ size: null }) });
    if (filters.color)
      out.push({ key: "color", label: `Colour: ${filters.color}`, clear: () => handleFilterChange({ color: null }) });
    if (filters.availability)
      out.push({ key: "availability", label: filters.availability === "in-stock" ? "In stock" : "Out of stock", clear: () => handleFilterChange({ availability: null }) });
    if (filters.saleOnly)
      out.push({ key: "sale", label: "On sale", clear: () => handleFilterChange({ saleOnly: false }) });
    if (filters.priceRange[0] > 0 || filters.priceRange[1] !== 100000)
      out.push({
        key: "price",
        label: `${formatRs(filters.priceRange[0])} – ${formatRs(filters.priceRange[1])}`,
        clear: () => handleFilterChange({ priceRange: [0, 100000] }),
      });
    return out;
  }, [debouncedSearch, filters, categories, brands, handleFilterChange]);

  if (!mounted || authLoading) {
    return (
      <div className="bg-white dark:bg-gray-900 min-h-screen">
        <Header />
        <main className="container mx-auto px-4 py-6">
          <LoadingSpinner size="lg" label="Loading shop..." />
        </main>
      </div>
    );
  }
  if (userRole === "shop") return <LoadingSpinner size="lg" label="Redirecting..." />;

  const visible = filtered.slice(0, visibleCount);
  const busy = isLoading || (debouncedSearch && searchLoading);

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-gray-900">
      <Header />
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex items-start gap-3">
          <ShopHeader
            searchTerm={searchTerm}
            onSearch={setSearchTerm}
            sortBy={sortBy}
            onSortChange={setSortBy}
            categories={categories}
            brands={brands}
            filters={filters}
            onFilterChange={handleFilterChange}
          />
          <button
            type="button"
            onClick={() => refresh && refresh()}
            className="p-3 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700"
            title="Refresh products"
            aria-label="Refresh products"
          >
            <RefreshCw className="w-5 h-5 text-gray-600 dark:text-gray-400" />
          </button>
        </div>

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-4" aria-label="Active filters">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                className="inline-flex items-center gap-1 bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200 text-sm font-medium px-3 py-1.5 rounded-full hover:bg-blue-200"
              >
                {chip.label}
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-sm text-blue-600 dark:text-blue-400 hover:underline font-medium px-2"
            >
              Clear all
            </button>
          </div>
        )}

        <main className="mt-8 grid grid-cols-1 lg:grid-cols-4 gap-6">
          <aside className="lg:col-span-1">
            <ShopSidebar
              filters={filters}
              onFilterChange={handleFilterChange}
              onClearFilters={handleClearFilters}
              categories={categories}
              brands={brands}
              sizes={sizes}
              colors={colors}
            />
          </aside>

          <section className="lg:col-span-3">
            {busy ? (
              <div className="flex justify-center py-12">
                <LoadingSpinner size="lg" label="Loading products..." />
              </div>
            ) : filtered.length > 0 ? (
              <>
                <div className="mb-6 flex items-center justify-between gap-4">
                  <p className="text-gray-600 dark:text-gray-400 text-sm">
                    Showing {visible.length} of {filtered.length}{" "}
                    {filtered.length === 1 ? "product" : "products"}
                  </p>
                  <div className="flex items-center gap-1" role="group" aria-label="View mode">
                    <button
                      type="button"
                      onClick={() => setViewMode("grid")}
                      aria-pressed={viewMode === "grid"}
                      aria-label="Grid view"
                      className={`p-2 rounded-lg ${viewMode === "grid" ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-600"}`}
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("list")}
                      aria-pressed={viewMode === "list"}
                      aria-label="List view"
                      className={`p-2 rounded-lg ${viewMode === "list" ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-600"}`}
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div
                  className={
                    viewMode === "grid"
                      ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
                      : "grid grid-cols-1 gap-4"
                  }
                >
                  {visible.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      variant={viewMode === "list" ? "list" : "default"}
                    />
                  ))}
                </div>

                {visibleCount < filtered.length && (
                  <div className="text-center mt-10">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                      className="bg-blue-600 text-white font-semibold px-8 py-3 rounded-lg hover:bg-blue-700"
                    >
                      Load More ({filtered.length - visibleCount} remaining)
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-white dark:bg-gray-800 rounded-xl p-12 text-center">
                <div className="w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Search className="w-8 h-8 text-gray-400" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">
                  No products found
                </h3>
                <p className="text-gray-500 dark:text-gray-400 mb-4">
                  Try a different search or clear the filters.
                </p>
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  Clear all filters
                </button>
              </div>
            )}
          </section>
        </main>
        <RecentlyViewed />
      </div>
      <CompareTray />
    </div>
  );
}

export default function ShopPage() {
  return (
    <div suppressHydrationWarning>
      <Suspense fallback={<LoadingSpinner />}>
        <ShopContent />
      </Suspense>
    </div>
  );
}
