"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { Heart, ShoppingCart, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import Header from "../components/Header.jsx";
import { useModules } from "@/lib/cms/useStorefrontCms";
import { useCartStore } from "@/lib/store/cartStore";
import { useWishlistStore } from "@/lib/store/wishlistStore";
import {
  PLACEHOLDER_IMAGE,
  effectivePrice,
  formatRs,
  hasSale,
  variantSkuFor,
} from "@/lib/storefront";

export default function WishlistPage() {
  const items = useWishlistStore((s) => s.items);
  const removeItem = useWishlistStore((s) => s.removeItem);
  const clearWishlist = useWishlistStore((s) => s.clearWishlist);
  const addItem = useCartStore((s) => s.addItem);
  const [mounted, setMounted] = useState(false);
  const { modules, isLoading: modulesLoading } = useModules();

  useEffect(() => setMounted(true), []);

  const moveToCart = (item) => {
    const needsOptions = (item.sizes?.length > 0) || (item.colors?.length > 0);
    if (needsOptions) {
      toast("Please choose size / colour on the product page");
      return;
    }
    if (item.stock != null && Number(item.stock) <= 0) {
      toast.error("This item is out of stock");
      return;
    }
    addItem({
      id: item.id,
      name: item.name,
      price: Number(item.price) || 0,
      salePrice: hasSale(item) ? Number(item.salePrice) : null,
      qty: 1,
      image: item.imageURL || item.image || PLACEHOLDER_IMAGE,
      size: null,
      color: null,
      variantSku: variantSkuFor({ id: item.id, sku: item.sku }, null, null),
      sizes: item.sizes,
      colors: item.colors,
      stock: item.stock ?? null,
      categoryId: item.categoryId || null,
      hasVariants: Boolean(item.hasVariants),
    });
    toast.success("Added to cart!");
  };

  if (!modulesLoading && !modules.wishlist) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <main className="container mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">Wishlist is turned off</h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">The shop has disabled the wishlist for now.</p>
          <Button as={Link} href="/shop" color="primary" size="lg">Browse Products</Button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <Header />
      <main className="container mx-auto px-4 py-8">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">
            My Wishlist
            {mounted && items.length > 0 && (
              <span className="text-lg font-normal text-gray-500 ml-2">
                ({items.length} {items.length === 1 ? "item" : "items"})
              </span>
            )}
          </h1>
          {mounted && items.length > 0 && (
            <Button
              variant="light"
              color="danger"
              onClick={() => {
                if (confirm("Clear your whole wishlist?")) clearWishlist();
              }}
            >
              Clear Wishlist
            </Button>
          )}
        </div>

        {!mounted ? (
          <p className="text-gray-500 py-16 text-center">Loading wishlist...</p>
        ) : items.length === 0 ? (
          <div className="text-center py-16">
            <Heart className="w-16 h-16 text-gray-300 mx-auto mb-4" />
            <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">
              Your wishlist is empty
            </h2>
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              Tap the heart on any product to save it here.
            </p>
            <Button as={Link} href="/shop" color="primary" size="lg">
              Browse Products
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {items.map((item) => {
              const needsOptions = item.sizes?.length > 0 || item.colors?.length > 0;
              return (
                <div
                  key={item.id}
                  className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4 flex flex-col"
                >
                  <Link href={`/product/${item.id}`}>
                    <div className="bg-gray-50 dark:bg-gray-700 rounded-lg h-44 flex items-center justify-center p-3 mb-3">
                      <img
                        src={item.imageURL || item.image || PLACEHOLDER_IMAGE}
                        alt={item.name}
                        className="max-h-full max-w-full object-contain"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = PLACEHOLDER_IMAGE;
                        }}
                      />
                    </div>
                    <h2 className="font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-600">
                      {item.name}
                    </h2>
                  </Link>
                  <p className="mt-1">
                    <span className="font-bold">{formatRs(effectivePrice(item))}</span>
                    {hasSale(item) && (
                      <span className="text-sm text-gray-400 line-through ml-2">
                        {formatRs(item.price)}
                      </span>
                    )}
                  </p>
                  {needsOptions && (
                    <p className="text-xs text-gray-500 mt-1">
                      {[item.sizes?.join("/"), item.colors?.join("/")]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  <div className="mt-4 flex gap-2 mt-auto pt-4">
                    {needsOptions ? (
                      <Button
                        as={Link}
                        href={`/product/${item.id}`}
                        color="primary"
                        className="flex-1"
                      >
                        Choose Options
                      </Button>
                    ) : (
                      <Button
                        color="primary"
                        className="flex-1"
                        startContent={<ShoppingCart size={16} />}
                        onClick={() => moveToCart(item)}
                      >
                        Add to Cart
                      </Button>
                    )}
                    <Button
                      variant="bordered"
                      isIconOnly
                      color="danger"
                      aria-label={`Remove ${item.name} from wishlist`}
                      onClick={() => {
                        removeItem(item.id);
                        toast.success("Removed from wishlist");
                      }}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
