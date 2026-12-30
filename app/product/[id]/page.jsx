"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Button, Chip, Tab, Tabs } from "@heroui/react";
import {
  ArrowLeft,
  Heart,
  MessageCircle,
  Minus,
  Plus,
  Scale,
  Share2,
  ShoppingCart,
  Star,
  Truck,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useProduct, useRelatedProducts } from "@/lib/firestore/products/read";
import { useProductReviews } from "@/lib/firestore/reviews/read";
import { createReview } from "@/lib/firestore/reviews/write";
import { useCartStore } from "@/lib/store/cartStore";
import { useWishlistStore } from "@/lib/store/wishlistStore";
import { useCompareStore } from "@/lib/store/compareStore";
import { useRecentlyViewedStore } from "@/lib/store/recentlyViewedStore";
import { useTranslation } from "@/lib/hooks/useTranslation";
import { normalizeSizeChart } from "@/lib/shop/discovery";
import {
  PLACEHOLDER_IMAGE,
  deliveryFor,
  effectivePrice,
  findVariant,
  formatRs,
  hasSale,
  productImage,
  ratingSummary,
  useShopSettings,
  variantOptions,
  variantSkuFor,
  whatsappLink,
} from "@/lib/storefront";
import Header from "../../components/Header";
import StorefrontFooter from "../../components/StorefrontFooter.jsx";
import { useModules } from "@/lib/cms/useStorefrontCms";
import LoadingSpinner from "../../components/LoadingSpinner";
import ProductCard from "../../shop/components/ProductCard";
import ProductReviews, { Rating } from "../../shop/components/ProductReviews";
import SizeChart from "../../components/SizeChart";
import BackInStockForm from "../../components/BackInStockForm";
import RecentlyViewed from "../../components/RecentlyViewed";
import CompareTray from "../../components/CompareTray";

function ReviewForm({ product }) {
  const { user } = useAuth();
  const [rating, setRating] = useState(5);
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [orderId, setOrderId] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (user?.displayName) setName((n) => n || user.displayName);
  }, [user?.displayName]);

  if (done) {
    return (
      <p className="text-green-700 dark:text-green-400 font-medium py-4">
        Thank you! Your review was submitted and will appear after shop approval.
      </p>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createReview({
        productId: product.id,
        name: name.trim(),
        rating,
        comment,
        orderId: orderId.trim(),
        phone: phone.trim(),
      });
      setDone(true);
      toast.success("Review submitted for approval");
    } catch (error) {
      toast.error(error.message || "Could not submit review");
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    "w-full border border-gray-300 dark:border-gray-600 dark:bg-gray-800 rounded-lg px-3 py-2";

  return (
    <form onSubmit={submit} className="mt-8 border-t border-gray-200 dark:border-gray-700 pt-6 space-y-4">
      <h3 className="font-semibold text-gray-900 dark:text-gray-100">Write a review</h3>
      {!user && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          No account needed — reviews are checked by the shop before they appear.
        </p>
      )}
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Your rating">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value} star${value > 1 ? "s" : ""}`}
            onClick={() => setRating(value)}
            className="p-1"
          >
            <Star
              className={`w-7 h-7 ${value <= rating ? "text-orange-400 fill-current" : "text-gray-300"}`}
            />
          </button>
        ))}
        <span className="ml-2 text-sm text-gray-500">{rating} / 5</span>
      </div>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Your name *"
        aria-label="Your name"
        required
        maxLength={120}
        autoComplete="name"
        className={`${inputCls} sm:max-w-sm`}
      />
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="How is the quality, size and delivery?"
        aria-label="Your review"
        rows={3}
        required
        minLength={3}
        maxLength={2000}
        className={inputCls}
      />
      <details className="text-sm">
        <summary className="cursor-pointer text-gray-600 dark:text-gray-400">
          Bought this from us? Add your order number to get a “Verified purchase” badge (optional)
        </summary>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <input
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            placeholder="Order number"
            aria-label="Order number (optional)"
            className={inputCls}
          />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Mobile used for the order"
            aria-label="Mobile number used for the order (optional)"
            inputMode="tel"
            autoComplete="tel"
            className={inputCls}
          />
        </div>
        <p className="text-xs text-gray-400 mt-2">
          Used only to verify the purchase — your mobile number is not shown or stored with the review.
        </p>
      </details>
      <Button type="submit" color="primary" isLoading={submitting}>
        Submit Review
      </Button>
    </form>
  );
}

