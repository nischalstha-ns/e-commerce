"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, Input } from "@heroui/react";
import { CheckCircle2, MessageCircle, PackageSearch } from "lucide-react";
import toast from "react-hot-toast";
import Header from "../components/Header.jsx";
import { useModules } from "@/lib/cms/useStorefrontCms";
import {
  formatRs,
  isValidNepalPhone,
  normalizeNepalPhone,
  useShopSettings,
  whatsappLink,
} from "@/lib/storefront";

const STEPS = ["Order placed", "Confirmed", "Shipped", "Delivered"];
const STATUS_INDEX = {
  pending: 0,
  placed: 0,
  accepted: 1,
  confirmed: 1,
  processing: 1,
  packed: 1,
  shipped: 2,
  out_for_delivery: 2,
  delivered: 3,
  completed: 3,
};
const TERMINAL = {
  cancelled: "This order was cancelled.",
  canceled: "This order was cancelled.",
  rejected: "This order could not be accepted by the shop.",
  returned: "This order was returned.",
};

async function lookupOrder(orderId, phone) {
  // Preferred: server track endpoint (guest-safe, phone-checked).
  try {
    const res = await fetch("/api/orders/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId, phone }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const order = data?.order || data;
      if (order && (order.status || order.id)) return order;
    }
    if (res.status === 404) {
      const data = await res.json().catch(() => null);
      if (data?.error) throw new Error(data.error);
    }
  } catch (error) {
    if (error?.message && !/fetch|network/i.test(error.message)) throw error;
  }
  // Fallback: direct Firestore read (works for the signed-in owner/admin;
  // rules deny guests, which we surface as a friendly message below).
  const { db } = await import("@/lib/firestore/firebase");
  if (!db) throw new Error("Order lookup is unavailable right now");
  const { doc, getDoc } = await import("firebase/firestore");
  const snap = await getDoc(doc(db, "orders", orderId));
  if (!snap.exists()) throw new Error("No order found with that order number");
  const order = { id: snap.id, ...snap.data() };
  const orderPhone = normalizeNepalPhone(
    order.customerInfo?.phone || order.phone || ""
  );
  if (orderPhone && orderPhone !== phone) {
    throw new Error("That mobile number does not match this order");
  }
  return order;
}

function TrackContent() {
  const searchParams = useSearchParams();
  const { settings } = useShopSettings();
  const { modules } = useModules();
  const [orderId, setOrderId] = useState(searchParams?.get("orderId") || "");
  const [phone, setPhone] = useState(searchParams?.get("phone") || "");
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e?.preventDefault();
    const id = orderId.trim();
    if (!id) {
      setError("Enter your order number");
      return;
    }
    if (!isValidNepalPhone(phone)) {
      setError("Enter the Nepal mobile number used for the order (98/97/96XXXXXXXX)");
      return;
    }
    setLoading(true);
    setError("");
    setOrder(null);
    try {
      const found = await lookupOrder(id, normalizeNepalPhone(phone));
      setOrder(found);
    } catch (err) {
      const denied = /permission|insufficient/i.test(err?.message || "");
      setError(
        denied
          ? "We could not look this order up online. Please ask the shop on WhatsApp with your order number."
          : err.message || "Could not find that order"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (searchParams?.get("orderId") && searchParams?.get("phone")) {
      submit();
    }
    // Auto-lookup once from the checkout success link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const status = String(order?.status || "pending").toLowerCase();
  const stepIndex = STATUS_INDEX[status] ?? 0;
  const whatsapp = modules.whatsapp
    ? whatsappLink(settings, `Namaste ${settings.shopName}, please update me on order ${orderId.trim() || ""}. My mobile: ${phone.trim()}`)
    : null;

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <Header />
      <main className="container mx-auto px-4 py-10 max-w-xl">
        <div className="text-center mb-8">
          <PackageSearch className="w-14 h-14 text-blue-600 mx-auto mb-3" />
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Track Order</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">
            Enter your order number and the mobile number used at checkout.
          </p>
        </div>

        <form
          onSubmit={submit}
          className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-6 space-y-4 shadow-sm"
          noValidate
        >
          <Input
            label="Order Number *"
            placeholder="e.g. AbC123xyz"
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
          />
          <Input
            label="Mobile Number *"
            placeholder="98XXXXXXXX"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          {error && (
            <p className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          <Button type="submit" color="primary" size="lg" className="w-full" isLoading={loading}>
            {loading ? "Checking..." : "Track Order"}
          </Button>
          {whatsapp && (
            <Button
              as="a"
              href={whatsapp}
              target="_blank"
              rel="noreferrer"
              variant="bordered"
              size="lg"
              className="w-full border-green-600 text-green-700 dark:text-green-400"
              startContent={<MessageCircle size={18} />}
            >
              Ask on WhatsApp
            </Button>
          )}
        </form>

        {order && (
          <section className="mt-6 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-6 shadow-sm">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-5">
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">
                Order <span className="font-mono">{order.id || orderId}</span>
              </h2>
              <span className="text-sm font-medium capitalize bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200 px-3 py-1 rounded-full">
                {status.replaceAll("_", " ")}
              </span>
            </div>

            {TERMINAL[status] ? (
              <p className="text-red-600 font-medium">{TERMINAL[status]}</p>
            ) : (
              <ol className="flex items-start" aria-label="Order progress">
                {STEPS.map((label, index) => (
                  <li key={label} className="flex-1 text-center relative">
                    {index > 0 && (
                      <span
                        className={`absolute top-4 right-1/2 w-full h-1 -translate-y-1/2 ${
                          index <= stepIndex ? "bg-green-500" : "bg-gray-200 dark:bg-gray-700"
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className={`relative z-10 mx-auto w-8 h-8 rounded-full flex items-center justify-center ${
                        index <= stepIndex
                          ? "bg-green-500 text-white"
                          : "bg-gray-200 dark:bg-gray-700 text-gray-500"
                      }`}
                    >
                      <CheckCircle2 size={18} />
                    </span>
                    <span className="block text-xs mt-2 text-gray-600 dark:text-gray-400">
                      {label}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            {Array.isArray(order.items) && order.items.length > 0 && (
              <ul className="mt-6 space-y-2 text-sm">
                {order.items.map((item, index) => (
                  <li key={index} className="flex justify-between gap-3">
                    <span className="text-gray-700 dark:text-gray-300">
                      {item.name}
                      {(item.size || item.color) &&
                        ` (${[item.size, item.color].filter(Boolean).join(" / ")})`}{" "}
                      × {item.quantity ?? item.qty ?? 1}
                    </span>
                    {item.price != null && (
                      <span className="font-medium">
                        {formatRs(Number(item.price) * (Number(item.quantity ?? item.qty) || 1))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(order.total != null || order.totalAmount != null) && (
              <p className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 flex justify-between font-bold">
                <span>Total</span>
                <span>{formatRs(order.total ?? order.totalAmount)}</span>
              </p>
            )}
            {order.paymentMethod && (
              <p className="text-sm text-gray-500 mt-2 capitalize">
                Payment: {String(order.paymentMethod).replaceAll("_", " ")}
                {order.paymentStatus ? ` (${order.paymentStatus})` : ""}
              </p>
            )}
          </section>
        )}

        <p className="text-center text-sm text-gray-500 mt-6">
          Signed in? See all orders in{" "}
          <Link href="/orders" className="text-blue-600 hover:underline">
            My Orders
          </Link>
          .
        </p>
      </main>
    </div>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense fallback={<p className="text-center py-16 text-gray-500">Loading...</p>}>
      <TrackContent />
    </Suspense>
  );
}
