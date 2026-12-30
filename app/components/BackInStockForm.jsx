"use client";

import { useState } from "react";
import { BellRing } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";

/** Back-in-stock notify signup for an out-of-stock product. */
export default function BackInStockForm({ product }) {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <p className="flex items-center gap-2 text-green-700 dark:text-green-400 font-medium bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl px-4 py-3">
        <BellRing className="w-5 h-5 shrink-0" />
        You are on the list — we will notify you when this is back in stock.
      </p>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const token = user ? await user.getIdToken().catch(() => null) : null;
      const res = await fetch("/api/stock-alerts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          productId: product.id,
          email: email.trim() || user?.email || "",
          phone: phone.trim(),
          name: user?.displayName || "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save your alert");
      setDone(true);
      toast.success(data.message || "Alert saved");
    } catch (err) {
      toast.error(err.message || "Could not save your alert");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4 space-y-3"
    >
      <p className="font-medium text-gray-900 dark:text-gray-100 flex items-center gap-2">
        <BellRing className="w-5 h-5 text-amber-600" /> Notify me when back in stock
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={user?.email || "Email address"}
          aria-label="Email for back-in-stock alert"
          className="flex-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 rounded-lg px-3 py-2"
        />
        <input
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="98XXXXXXXX (optional)"
          aria-label="Mobile number for back-in-stock alert"
          className="flex-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 rounded-lg px-3 py-2"
        />
        <button
          type="submit"
          disabled={busy}
          className="bg-amber-600 text-white font-semibold px-4 py-2 rounded-lg hover:bg-amber-700 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Notify Me"}
        </button>
      </div>
      <p className="text-xs text-gray-500">
        One message when this product returns. No spam.
      </p>
    </form>
  );
}
