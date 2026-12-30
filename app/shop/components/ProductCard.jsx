"use client";

import { ShoppingCart, Heart, Scale } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import Link from "next/link";
import { useCartStore } from "@/lib/store/cartStore";
import { useWishlistStore } from "@/lib/store/wishlistStore";
import { useCompareStore } from "@/lib/store/compareStore";
import { useTranslation } from "@/lib/hooks/useTranslation";
import {
  PLACEHOLDER_IMAGE,
  effectivePrice,
  formatRs,
  hasSale,
  productImage,
  ratingSummary,
  variantOptions,
  variantSkuFor,
} from "@/lib/storefront";
import { Rating } from "./ProductReviews";
import { useModules } from "@/lib/cms/useStorefrontCms";

export default function ProductCard({ product, variant = "default" }) {
  const addItem = useCartStore((s) => s.addItem);
  const toggleWishlist = useWishlistStore((s) => s.toggleItem);
  const isWishlisted = useWishlistStore((s) => s.isWishlisted(product.id));
  const toggleCompare = useCompareStore((s) => s.toggleItem);
  const isComparing = useCompareStore((s) => s.isComparing(product.id));
  const t = useTranslation();
  const [imgError, setImgError] = useState(false);

  const price = Number(product.price) || 0;
  const displayPrice = effectivePrice(product);
  const onSale = hasSale(product);
  const discountPercent = onSale ? Math.round(((price - displayPrice) / price) * 100) : 0;
  const image = imgError ? PLACEHOLDER_IMAGE : productImage(product);
  const stock = Number(product.stock) || 0;
  const { sizes, colors, variants } = variantOptions(product);
  const needsOptions = sizes.length > 0 || colors.length > 0;
  const rating = ratingSummary([], product);
  const { modules } = useModules();

  const handleAddToCart = () => {
    if (stock <= 0) return;
    addItem({
      id: product.id,
      name: product.name,
      price,
      salePrice: onSale ? Number(product.salePrice) : null,
      qty: 1,
      image,
      size: null,
      color: null,
      variantSku: variantSkuFor(product, null, null),
      sizes,
      colors,
      stock,
      categoryId: product.categoryId || null,
      hasVariants: variants.length > 0,
    });
    toast.success("Added to cart!");
  };

  const handleWishlist = () => {
    toggleWishlist({
      id: product.id,
      name: product.name,
      price,
      salePrice: onSale ? Number(product.salePrice) : null,
      imageURL: image,
      categoryId: product.categoryId,
      sizes,
      colors,
      stock,
      sku: product.sku || null,
      hasVariants: variants.length > 0,
    });
    toast.success(isWishlisted ? "Removed from wishlist" : "Added to wishlist");
  };

  const handleCompare = () => {
    const result = toggleCompare({
      id: product.id, name: product.name, price,
      salePrice: onSale ? Number(product.salePrice) : null,
      imageURL: image, stock,
      categoryName: product.categoryName || "",
      brandName: product.brandName || product.brand || "",
      sizes, colors, sku: product.sku || null,
      rating: product.rating || 0, reviewCount: product.reviewCount || 0,
      description: product.description || "",
    });
    toast[result === "full" ? "error" : "success"](
      result === "full" ? "Compare holds up to 4 products"
        : result === "added" ? "Added to compare" : "Removed from compare");
  };

  const compareButton = (className) => (
    <button
      type="button"
      onClick={handleCompare}
      aria-label={isComparing ? "Remove from compare" : "Add to compare"}
      aria-pressed={isComparing}
      title={t.navCompare || "Compare"}
      className={className}
    >
      <Scale className={`w-5 h-5 ${isComparing ? "text-blue-600" : "text-gray-500 dark:text-gray-400"}`} />
    </button>
  );

  const addButton = (className) =>
    needsOptions ? (
      <Link
        href={`/product/${product.id}`}
        className={`${className} inline-flex items-center justify-center`}
      >
        {t.chooseOptions || "Choose size / colour"}
      </Link>
    ) : (
      <button
        type="button"
        onClick={handleAddToCart}
        disabled={stock <= 0}
        className={`${className} inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed`}
      >
        <ShoppingCart className="w-4 h-4 mr-2" />
        {stock <= 0 ? (t.soldOut || "Sold Out") : (t.addToCart || "Add to cart")}
      </button>
    );

  const wishlistButton = (className) => modules.wishlist ? (
    <button
      type="button"
      onClick={handleWishlist}
      aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
      aria-pressed={isWishlisted}
      className={className}
    >
      <Heart
        className={`w-5 h-5 ${isWishlisted ? "text-red-500 fill-current" : "text-gray-500 dark:text-gray-400"}`}
      />
    </button>
  ) : null;

  const priceBlock = (sizeClass) => (
    <div className="flex items-center flex-wrap gap-x-2">
      <span className={`${sizeClass} font-bold text-gray-900 dark:text-gray-100`}>
        {formatRs(displayPrice)}
      </span>
      {onSale && (
        <span className="text-gray-400 line-through text-sm">{formatRs(price)}</span>
      )}
    </div>
  );

  if (variant === "featured" || variant === "list") {
    return (
      <div className="bg-white dark:bg-gray-800 p-4 rounded-xl border border-gray-200/80 dark:border-gray-700 flex flex-col md:flex-row gap-6 theme-transition">
        <div className="relative shrink-0 md:w-48">
          <Link href={`/product/${product.id}`}>
            <div className="bg-[#F7F8FA] dark:bg-gray-700 rounded-lg flex items-center justify-center p-4 h-full">
              <img
                src={image}
                alt={product.name}
                className="max-h-40 object-contain"
                loading="lazy"
                onError={() => setImgError(true)}
              />
            </div>
          </Link>
          {onSale && (
            <span className="absolute top-2 left-2 bg-red-500 text-white text-xs font-bold px-2 py-1 rounded-md">
              -{discountPercent}%
            </span>
          )}
        </div>
        <div className="grow">
          <Link href={`/product/${product.id}`}>
            <h3 className="font-bold text-lg mb-1 hover:text-blue-600 dark:hover:text-blue-400 text-gray-900 dark:text-gray-100">
              {product.name}
            </h3>
          </Link>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-3 line-clamp-2">
            {product.description}
          </p>
          <div className="flex items-center flex-wrap gap-x-4 gap-y-2 mb-3">
            {modules.reviews && (rating ? (
              <Rating rating={rating.average} ratingCount={rating.count} />
            ) : (
              <span className="text-sm text-gray-400">No reviews yet</span>
            ))}
            <span
              className={`text-sm font-semibold ${stock > 0 ? "text-green-600 dark:text-green-400" : "text-red-600"}`}
            >
              {stock > 0 ? (t.inStock || "In Stock") : (t.outOfStock || "Out of Stock")}
            </span>
            {(sizes.length > 0 || colors.length > 0) && (
              <span className="text-sm text-gray-500">
                {[sizes.join("/"), colors.join("/")].filter(Boolean).join(" · ")}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {priceBlock("text-xl")}
            <div className="flex flex-wrap gap-2">
              {addButton(
                "bg-blue-600 dark:bg-blue-700 text-white font-semibold px-4 py-2 rounded-lg hover:bg-blue-700 text-sm"
              )}
              {wishlistButton(
                "border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
              )}
              {compareButton(
                "border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-gray-800 p-4 rounded-xl border border-gray-200/80 dark:border-gray-700 flex flex-col justify-between h-full group hover:shadow-lg transition-all duration-300 theme-transition">
      <div>
        <Link href={`/product/${product.id}`}>
          <div className="bg-[#F7F8FA] dark:bg-gray-700 rounded-lg mb-4 flex items-center justify-center p-4 h-48 relative overflow-hidden">
            <img
              src={image}
              alt={product.name}
              className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300"
              loading="lazy"
              onError={() => setImgError(true)}
            />
            {onSale && (
              <span className="absolute top-2 left-2 bg-red-500 text-white text-xs font-bold px-2 py-1 rounded-md">
                -{discountPercent}%
              </span>
            )}
            {stock <= 0 && (
              <span className="absolute top-2 right-2 bg-gray-900 text-white text-xs font-bold px-2 py-1 rounded-md">
                Sold Out
              </span>
            )}
          </div>
        </Link>
        <Link href={`/product/${product.id}`}>
          <h4 className="font-bold text-base leading-tight mb-1 hover:text-blue-600 dark:hover:text-blue-400 text-gray-900 dark:text-gray-100">
            {product.name}
          </h4>
        </Link>
        {(product.brandName || product.brand) && (
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
            {product.brandName || product.brand}
          </p>
        )}
        <div className="mb-2">{priceBlock("text-lg")}</div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-2 line-clamp-2">
          {product.description}
        </p>
        {modules.reviews && (rating ? (
          <Rating rating={rating.average} ratingCount={rating.count} />
        ) : (
          <span className="text-xs text-gray-400">No reviews yet</span>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between gap-2">
        {addButton(
          "bg-blue-600 dark:bg-blue-700 text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-blue-700"
        )}
        <span className="flex items-center">
          {compareButton("p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700")}
          {wishlistButton("p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700")}
        </span>
      </div>
    </div>
  );
}