function ProductContent() {
  const { id } = useParams();
  const router = useRouter();
  const { data: product, isLoading, error } = useProduct(id);
  const { data: reviews = [] } = useProductReviews(product?.id);
  const { data: related = [] } = useRelatedProducts(product, 4);
  const { settings } = useShopSettings();
  const { modules } = useModules();
  const addItem = useCartStore((s) => s.addItem);
  const toggleWishlist = useWishlistStore((s) => s.toggleItem);
  const isLiked = useWishlistStore((s) => (product ? s.isWishlisted(product.id) : false));
  const toggleCompare = useCompareStore((s) => s.toggleItem);
  const isComparing = useCompareStore((s) => (product ? s.isComparing(product.id) : false));
  const recordView = useRecentlyViewedStore((s) => s.recordView);
  const t = useTranslation();

  const [selectedImage, setSelectedImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [size, setSize] = useState(null);
  const [color, setColor] = useState(null);
  const [imageError, setImageError] = useState({});
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const [zoomScale, setZoomScale] = useState(1);

  const { sizes, colors } = useMemo(
    () => variantOptions(product),
    [product]
  );
  const variant = useMemo(
    () => (product ? findVariant(product, size, color) : null),
    [product, size, color]
  );

  useEffect(() => {
    setSelectedImage(0);
    setImageError({});
    setQuantity(1);
    setSize(sizes.length === 1 ? sizes[0] : null);
    setColor(colors.length === 1 ? colors[0] : null);
    // Reset only when the product changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id]);

  useEffect(() => {
    if (product?.id) {
      recordView({
        id: product.id, name: product.name,
        price: Number(product.price) || 0,
        salePrice: hasSale(product) ? Number(product.salePrice) : null,
        imageURL: productImage(product),
        stock: Number(product.stock) || 0,
        categoryId: product.categoryId || null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id]);

  useEffect(() => {
    if (!isZoomed) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setIsZoomed(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isZoomed]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <div className="flex justify-center items-center min-h-[60vh]">
          <LoadingSpinner size="lg" />
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <div className="container mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
            {error ? "Error Loading Product" : "Product Not Found"}
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            This product may have been removed or does not exist.
          </p>
          <div className="flex gap-4 justify-center">
            <Button onClick={() => router.back()} variant="bordered">
              Go Back
            </Button>
            <Button as={Link} href="/shop" color="primary">
              Browse Products
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const images =
    Array.isArray(product.imageURLs) && product.imageURLs.length
      ? product.imageURLs
      : [productImage(product)];
  const priceSource = variant?.price ? { ...product, price: variant.price, salePrice: variant.salePrice ?? product.salePrice } : product;
  const displayPrice = effectivePrice(priceSource);
  const onSale = hasSale(priceSource);
  const discountPercent = onSale
    ? Math.round(((Number(priceSource.price) - displayPrice) / Number(priceSource.price)) * 100)
    : 0;
  const stock =
    variant?.stock != null ? Number(variant.stock) || 0 : Number(product.stock) || 0;
  const rating = ratingSummary(reviews, product);
  const delivery = deliveryFor(displayPrice * quantity, settings);
  const variantSku = variantSkuFor(product, size, color);
  const needsSize = sizes.length > 0 && !size;
  const needsColor = colors.length > 0 && !color;

  const addToCart = () => {
    if (needsSize || needsColor) {
      toast.error(
        `Please select ${[needsSize && "size", needsColor && "colour"].filter(Boolean).join(" and ")}`
      );
      return false;
    }
    if (stock <= 0) {
      toast.error("This item is out of stock");
      return false;
    }
    addItem({
      id: product.id,
      name: product.name,
      price: Number(priceSource.price) || 0,
      salePrice: onSale ? Number(priceSource.salePrice) : null,
      qty: Math.min(quantity, stock),
      image: images[0] || PLACEHOLDER_IMAGE,
      size,
      color,
      variantSku,
      sizes,
      colors,
      stock,
      categoryId: product.categoryId || null,
      hasVariants: Array.isArray(product.variants) && product.variants.length > 0,
    });
    return true;
  };

  const whatsappOrder = modules.whatsapp ? whatsappLink(
    settings,
    `Namaste ${settings.shopName}, I want to order:\n- ${product.name}${size ? ` (Size: ${size})` : ""}${color ? ` (Colour: ${color})` : ""} x${quantity} — ${formatRs(displayPrice * quantity)}\n${typeof window !== "undefined" ? window.location.href : ""}`
  ) : null;

  const optionPicker = (label, options, value, onPick) =>
    options.length > 0 && (
      <div>
        <p className="font-medium text-gray-900 dark:text-gray-100 mb-2">
          {label}
          {value && <span className="text-gray-500 font-normal">: {value}</span>}
        </p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
          {options.map((option) => {
            const optionVariant = findVariant(
              product,
              label === "Size" ? option : size,
              label === "Colour" ? option : color
            );
            const optionOut =
              optionVariant?.stock != null && Number(optionVariant.stock) <= 0;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={value === option}
                disabled={optionOut}
                onClick={() => onPick(option)}
                className={`min-w-11 px-3 py-2 rounded-lg border-2 text-sm font-medium transition-colors disabled:opacity-40 disabled:line-through ${
                  value === option
                    ? "border-blue-600 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300"
                    : "border-gray-300 dark:border-gray-600 hover:border-gray-400"
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>
    );

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900" suppressHydrationWarning>
      <Header />
      <div className="container mx-auto px-4 py-8 pb-28 md:pb-8">
        <Link
          href="/shop"
          className="inline-flex items-center text-blue-600 dark:text-blue-400 hover:underline mb-6"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          {t.backToShop || "Back to Shop"}
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="space-y-4">
            <div
              className="group bg-gray-100 dark:bg-gray-800 rounded-lg p-4 h-96 flex items-center justify-center relative overflow-hidden cursor-zoom-in"
              onClick={() => { setZoomScale(1); setIsZoomed(true); }}
              onMouseMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setZoomOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`);
              }}
              title="Hover to magnify, click for fullscreen zoom"
            >
              <img
                src={imageError[selectedImage] ? PLACEHOLDER_IMAGE : images[selectedImage]}
                alt={product.name}
                style={{ transformOrigin: zoomOrigin }}
                className="max-h-full max-w-full object-contain transition-transform duration-200 md:group-hover:scale-[1.8]"
                onError={() =>
                  setImageError((prev) => ({ ...prev, [selectedImage]: true }))
                }
              />
              {onSale && (
                <span className="absolute top-4 left-4 bg-red-500 text-white px-3 py-1 rounded-full text-sm font-bold">
                  -{discountPercent}% OFF
                </span>
              )}
            </div>
            {images.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-2">
                {images.map((url, index) => (
                  <button
                    key={`${url}-${index}`}
                    type="button"
                    onClick={() => setSelectedImage(index)}
                    aria-label={`View image ${index + 1}`}
                    className={`shrink-0 w-20 h-20 rounded-lg overflow-hidden border-2 ${
                      selectedImage === index
                        ? "border-blue-500"
                        : "border-gray-200 dark:border-gray-700"
                    }`}
                  >
                    <img
                      src={imageError[index] ? PLACEHOLDER_IMAGE : url}
                      alt=""
                      className="w-full h-full object-cover"
                      loading="lazy"
                      onError={() =>
                        setImageError((prev) => ({ ...prev, [index]: true }))
                      }
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {isZoomed && (
            <div
              className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
              onClick={() => setIsZoomed(false)}
              role="dialog"
              aria-label="Product image zoom"
            >
              <button
                type="button"
                className="absolute top-4 right-4 text-white text-3xl"
                onClick={() => setIsZoomed(false)}
                aria-label="Close zoom"
              >
                ×
              </button>
              <img
                src={imageError[selectedImage] ? PLACEHOLDER_IMAGE : images[selectedImage]}
                alt={product.name}
                style={{ transform: `scale(${zoomScale})`, transformOrigin: zoomOrigin }}
                className={`max-h-full max-w-full object-contain transition-transform ${zoomScale > 1 ? "cursor-zoom-out" : "cursor-zoom-in"}`}
                onMouseMove={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setZoomOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomScale((z) => (z > 1 ? 1 : 2));
                }}
              />
              <span className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/80 text-sm">
                Click image to {zoomScale > 1 ? "zoom out" : "zoom in"} · Esc to close
              </span>
            </div>
          )}

          <div className="space-y-6">
            <div>
              <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                {product.name}
              </h1>
              <div className="flex items-center flex-wrap gap-4">
                {modules.reviews && (rating ? (
                  <Rating rating={rating.average} ratingCount={rating.count} />
                ) : (
                  <span className="text-sm text-gray-500">No reviews yet</span>
                ))}
                <Chip color={stock > 0 ? "success" : "danger"} variant="flat">
                  {stock > 0 ? `${t.inStock || "In Stock"} (${stock})` : (t.outOfStock || "Out of Stock")}
                </Chip>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <span className="text-3xl font-bold text-gray-900 dark:text-gray-100">
                {formatRs(displayPrice)}
              </span>
              {onSale && (
                <>
                  <span className="text-xl text-gray-500 line-through">
                    {formatRs(priceSource.price)}
                  </span>
                  <Chip color="danger" variant="flat">
                    -{discountPercent}% OFF
                  </Chip>
                </>
              )}
            </div>

            {product.description && (
              <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                {product.description}
              </p>
            )}

            {optionPicker("Size", sizes, size, setSize)}
            {optionPicker("Colour", colors, color, setColor)}

            {stock > 0 && (
              <div className="flex items-center gap-4">
                <span className="font-medium text-gray-900 dark:text-gray-100">Quantity:</span>
                <div className="flex items-center border border-gray-300 dark:border-gray-600 rounded-lg">
                  <Button
                    size="sm"
                    variant="light"
                    isIconOnly
                    aria-label="Decrease quantity"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    isDisabled={quantity <= 1}
                  >
                    <Minus className="w-4 h-4" />
                  </Button>
                  <span className="px-4 py-2 font-medium">{quantity}</span>
                  <Button
                    size="sm"
                    variant="light"
                    isIconOnly
                    aria-label="Increase quantity"
                    onClick={() => setQuantity(Math.min(stock, quantity + 1))}
                    isDisabled={quantity >= stock}
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <Button
                color="primary"
                size="lg"
                className="flex-1 min-w-40"
                startContent={<ShoppingCart className="w-5 h-5" />}
                onClick={() => addToCart() && toast.success("Added to cart!")}
                isDisabled={stock <= 0}
              >
                {stock <= 0 ? (t.outOfStock || "Out of Stock") : (t.addToCart || "Add to Cart")}
              </Button>
              <Button
                size="lg"
                className="flex-1 min-w-40 bg-green-600 text-white hover:bg-green-700"
                onClick={() => addToCart() && router.push("/checkout")}
                isDisabled={stock <= 0}
              >
                {t.buyNow || "Buy Now"}
              </Button>
              {modules.wishlist && (
              <Button
                variant="bordered"
                size="lg"
                isIconOnly
                aria-label={isLiked ? "Remove from wishlist" : "Add to wishlist"}
                onClick={() => {
                  toggleWishlist({
                    id: product.id,
                    name: product.name,
                    price: Number(product.price) || 0,
                    salePrice: hasSale(product) ? Number(product.salePrice) : null,
                    imageURL: images[0] || PLACEHOLDER_IMAGE,
                    categoryId: product.categoryId,
                    sizes,
                    colors,
                    stock,
                    sku: product.sku || null,
                    hasVariants: Array.isArray(product.variants) && product.variants.length > 0,
                  });
                  toast.success(isLiked ? "Removed from wishlist" : "Added to wishlist");
                }}
              >
                <Heart
                  className={`w-5 h-5 ${isLiked ? "text-red-500 fill-current" : "text-gray-500"}`}
                />
              </Button>
              )}
              <Button
                variant="bordered"
                size="lg"
                isIconOnly
                aria-label="Copy product link"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(window.location.href);
                    toast.success("Link copied!");
                  } catch {}
                }}
              >
                <Share2 className="w-5 h-5" />
              </Button>
            </div>

            <Button
              variant="bordered"
              size="lg"
              aria-pressed={isComparing}
              startContent={<Scale className={`w-5 h-5 ${isComparing ? "text-blue-600" : ""}`} />}
              onClick={() => {
                const result = toggleCompare({
                  id: product.id, name: product.name,
                  price: Number(product.price) || 0,
                  salePrice: hasSale(product) ? Number(product.salePrice) : null,
                  imageURL: images[0] || PLACEHOLDER_IMAGE, stock,
                  categoryName: product.categoryName || "",
                  brandName: product.brandName || product.brand || "",
                  sizes, colors, sku: product.sku || null,
                  rating: product.rating || 0, reviewCount: product.reviewCount || 0,
                  description: product.description || "",
                });
                toast[result === "full" ? "error" : "success"](
                  result === "full" ? "Compare holds up to 4 products"
                    : result === "added" ? "Added to compare" : "Removed from compare");
              }}
            >
              {t.navCompare || "Compare"}
            </Button>

            {stock <= 0 && <BackInStockForm product={product} />}

            {whatsappOrder && (
              <Button
                as="a"
                href={whatsappOrder}
                target="_blank"
                rel="noreferrer"
                size="lg"
                variant="bordered"
                className="w-full border-green-600 text-green-700 dark:text-green-400"
                startContent={<MessageCircle className="w-5 h-5" />}
              >
                Order on WhatsApp
              </Button>
            )}

            <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-4 space-y-2 text-sm">
              {modules.delivery && (
              <p className="flex items-center gap-2 text-gray-700 dark:text-gray-300">
                <Truck className="w-4 h-4" />
                Delivery:{" "}
                <strong>{delivery.fee ? formatRs(delivery.fee) : "Free"}</strong>
                {delivery.threshold > 0 &&
                  (delivery.isFree
                    ? " (free-delivery threshold reached)"
                    : ` — free above ${formatRs(delivery.threshold)}`)}
              </p>
              )}
              <p className="text-gray-600 dark:text-gray-400">
                Pay with {modules.cod ? "Cash on Delivery, " : ""}eSewa, FonePay or Khalti QR at checkout.{" "}
                <Link href="/shipping" className="text-blue-600 hover:underline">
                  Delivery info
                </Link>{" "}
                ·{" "}
                <Link href="/returns" className="text-blue-600 hover:underline">
                  Exchange / returns
                </Link>
              </p>
            </div>

            <Tabs aria-label="Product details" className="w-full">
              <Tab key="details" title="Details">
                <div className="grid grid-cols-2 gap-4 pt-4">
                  <div>
                    <p className="text-sm text-gray-500">Category</p>
                    <p className="font-medium">{product.categoryName || "—"}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-500">Brand</p>
                    <p className="font-medium">{product.brandName || product.brand || "—"}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-500">SKU</p>
                    <p className="font-medium font-mono text-sm">{variantSku}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-500">Availability</p>
                    <p className={`font-medium ${stock > 0 ? "text-green-600" : "text-red-600"}`}>
                      {stock > 0 ? `${stock} in stock` : "Out of stock"}
                    </p>
                  </div>
                  {(sizes.length > 0 || colors.length > 0) && (
                    <div className="col-span-2">
                      <p className="text-sm text-gray-500">Options</p>
                      <p className="font-medium">
                        {[sizes.length && `Sizes: ${sizes.join(", ")}`, colors.length && `Colours: ${colors.join(", ")}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  )}
                </div>
              </Tab>
              <Tab key="shipping" title="Shipping">
                <div className="pt-4 space-y-3 text-gray-700 dark:text-gray-300">
                  <div className="flex items-center justify-between">
                    <span>Delivery charge</span>
                    <span className="font-medium">
                      {delivery.fee ? formatRs(delivery.fee) : "Free"}
                    </span>
                  </div>
                  {delivery.threshold > 0 && (
                    <div className="flex items-center justify-between">
                      <span>Free delivery above</span>
                      <span className="font-medium">{formatRs(delivery.threshold)}</span>
                    </div>
                  )}
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Cash on Delivery available. See{" "}
                    <Link href="/shipping" className="text-blue-600 hover:underline">
                      shipping page
                    </Link>{" "}
                    for details.
                  </p>
                </div>
              </Tab>
              {normalizeSizeChart(product.sizeChart) && (
                <Tab key="size-chart" title={t.sizeChart || "Size Chart"}>
                  <SizeChart chart={product.sizeChart} title={t.sizeChart || "Size Chart"} />
                </Tab>
              )}
              {modules.reviews && (
                <Tab key="reviews" title={`Reviews (${reviews.length})`}>
                  <div className="pt-4">
                    <ProductReviews reviews={reviews} />
                    <ReviewForm product={product} />
                  </div>
                </Tab>
              )}
            </Tabs>
          </div>
        </div>

        {related.length > 0 && (
          <section className="mt-16">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-6">
              {t.youMayAlsoLike || "You May Also Like"}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {related.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        )}

        <RecentlyViewed excludeId={product.id} title={t.recentlyViewed || "Recently Viewed"} />
      </div>

      <CompareTray />
      <StorefrontFooter />

      {/* Sticky mobile buy bar */}
      <div className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-700 px-4 py-3 flex items-center gap-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)]">
        <div className="min-w-0">
          <p className="font-bold text-gray-900 dark:text-gray-100 leading-tight">
            {formatRs(displayPrice)}
          </p>
          {onSale && (
            <p className="text-xs text-gray-400 line-through leading-tight">
              {formatRs(priceSource.price)}
            </p>
          )}
        </div>
        <Button
          color="primary"
          className="flex-1"
          isDisabled={stock <= 0}
          onClick={() => addToCart() && toast.success("Added to cart!")}
        >
          {t.addToCart || "Add to Cart"}
        </Button>
        <Button
          className="flex-1 bg-green-600 text-white"
          isDisabled={stock <= 0}
          onClick={() => addToCart() && router.push("/checkout")}
        >
          {t.buyNow || "Buy Now"}
        </Button>
      </div>
    </div>
  );
}

export default function ProductPage() {
  return <ProductContent />;
}
