"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { cartLineKey, useCartStore } from "@/lib/store/cartStore";
import {
  PLACEHOLDER_IMAGE,
  deliveryFor,
  effectivePrice,
  formatRs,
  hasSale,
  isValidNepalPhone,
  normalizeNepalPhone,
  useShopSettings,
  whatsappLink,
} from "@/lib/storefront";
import { Button, Input, Textarea } from "@heroui/react";
import {
  ShoppingBag,
  CreditCard,
  Truck,
  Banknote,
  QrCode,
  CheckCircle2,
  MessageCircle,
} from "lucide-react";
import toast from "react-hot-toast";
import Header from "../components/Header";
import LoyaltyBalance, { useLoyaltyBalance } from "../components/LoyaltyBalance";
import { useModules } from "@/lib/cms/useStorefrontCms";
import { checkoutGates } from "@/lib/cms/storefront";

const PAYMENT_METHODS = [
  { value: "cod", label: "Cash on Delivery", hint: "Pay cash when your order arrives", icon: Banknote },
  { value: "esewa", label: "eSewa QR", hint: "Scan the shop QR and pay now", icon: QrCode, qrKey: "esewaQrUrl", idKey: "esewaId" },
  { value: "fonepay", label: "FonePay QR", hint: "Scan with your banking app", icon: QrCode, qrKey: "fonepayQrUrl", idKey: "fonepayId" },
  { value: "khalti", label: "Khalti QR", hint: "Scan the shop QR and pay now", icon: QrCode, qrKey: "khaltiQrUrl", idKey: "khaltiId" },
];

