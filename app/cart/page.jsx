"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardBody, Button } from "@heroui/react";
import { Minus, Plus, Trash2, ShoppingBag, MessageCircle } from "lucide-react";
import toast from "react-hot-toast";
import { cartLineKey, useCartStore } from "@/lib/store/cartStore";
import {
  PLACEHOLDER_IMAGE,
  deliveryFor,
  effectivePrice,
  formatRs,
  hasSale,
  useShopSettings,
  variantSkuFor,
  whatsappLink,
} from "@/lib/storefront";
import { Providers } from "../providers.jsx";
import Header from "../components/Header.jsx";
import { useModules } from "@/lib/cms/useStorefrontCms";
import { useProducts } from "@/lib/firestore/products/read";
import { crossSellProducts } from "@/lib/shop/crossSell";
import ProductCard from "../shop/components/ProductCard.jsx";

function CartContent() {
  const router = useRouter();
  const { items, updateQuantity, updateVariant, removeItem, clearCart } = useCartStore();
  const { settings } = useShopSettings();
  const { modules } = useModules();
  const { data: catalogue = [] } = useProducts({ storefront: true });
  const crossSell = crossSellProducts(catalogue, items, 4);
  const [mounted, setMounted] = useState(false);
  const [coupon, setCoupon] = useState("");

  useEffect(() => {
    setMounted(true);
    try {
      setCoupon(localStorage.getItem("couponCode") || "");
    } catch {}
  }, []);

  if (!mounted) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <div className="flex items-center justify-center py-24">
          <p className="text-gray-500">Loading cart...</p>
        </div>
      </div>
    );
  }

  const subtotal = items.reduce(
    (sum, item) => sum + effectivePrice(item) * (Number(item.qty ?? item.quantity) || 0),
    0
  );
  const delivery = modules.delivery ? deliveryFor(subtotal, settings) : { fee: 0, threshold: 0, remainingForFree: 0, isFree: true };
  const total = subtotal + delivery.fee;
  const itemCount = items.reduce((s, i) => s + (Number(i.qty ?? i.quantity) || 0), 0);

  const whatsappOrder = modules.whatsapp ? whatsappLink(
    settings,
    [
      `Namaste ${settings.shopName}, I want to order:`,
      ...items.map(
        (i) =>
          `- ${i.name}${i.size ? ` (Size: ${i.size})` : ""}${i.color ? ` (Colour: ${i.color})` : ""} x${i.qty ?? i.quantity} — ${formatRs(effectivePrice(i) * (i.qty ?? i.quantity))}`
      ),
      `Subtotal: ${formatRs(subtotal)}`,
      `Delivery: ${delivery.fee ? formatRs(delivery.fee) : "Free"}`,
      `Total: ${formatRs(total)}`,
    ].join("\n")
  ) : null;

  const saveCoupon = () => {
    try {
      if (coupon.trim()) localStorage.setItem("couponCode", coupon.trim().toUpperCase());
      else localStorage.removeItem("couponCode");
    } catch {}
    toast.success(coupon.trim() ? "Coupon will be checked at checkout" : "Coupon removed");
  };

  const changeVariant = (item, field, value) => {
    const size = field === "size" ? value || null : item.size;
    const color = field === "color" ? value || null : item.color;
    updateVariant(cartLineKey(item), {
      size,
      color,
      variantSku: item.hasVariants ? null : variantSkuFor({ id: item.id, sku: item.variantSku }, size, color),
    });
  };

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900 theme-transition">
      <Header />
      <div className="container mx-auto px-4 py-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold mb-2 text-gray-900 dark:text-gray-100">
            Shopping Cart
          </h1>
          <p className="text-gray-600 dark:text-gray-400">
            {itemCount} {itemCount === 1 ? "item" : "items"} in your cart
          </p>
        </div>

        {items.length === 0 ? (
          <Card className="shadow-sm bg-white dark:bg-gray-800">
            <CardBody className="text-center p-12">
              <ShoppingBag className="w-16 h-16 text-gray-400 mx-auto mb-4" />
              <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">
                Your cart is empty
              </h2>
              <p className="text-gray-600 dark:text-gray-400 mb-6">
                Start shopping to add items to your cart
              </p>
              <Button as={Link} href="/shop" color="primary" size="lg">
                Continue Shopping
              </Button>
            </CardBody>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              {items.map((item) => {
                const key = cartLineKey(item);
                const qty = Number(item.qty ?? item.quantity) || 0;
                const unit = effectivePrice(item);
                const atStockLimit = item.stock != null && item.stock > 0 && qty >= item.stock;
                return (
                  <Card key={key} className="shadow-sm bg-white dark:bg-gray-800">
                    <CardBody className="p-4">
                      <div className="flex gap-4">
                        <Link href={`/product/${item.id}`} className="shrink-0">
                          <img
                            src={item.image || item.imageURL || PLACEHOLDER_IMAGE}
                            alt={item.name}
                            className="w-20 h-20 object-cover rounded-lg"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = PLACEHOLDER_IMAGE;
                            }}
                          />
                        </Link>
                        <div className="flex-1 min-w-0">
                          <Link
                            href={`/product/${item.id}`}
                            className="font-semibold text-lg text-gray-900 dark:text-gray-100 hover:text-blue-600"
                          >
                            {item.name}
                          </Link>

                          {(item.sizes?.length > 0 || item.size) && (
                            <div className="flex items-center gap-2 mt-2">
                              <label
                                htmlFor={`size-${key}`}
                                className="text-sm text-gray-500 dark:text-gray-400"
                              >
                                Size
                              </label>
                              {item.sizes?.length > 0 ? (
                                <select
                                  id={`size-${key}`}
                                  value={item.size || ""}
                                  onChange={(e) => changeVariant(item, "size", e.target.value)}
                                  className="border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded-lg px-2 py-1 text-sm"
                                >
                                  <option value="">Select size</option>
                                  {item.sizes.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-sm font-medium">{item.size}</span>
                              )}
                            </div>
                          )}
                          {(item.colors?.length > 0 || item.color) && (
                            <div className="flex items-center gap-2 mt-2">
                              <label
                                htmlFor={`color-${key}`}
                                className="text-sm text-gray-500 dark:text-gray-400"
                              >
                                Colour
                              </label>
                              {item.colors?.length > 0 ? (
                                <select
                                  id={`color-${key}`}
                                  value={item.color || ""}
                                  onChange={(e) => changeVariant(item, "color", e.target.value)}
                                  className="border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded-lg px-2 py-1 text-sm"
                                >
                                  <option value="">Select colour</option>
                                  {item.colors.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-sm font-medium">{item.color}</span>
                              )}
                            </div>
                          )}
                          {item.variantSku && (
                            <p className="text-xs text-gray-400 mt-1">SKU: {item.variantSku}</p>
                          )}
                          {atStockLimit && (
                            <p className="text-xs text-amber-600 mt-1">
                              Only {item.stock} available
                            </p>
                          )}

                          <div className="flex items-center justify-between mt-3 flex-wrap gap-3">
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="bordered"
                                isIconOnly
                                onClick={() => updateQuantity(key, qty - 1)}
                                isDisabled={qty <= 1}
                                aria-label="Decrease quantity"
                              >
                                <Minus size={14} />
                              </Button>
                              <span className="w-8 text-center font-medium">{qty}</span>
                              <Button
                                size="sm"
                                variant="bordered"
                                isIconOnly
                                onClick={() => updateQuantity(key, qty + 1)}
                                isDisabled={atStockLimit}
                                aria-label="Increase quantity"
                              >
                                <Plus size={14} />
                              </Button>
                            </div>
                            <div className="text-right">
                              <p className="font-bold text-lg text-gray-900 dark:text-gray-100">
                                {formatRs(unit * qty)}
                              </p>
                              <p className="text-sm text-gray-600 dark:text-gray-400">
                                {formatRs(unit)} each
                                {hasSale(item) && (
                                  <span className="line-through ml-2 text-gray-400">
                                    {formatRs(item.price)}
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          color="danger"
                          variant="light"
                          isIconOnly
                          onClick={() => {
                            removeItem(key);
                            toast.success("Item removed from cart");
                          }}
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 size={16} />
                        </Button>
                      </div>
                    </CardBody>
                  </Card>
                );
              })}

              <div className="flex justify-end">
                <Button
                  variant="light"
                  color="danger"
                  onClick={() => {
                    if (confirm("Are you sure you want to clear your cart?")) {
                      clearCart();
                      toast.success("Cart cleared");
                    }
                  }}
                >
                  Clear Cart
                </Button>
              </div>
            </div>

            <div className="lg:col-span-1">
              <Card className="shadow-sm lg:sticky lg:top-24 bg-white dark:bg-gray-800">
                <CardBody className="p-6">
                  <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-gray-100">
                    Order Summary
                  </h3>

                  {delivery.threshold > 0 && (
                    <div className="mb-4">
                      <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                        {delivery.isFree
                          ? "You have free delivery."
                          : `Add ${formatRs(delivery.remainingForFree)} more for free delivery.`}
                      </p>
                      <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-green-500 transition-all"
                          style={{
                            width: `${Math.min(100, (subtotal / delivery.threshold) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {modules.coupons && (
                  <div className="flex gap-2 mb-5">
                    <input
                      value={coupon}
                      onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                      placeholder="Coupon code"
                      aria-label="Coupon code"
                      className="flex-1 min-w-0 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded-lg px-3 py-2 text-sm uppercase"
                    />
                    <Button variant="bordered" onClick={saveCoupon}>
                      Apply
                    </Button>
                  </div>
                  )}

                  <div className="space-y-3 mb-6">
                    <div className="flex justify-between text-gray-700 dark:text-gray-300">
                      <span>Subtotal ({itemCount} items)</span>
                      <span>{formatRs(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-gray-700 dark:text-gray-300">
                      <span>{modules.delivery ? "Delivery" : "Pickup"}</span>
                      <span className={delivery.fee ? "" : "text-green-600"}>
                        {delivery.fee ? formatRs(delivery.fee) : "Free"}
                      </span>
                    </div>
                    <div className="border-t border-gray-200 dark:border-gray-700 pt-3">
                      <div className="flex justify-between font-bold text-lg text-gray-900 dark:text-gray-100">
                        <span>Total</span>
                        <span>{formatRs(total)}</span>
                      </div>
                      {modules.coupons && (
                        <p className="text-xs text-gray-400 mt-1">
                          Coupon discount is calculated at checkout and shown in the confirmation.
                        </p>
                      )}
                    </div>
                  </div>

                  <Button
                    color="primary"
                    size="lg"
                    className="w-full"
                    onClick={() => router.push("/checkout")}
                  >
                    Proceed to Checkout
                  </Button>
                  {whatsappOrder && (
                    <Button
                      as="a"
                      href={whatsappOrder}
                      target="_blank"
                      rel="noreferrer"
                      size="lg"
                      className="w-full mt-3 bg-green-600 text-white hover:bg-green-700"
                      startContent={<MessageCircle size={18} />}
                    >
                      Order on WhatsApp
                    </Button>
                  )}
                  <Button as={Link} href="/shop" variant="light" className="w-full mt-3">
                    Continue Shopping
                  </Button>
                </CardBody>
              </Card>
            </div>
          </div>
        )}

        {items.length > 0 && crossSell.length > 0 && (
          <section className="mt-12" aria-label="Complete your look">
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">
              Complete your look
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {crossSell.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default function CartPage() {
  return (
    <Providers>
      <CartContent />
    </Providers>
  );
}