export default function CheckoutPage() {
  const { user } = useAuth();
  const { items, clearCart } = useCartStore();
  const { settings } = useShopSettings();
  const { modules, isLoading: modulesLoading } = useModules();
  const gates = checkoutGates(modules);
  const [mounted, setMounted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [placed, setPlaced] = useState(null);
  const [errors, setErrors] = useState({});
  const loyalty = useLoyaltyBalance();
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    district: "",
    city: "",
    address: "",
    landmark: "",
    notes: "",
    paymentMethod: "cod",
    paymentReference: "",
    couponCode: "",
    loyaltyPoints: "",
  });

  useEffect(() => {
    setMounted(true);
    try {
      const saved = localStorage.getItem("couponCode");
      if (saved) setForm((f) => ({ ...f, couponCode: saved }));
      const savedCustomer = JSON.parse(localStorage.getItem("checkoutCustomer") || "null");
      if (savedCustomer) setForm((f) => ({ ...f, ...savedCustomer }));
    } catch {}
  }, []);

  useEffect(() => {
    if (user?.email) setForm((f) => (f.email ? f : { ...f, email: user.email }));
    if (user?.displayName) setForm((f) => (f.name ? f : { ...f, name: user.displayName }));
  }, [user?.email, user?.displayName]);

  const subtotal = useMemo(
    () =>
      items.reduce(
        (s, i) => s + effectivePrice(i) * (Number(i.qty ?? i.quantity) || 0),
        0
      ),
    [items]
  );
  const delivery = gates.delivery
    ? deliveryFor(subtotal, settings, { district: form.district, city: form.city })
    : { fee: 0, threshold: 0, remainingForFree: 0, isFree: true, zone: null };
  const total = subtotal + delivery.fee;
  const availableMethods = PAYMENT_METHODS.filter(
    (m) =>
      (gates.cod || m.value !== "cod") &&
      (!settings.enabledPaymentMethods || settings.enabledPaymentMethods.includes(m.value))
  );
  const selectedPayment = PAYMENT_METHODS.find((m) => m.value === form.paymentMethod);
  const qrUrl = selectedPayment?.qrKey ? settings[selectedPayment.qrKey] : "";
  const payId = selectedPayment?.idKey ? settings[selectedPayment.idKey] : "";

  useEffect(() => {
    if (
      availableMethods.length &&
      form.paymentMethod !== "stripe" &&
      !availableMethods.some((m) => m.value === form.paymentMethod)
    ) {
      setForm((f) => ({ ...f, paymentMethod: availableMethods[0].value }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.enabledPaymentMethods, gates.cod]);

  // Abandoned-cart capture: once a valid phone is typed, save the cart
  // server-side (debounced) so the shop can follow up if the order is
  // not placed. Placing the order marks it converted.
  const [cartSessionId] = useState(() => {
    try {
      let id = localStorage.getItem("abandonedCartSession");
      if (!id || !/^[A-Za-z0-9_-]{8,80}$/.test(id)) {
        id = `cart_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
        localStorage.setItem("abandonedCartSession", id);
      }
      return id;
    } catch {
      return `cart_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
  });
  useEffect(() => {
    if (!items.length || !isValidNepalPhone(form.phone) || placed) return undefined;
    const timer = setTimeout(() => {
      fetch("/api/abandoned-cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: cartSessionId,
          name: form.name.trim(),
          phone: normalizeNepalPhone(form.phone),
          email: form.email.trim(),
          district: form.district.trim(),
          city: form.city.trim(),
          items: items.map((i) => ({
            productId: i.id, name: i.name, price: Number(i.price) || 0,
            salePrice: hasSale(i) ? Number(i.salePrice) : null,
            qty: Number(i.qty ?? i.quantity) || 1,
            size: i.size || null, color: i.color || null,
            variantSku: i.variantSku || null, imageURL: i.imageURL || i.image || null,
          })),
        }),
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [items, form.phone, form.name, form.email, form.district, form.city, cartSessionId, placed]);

  const set = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setErrors((err) => ({ ...err, [field]: undefined }));
  };

  const validate = () => {
    const next = {};
    if (!form.name.trim()) next.name = "Please enter your full name";
    if (!isValidNepalPhone(form.phone))
      next.phone = "Enter a valid Nepal mobile number (98/97/96XXXXXXXX)";
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
      next.email = "Enter a valid email or leave it blank";
    if (!form.district.trim()) next.district = "District is required";
    if (!form.city.trim()) next.city = "City / area is required";
    if (!form.address.trim()) next.address = "Delivery address is required";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (items.length === 0) return;
    if (!validate()) {
      toast.error("Please fix the highlighted fields");
      return;
    }
    setIsSubmitting(true);
    try {
      const phone = normalizeNepalPhone(form.phone);
      const customerInfo = {
        name: form.name.trim(),
        email: form.email.trim() || user?.email || "",
        phone,
        district: form.district.trim(),
        city: form.city.trim(),
        address: form.address.trim(),
        landmark: form.landmark.trim(),
        notes: form.notes.trim(),
        guest: !user,
      };
      const orderItems = items.map((item) => ({
        id: item.id,
        productId: item.id,
        name: item.name,
        price: Number(item.price) || 0,
        salePrice: hasSale(item) ? Number(item.salePrice) : null,
        qty: Number(item.qty ?? item.quantity) || 1,
        quantity: Number(item.qty ?? item.quantity) || 1,
        image: item.image || item.imageURL || PLACEHOLDER_IMAGE,
        imageURL: item.imageURL || item.image || PLACEHOLDER_IMAGE,
        size: item.size || null,
        color: item.color || null,
        variantSku: item.variantSku || null,
      }));

      if (form.paymentMethod === "stripe") {
        if (!user) throw new Error("Please sign in to pay by card, or choose Cash on Delivery / QR");
        const token = await user.getIdToken().catch(() => null);
        const response = await fetch("/api/checkout", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            items: orderItems,
            customerEmail: customerInfo.email,
            customerInfo,
            couponCode: gates.coupons ? form.couponCode.trim().toUpperCase() || undefined : undefined,
          loyaltyPoints: gates.loyalty && Number(form.loyaltyPoints) > 0 ? Math.floor(Number(form.loyaltyPoints)) : undefined,
            loyaltyPoints: gates.loyalty && Number(form.loyaltyPoints) > 0 ? Math.floor(Number(form.loyaltyPoints)) : undefined,
            deliveryFee: delivery.fee,
            abandonedCartId: cartSessionId,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Payment session failed");
        window.location.href = data.url;
        return;
      }

      // Guest-friendly: token is sent only when signed in. The server
      // re-prices items and decides delivery/coupon; client totals are hints.
      const token = user ? await user.getIdToken().catch(() => null) : null;
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          items: orderItems,
          customerInfo,
          paymentMethod: form.paymentMethod,
          paymentReference: form.paymentReference.trim() || undefined,
          couponCode: gates.coupons ? form.couponCode.trim().toUpperCase() || undefined : undefined,
          loyaltyPoints: gates.loyalty && Number(form.loyaltyPoints) > 0 ? Math.floor(Number(form.loyaltyPoints)) : undefined,
          deliveryFee: delivery.fee,
          abandonedCartId: cartSessionId,
          subtotal,
          total,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Failed to place order");

      try {
        localStorage.setItem(
          "checkoutCustomer",
          JSON.stringify({
            name: customerInfo.name,
            phone,
            district: customerInfo.district,
            city: customerInfo.city,
            address: customerInfo.address,
            landmark: customerInfo.landmark,
          })
        );
        localStorage.removeItem("couponCode");
      } catch {}

      setPlaced({
        id: data.id || data.orderId || "",
        total: Number(data.total) > 0 ? Number(data.total) : total,
        discount: Number(data.discount) || 0,
        loyaltyRedeemed: Number(data.loyaltyRedeemed) || 0,
        deliveryFee: Number(data.deliveryFee) || 0,
        phone,
        paymentMethod: form.paymentMethod,
        items: orderItems,
      });
      clearCart();
      toast.success("Order placed successfully!");
    } catch (error) {
      toast.error(error.message || "Failed to place order");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <p className="text-center text-gray-500 py-24">Loading checkout...</p>
      </div>
    );
  }

  if (placed) {
    const confirmLink = gates.whatsapp ? whatsappLink(
      settings,
      `Namaste ${settings.shopName}, I just placed order ${placed.id || ""} (${formatRs(placed.total)}). My mobile: ${placed.phone}. Please confirm.`
    ) : null;
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <div className="container mx-auto px-4 py-16 max-w-xl text-center">
          <CheckCircle2 className="w-16 h-16 text-green-500 mx-auto mb-4" />
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-3">
            Order placed!
          </h1>
          {placed.id && (
            <p className="text-gray-600 dark:text-gray-400">
              Order number: <span className="font-mono font-semibold">{placed.id}</span>
            </p>
          )}
          <p className="text-gray-600 dark:text-gray-400 mt-2">
            Total: <span className="font-semibold">{formatRs(placed.total)}</span>
            {placed.discount > 0 && (
              <span className="text-green-600"> (saved {formatRs(placed.discount)}{placed.loyaltyRedeemed ? ` incl. ${placed.loyaltyRedeemed} loyalty points` : ""})</span>
            )}
            {placed.paymentMethod === "cod"
              ? " — please keep cash ready on delivery."
              : " — the shop will verify your QR payment."}
          </p>
          <p className="text-sm text-gray-500 mt-2">
            The shop will call {placed.phone} to confirm your order.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center mt-8">
            <Button
              as={Link}
              href={`/track-order?orderId=${encodeURIComponent(placed.id)}&phone=${encodeURIComponent(placed.phone)}`}
              color="primary"
              size="lg"
            >
              Track Order
            </Button>
            {confirmLink && (
              <Button
                as="a"
                href={confirmLink}
                target="_blank"
                rel="noreferrer"
                size="lg"
                className="bg-green-600 text-white"
                startContent={<MessageCircle size={18} />}
              >
                Confirm on WhatsApp
              </Button>
            )}
            <Button as={Link} href="/shop" variant="bordered" size="lg">
              Continue Shopping
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <div className="container mx-auto px-4 py-16 text-center">
          <ShoppingBag className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
            Your cart is empty
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            Add something to your cart before checkout.
          </p>
          <Button as={Link} href="/shop" color="primary" size="lg">
            Browse Products
          </Button>
        </div>
      </div>
    );
  }

  if (!modulesLoading && !gates.guestCheckout && !user) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <div className="container mx-auto px-4 py-16 max-w-xl text-center">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
            Please sign in to check out
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            Guest checkout is turned off — sign in or create an account to place your order.
            Your cart is saved.
          </p>
          <div className="flex gap-3 justify-center">
            <Button as={Link} href="/login?redirect=/checkout" color="primary" size="lg">
              Sign In
            </Button>
            <Button as={Link} href="/sign-up?redirect=/checkout" variant="bordered" size="lg">
              Create Account
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const fieldError = (field) =>
    errors[field] ? <p className="text-sm text-red-600 mt-1">{errors[field]}</p> : null;

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <Header />
      <div className="container mx-auto px-4 py-8">
        <h1 className="text-3xl font-bold mb-2 text-gray-900 dark:text-gray-100">Checkout</h1>
        <p className="text-gray-600 dark:text-gray-400 mb-8">
          {user
            ? "Confirm your delivery details and place your order."
            : "No account needed — just your name, mobile number and delivery address."}
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <form onSubmit={handleSubmit} className="lg:col-span-2 space-y-6" noValidate>
            <section className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm">
              <div className="flex items-center gap-2 mb-4">
                <Truck className="w-5 h-5 text-blue-600" />
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                  {gates.delivery ? "Delivery Information" : "Your Information (pickup from shop)"}
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Input label="Full Name *" placeholder="Your full name" value={form.name} onChange={set("name")} autoComplete="name" />
                  {fieldError("name")}
                </div>
                <div>
                  <Input
                    label="Mobile Number *"
                    placeholder="98XXXXXXXX"
                    inputMode="tel"
                    value={form.phone}
                    onChange={set("phone")}
                    autoComplete="tel"
                  />
                  {fieldError("phone")}
                </div>
                <div>
                  <Input label="District *" placeholder="e.g. Kathmandu" value={form.district} onChange={set("district")} />
                  {fieldError("district")}
                </div>
                <div>
                  <Input label="City / Area *" placeholder="e.g. Baneshwor" value={form.city} onChange={set("city")} />
                  {fieldError("city")}
                </div>
                <div className="sm:col-span-2">
                  <Input label="Delivery Address *" placeholder="Street, house / shop, ward" value={form.address} onChange={set("address")} autoComplete="street-address" />
                  {fieldError("address")}
                </div>
                <Input label="Landmark (optional)" placeholder="Near..." value={form.landmark} onChange={set("landmark")} />
                <div>
                  <Input label="Email (optional)" type="email" placeholder="your@email.com" value={form.email} onChange={set("email")} autoComplete="email" />
                  {fieldError("email")}
                </div>
                <div className="sm:col-span-2">
                  <Textarea
                    label="Order Note (optional)"
                    placeholder="Anything the shop should know?"
                    value={form.notes}
                    onChange={set("notes")}
                    minRows={2}
                  />
                </div>
              </div>
            </section>

            <section className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm">
              <div className="flex items-center gap-2 mb-4">
                <CreditCard className="w-5 h-5 text-blue-600" />
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                  Payment Method
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Payment method">
                {availableMethods.map((method) => {
                  const Icon = method.icon;
                  const selected = form.paymentMethod === method.value;
                  return (
                    <label
                      key={method.value}
                      className={`flex items-start gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all ${
                        selected
                          ? "border-green-500 bg-green-50 dark:bg-green-900/20"
                          : "border-gray-200 dark:border-gray-700 hover:border-gray-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="paymentMethod"
                        value={method.value}
                        checked={selected}
                        onChange={set("paymentMethod")}
                        className="mt-1 w-4 h-4 text-green-600"
                      />
                      <Icon className="w-6 h-6 text-gray-700 dark:text-gray-300 shrink-0" />
                      <span>
                        <span className="block font-semibold text-gray-900 dark:text-gray-100">
                          {method.label}
                        </span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">
                          {method.hint}
                        </span>
                      </span>
                    </label>
                  );
                })}
                {process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY && (
                  <label
                    className={`flex items-start gap-3 p-4 rounded-xl border-2 cursor-pointer ${
                      form.paymentMethod === "stripe"
                        ? "border-blue-500 bg-blue-50 dark:bg-blue-900/20"
                        : "border-gray-200 dark:border-gray-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="stripe"
                      checked={form.paymentMethod === "stripe"}
                      onChange={set("paymentMethod")}
                      className="mt-1 w-4 h-4"
                    />
                    <CreditCard className="w-6 h-6 shrink-0" />
                    <span>
                      <span className="block font-semibold">Pay Online (Card)</span>
                      <span className="block text-xs text-gray-500">Sign-in required</span>
                    </span>
                  </label>
                )}
              </div>

              {selectedPayment?.qrKey && (
                <div className="mt-5 border border-dashed border-gray-300 dark:border-gray-600 rounded-xl p-5 text-center">
                  <p className="font-semibold text-gray-900 dark:text-gray-100">
                    Pay {formatRs(total)} with {selectedPayment.label}
                  </p>
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt={`${selectedPayment.label} QR code`}
                      className="w-52 h-52 object-contain mx-auto my-4 bg-white rounded-lg p-2"
                    />
                  ) : (
                    <div className="w-52 h-52 mx-auto my-4 bg-gray-100 dark:bg-gray-700 rounded-lg flex flex-col items-center justify-center text-gray-500 px-4">
                      <QrCode className="w-12 h-12 mb-2" />
                      <p className="text-sm">
                        QR not added in shop settings yet. Place the order and the shop will
                        share payment details on call / WhatsApp.
                      </p>
                    </div>
                  )}
                  {payId && <p className="text-sm text-gray-600 dark:text-gray-400">ID: {payId}</p>}
                  <div className="max-w-sm mx-auto mt-4 text-left">
                    <Input
                      label="Transaction / reference ID (optional)"
                      placeholder="After paying, paste the reference"
                      value={form.paymentReference}
                      onChange={set("paymentReference")}
                    />
                  </div>
                  <p className="text-xs text-gray-500 mt-3">
                    Payment is verified by the shop before dispatch.
                  </p>
                </div>
              )}
            </section>

            <Button type="submit" color="primary" size="lg" className="w-full" isLoading={isSubmitting}>
              {isSubmitting
                ? "Placing order..."
                : `Place Order — ${formatRs(total)}`}
            </Button>
          </form>

          <aside className="lg:col-span-1">
            <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm lg:sticky lg:top-24">
              <div className="flex items-center gap-2 mb-4">
                <ShoppingBag className="w-5 h-5 text-blue-600" />
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                  Order Summary
                </h2>
              </div>
              <div className="space-y-3 mb-6">
                {items.map((item) => {
                  const qty = Number(item.qty ?? item.quantity) || 0;
                  const unit = effectivePrice(item);
                  return (
                    <div key={cartLineKey(item)} className="flex gap-3">
                      <img
                        src={item.image || item.imageURL || PLACEHOLDER_IMAGE}
                        alt={item.name}
                        className="w-16 h-16 object-cover rounded"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = PLACEHOLDER_IMAGE;
                        }}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm text-gray-900 dark:text-gray-100">
                          {item.name}
                        </p>
                        {(item.size || item.color) && (
                          <p className="text-xs text-gray-500">
                            {[item.size && `Size: ${item.size}`, item.color && `Colour: ${item.color}`]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                        <p className="text-sm text-gray-500">
                          {formatRs(unit)} × {qty}
                          {hasSale(item) && (
                            <span className="line-through ml-2 text-gray-400">
                              {formatRs(item.price)}
                            </span>
                          )}
                        </p>
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          {formatRs(unit * qty)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {gates.coupons && (
              <div className="mb-5">
                <Input
                  label="Coupon Code (optional)"
                  placeholder="Enter coupon code"
                  value={form.couponCode}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, couponCode: e.target.value.toUpperCase() }))
                  }
                />
                <p className="text-xs text-gray-400 mt-1">
                  Discount is calculated by the shop and shown in your order confirmation.
                </p>
              </div>
              )}

              {gates.loyalty && user && loyalty && (
              <div className="mb-5 space-y-3">
                <LoyaltyBalance />
                <Input
                  label="Redeem loyalty points (optional)"
                  placeholder={loyalty.balance >= loyalty.minRedeemPoints
                    ? `Min ${loyalty.minRedeemPoints}, max 20% of order`
                    : `Earn ${loyalty.minRedeemPoints}+ points to redeem`}
                  type="number"
                  min="0"
                  max={loyalty.balance}
                  isDisabled={loyalty.balance < loyalty.minRedeemPoints}
                  value={form.loyaltyPoints}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, loyaltyPoints: e.target.value }))
                  }
                />
                <p className="text-xs text-gray-400">
                  1 point = Rs. 1. Points are checked and deducted by the shop
                  when the order is placed, and refunded if it is cancelled.
                </p>
              </div>
              )}
              {gates.loyalty && !user && (
                <p className="text-xs text-gray-400 mb-5">
                  Sign in to earn and redeem loyalty points.
                </p>
              )}

              <div className="border-t border-gray-200 dark:border-gray-700 pt-4 space-y-2">
                <div className="flex justify-between text-gray-700 dark:text-gray-300">
                  <span>Subtotal</span>
                  <span>{formatRs(subtotal)}</span>
                </div>
                <div className="flex justify-between text-gray-700 dark:text-gray-300">
                  <span>{gates.delivery ? "Delivery" : "Pickup"}</span>
                  <span className={delivery.fee ? "" : "text-green-600"}>
                    {delivery.fee ? formatRs(delivery.fee) : "Free"}
                  </span>
                </div>
                {delivery.zone && (
                  <p className="text-xs text-gray-500">
                    {delivery.zone.name}
                    {delivery.zone.etaDays ? ` · delivery in ${delivery.zone.etaDays}` : ""}
                  </p>
                )}
                {delivery.threshold > 0 && !delivery.isFree && (
                  <p className="text-xs text-gray-500">
                    Add {formatRs(delivery.remainingForFree)} more for free delivery.
                  </p>
                )}
                <div className="flex justify-between font-bold text-lg text-gray-900 dark:text-gray-100 pt-2 border-t">
                  <span>Total</span>
                  <span>{formatRs(total)}</span>
                </div>
              </div>
              <Button as={Link} href="/cart" variant="light" className="w-full mt-4">
                Back to Cart
              </Button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
