"use client";

import { useEffect, useRef, useState } from "react";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import {
  Store, CreditCard, Truck, Save, Palette, Upload, QrCode, Share2,
} from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firestore/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { uploadAdminImage } from "@/lib/firestore/products/write";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, labelCls, cardCls } from "../products/components/shared";
import { normalizeShippingZones } from "@/lib/shop/shippingZones";

/**
 * Store settings that drive the storefront. Saved to the public-read
 * Firestore doc `settings/shop` (canonical, read by lib/shop/settings.ts
 * and lib/storefront.js) and mirrored to `settings/store` + `shops/{uid}`
 * for defensive/legacy readers. Field aliases (esewaQrUrl, esewaNumber,
 * logoUrl, enabledPaymentMethods…) are written alongside so every reader
 * shape sees the same values.
 */
const DEFAULTS = {
  shopName: "", tagline: "", description: "", logoURL: "",
  email: "", phone: "", whatsapp: "", address: "", city: "",
  pan: "", openingHours: "",
  deliveryFee: 0, freeDeliveryThreshold: 0, deliveryNote: "", pickupEnabled: false,
  shippingZones: [],
  codEnabled: true, paymentDetails: "",
  esewaId: "", esewaQrURL: "", fonepayId: "", fonepayQrURL: "", khaltiId: "", khaltiQrURL: "",
  esewaEnabled: true, fonepayEnabled: true, khaltiEnabled: true, stripeEnabled: false,
  bankName: "", bankAccountName: "", bankAccountNumber: "", bankQrURL: "",
  primaryColor: "#2563eb", accentColor: "#16a34a",
  facebookURL: "", instagramURL: "", tiktokURL: "", youtubeURL: "",
};

function ImageField({ label, value, onChange, folder = "settings" }) {
  const ref = useRef(null);
  const [uploading, setUploading] = useState(false);
  const upload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const { url } = await uploadAdminImage(file, folder);
      onChange(url);
      toast.success(`${label} uploaded — remember to Save`);
    } catch (err) {
      toast.error(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };
  return (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="flex items-start gap-3">
        {value ? (
          <img src={value} alt={label} className="w-20 h-20 object-contain rounded-lg border dark:border-gray-600 bg-white" />
        ) : (
          <span className="w-20 h-20 rounded-lg border border-dashed dark:border-gray-600 flex items-center justify-center text-gray-400">
            <QrCode className="w-6 h-6" />
          </span>
        )}
        <div className="flex-1 space-y-2">
          <input className={inputCls} placeholder="Paste image URL…" value={value || ""} onChange={(e) => onChange(e.target.value)} />
          <button type="button" disabled={uploading} onClick={() => ref.current?.click()}
            className="flex items-center gap-2 px-3 py-1.5 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium disabled:opacity-50">
            <Upload className="w-4 h-4" /> {uploading ? "Uploading…" : "Upload image"}
          </button>
          <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files[0])} />
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const [form, setForm] = useState(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const zones = Array.isArray(form.shippingZones) ? form.shippingZones : [];
  const setZone = (i, key, value) =>
    setForm((f) => ({
      ...f,
      shippingZones: (f.shippingZones || []).map((z, idx) =>
        idx === i ? { ...z, [key]: value } : z),
    }));
  const addZone = () =>
    setForm((f) => ({
      ...f,
      shippingZones: [
        ...(f.shippingZones || []),
        { id: "", name: "", districts: "", cities: "", fee: 0, freeThreshold: 0, etaDays: "", active: true },
      ],
    }));
  const removeZone = (i) =>
    setForm((f) => ({
      ...f,
      shippingZones: (f.shippingZones || []).filter((_, idx) => idx !== i),
    }));

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const [storeSnap, shopSnap] = await Promise.all([
          getDoc(doc(db, "settings", "store")).catch(() => null),
          getDoc(doc(db, "settings", "shop")).catch(() => null),
        ]);
        if (storeSnap?.exists() || shopSnap?.exists()) {
          const merged = { ...(storeSnap?.data() || {}), ...(shopSnap?.data() || {}) };
          setForm({
            ...DEFAULTS, ...merged,
            logoURL: merged.logoURL || merged.logoUrl || "",
            esewaQrURL: merged.esewaQrURL || merged.esewaQrUrl || "",
            fonepayQrURL: merged.fonepayQrURL || merged.fonepayQrUrl || "",
            khaltiQrURL: merged.khaltiQrURL || merged.khaltiQrUrl || "",
            bankQrURL: merged.bankQrURL || merged.bankQrUrl || "",
            esewaId: merged.esewaId || merged.esewaNumber || "",
            fonepayId: merged.fonepayId || merged.fonepayNumber || "",
            khaltiId: merged.khaltiId || merged.khaltiNumber || "",
            shippingZones: normalizeShippingZones(merged.shippingZones),
            codEnabled: merged.enabledPaymentMethods ? merged.enabledPaymentMethods.includes("cod") : merged.codEnabled !== false,
            esewaEnabled: merged.enabledPaymentMethods ? merged.enabledPaymentMethods.includes("esewa") : true,
            fonepayEnabled: merged.enabledPaymentMethods ? merged.enabledPaymentMethods.includes("fonepay") : true,
            khaltiEnabled: merged.enabledPaymentMethods ? merged.enabledPaymentMethods.includes("khalti") : true,
            stripeEnabled: merged.enabledPaymentMethods ? merged.enabledPaymentMethods.includes("stripe") : false,
          });
        } else if (user?.uid) {
          // First run: seed from the legacy shop profile if one exists.
          const legacy = await getDoc(doc(db, "shops", user.uid)).catch(() => null);
          if (legacy?.exists()) setForm({ ...DEFAULTS, ...legacy.data() });
        }
      } catch {
        toast.error("Could not load settings");
      } finally {
        setLoading(false);
      }
    })();
  }, [user?.uid]);

  const save = async (e) => {
    e.preventDefault();
    if (!form.shopName.trim()) return toast.error("Shop name is required");
    if (form.pan && !/^\d{9}$/.test(form.pan.trim())) return toast.error("PAN must be 9 digits");
    setSaving(true);
    const data = {
      ...form,
      shopName: form.shopName.trim(),
      shippingZones: normalizeShippingZones(form.shippingZones),
      deliveryFee: Math.max(0, Number(form.deliveryFee) || 0),
      freeDeliveryThreshold: Math.max(0, Number(form.freeDeliveryThreshold) || 0),
      whatsapp: form.whatsapp || form.phone,
      // Aliases for lib/shop/settings.ts + lib/storefront.js readers.
      logoUrl: form.logoURL,
      esewaQrUrl: form.esewaQrURL, fonepayQrUrl: form.fonepayQrURL,
      khaltiQrUrl: form.khaltiQrURL, bankQrUrl: form.bankQrURL,
      esewaNumber: form.esewaId, fonepayNumber: form.fonepayId, khaltiNumber: form.khaltiId,
      enabledPaymentMethods: [
        ...(form.codEnabled ? ["cod"] : []),
        ...(form.esewaEnabled ? ["esewa"] : []),
        ...(form.fonepayEnabled ? ["fonepay"] : []),
        ...(form.khaltiEnabled ? ["khalti"] : []),
        ...(form.stripeEnabled ? ["stripe"] : []),
      ],
      updatedAt: serverTimestamp(),
    };
    if (!data.enabledPaymentMethods.length) data.enabledPaymentMethods = ["cod"];
    try {
      await setDoc(doc(db, "settings", "shop"), data, { merge: true });
      await setDoc(doc(db, "settings", "store"), data, { merge: true }).catch(() => {});
      if (user?.uid) {
        // Mirror for legacy readers; ignore failure (settings/store is truth).
        await setDoc(doc(db, "shops", user.uid), data, { merge: true }).catch(() => {});
      }
      toast.success("Settings saved — storefront reads settings/shop");
    } catch (err) {
      toast.error(err.message || "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSpinner size="lg" label="Loading settings…" />;

  const section = (Icon, title, children, color = "text-blue-600") => (
    <section className={cardCls}>
      <div className="flex items-center gap-3 mb-5">
        <Icon className={`w-6 h-6 ${color}`} />
        <h3 className="text-xl font-semibold text-gray-900 dark:text-white">{title}</h3>
      </div>
      {children}
    </section>
  );
  const field = (label, key, props = {}) => (
    <div key={key}>
      <label className={labelCls}>{label}</label>
      <input className={inputCls} value={form[key] ?? ""} onChange={(e) => set(key, e.target.value)} {...props} />
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Settings</h2>
        <p className="text-gray-600 dark:text-gray-400 mt-1">
          Shop identity, delivery, payment QRs and theme — saved to <code>settings/shop</code> for the storefront.
        </p>
      </div>

      <form onSubmit={save} className="space-y-6">
        {section(Store, "Shop profile", (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {field("Shop name *", "shopName", { required: true, placeholder: "Nischal Fancy Store" })}
            {field("Tagline", "tagline", { placeholder: "Fashion for everyone" })}
            <div className="md:col-span-2">
              <ImageField label="Shop logo" value={form.logoURL} onChange={(v) => set("logoURL", v)} />
            </div>
            <div className="md:col-span-2">
              <label className={labelCls}>Description</label>
              <textarea rows={3} className={inputCls} value={form.description} onChange={(e) => set("description", e.target.value)} />
            </div>
            {field("Phone", "phone", { type: "tel", placeholder: "98XXXXXXXX" })}
            {field("WhatsApp number", "whatsapp", { type: "tel", placeholder: "Same as phone if blank" })}
            {field("Email", "email", { type: "email" })}
            {field("PAN (9 digits, shown on invoice)", "pan", { inputMode: "numeric", maxLength: 9 })}
            {field("Address", "address", { placeholder: "Street, area" })}
            {field("City / district", "city", { placeholder: "Kathmandu" })}
            {field("Opening hours", "openingHours", { placeholder: "Sun–Fri 10am–8pm" })}
          </div>
        ))}

        {section(Truck, "Delivery", (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Delivery fee (Rs.)</label>
              <input type="number" min="0" step="1" className={inputCls} value={form.deliveryFee}
                onChange={(e) => set("deliveryFee", e.target.value)} />
              <p className="text-xs text-gray-500 mt-1">Charged at checkout unless the free-delivery threshold is reached.</p>
            </div>
            <div>
              <label className={labelCls}>Free delivery above (Rs., 0 = never free)</label>
              <input type="number" min="0" step="1" className={inputCls} value={form.freeDeliveryThreshold}
                onChange={(e) => set("freeDeliveryThreshold", e.target.value)} />
            </div>
            {field("Delivery note (shown at checkout)", "deliveryNote", { placeholder: "Delivery in 2–3 days inside valley" })}
            <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200 self-end pb-2">
              <input type="checkbox" checked={Boolean(form.pickupEnabled)} onChange={(e) => set("pickupEnabled", e.target.checked)} />
              Allow shop pickup
            </label>
            <div className="md:col-span-2 border-t border-gray-200 dark:border-gray-700 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-gray-900 dark:text-white">Shipping zones</h4>
                <button type="button" onClick={addZone}
                  className="px-3 py-1.5 bg-purple-600 text-white rounded-lg text-sm font-medium">
                  + Add zone
                </button>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Optional. When a customer&apos;s city or district matches a zone, that zone&apos;s fee
                replaces the flat fee above. Use districts <code>*</code> for an everywhere-else zone.
                Example: Inside Valley — districts Kathmandu, Lalitpur, Bhaktapur — Rs. 100, free above Rs. 2,000.
              </p>
              {zones.length === 0 ? (
                <p className="text-sm text-gray-500 mt-3">No zones — every order uses the flat delivery fee.</p>
              ) : (
                <div className="space-y-3 mt-3">
                  {zones.map((zone, i) => (
                    <div key={i} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div>
                        <label className={labelCls}>Zone name *</label>
                        <input className={inputCls} value={zone.name || ""} placeholder="Inside Valley"
                          onChange={(e) => setZone(i, "name", e.target.value)} />
                      </div>
                      <div>
                        <label className={labelCls}>Districts (comma separated)</label>
                        <input className={inputCls}
                          value={Array.isArray(zone.districts) ? zone.districts.join(", ") : zone.districts || ""}
                          placeholder="Kathmandu, Lalitpur, Bhaktapur"
                          onChange={(e) => setZone(i, "districts", e.target.value)} />
                      </div>
                      <div>
                        <label className={labelCls}>Cities / areas (comma separated)</label>
                        <input className={inputCls}
                          value={Array.isArray(zone.cities) ? zone.cities.join(", ") : zone.cities || ""}
                          placeholder="Baneshwor, Thamel"
                          onChange={(e) => setZone(i, "cities", e.target.value)} />
                      </div>
                      <div>
                        <label className={labelCls}>Delivery time</label>
                        <input className={inputCls} value={zone.etaDays || ""} placeholder="1–2 days"
                          onChange={(e) => setZone(i, "etaDays", e.target.value)} />
                      </div>
                      <div>
                        <label className={labelCls}>Fee (Rs.)</label>
                        <input type="number" min="0" step="1" className={inputCls} value={zone.fee ?? 0}
                          onChange={(e) => setZone(i, "fee", e.target.value)} />
                      </div>
                      <div>
                        <label className={labelCls}>Free above (Rs., 0 = never)</label>
                        <input type="number" min="0" step="1" className={inputCls} value={zone.freeThreshold ?? 0}
                          onChange={(e) => setZone(i, "freeThreshold", e.target.value)} />
                      </div>
                      <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200 self-end pb-2">
                        <input type="checkbox" checked={zone.active !== false}
                          onChange={(e) => setZone(i, "active", e.target.checked)} />
                        Active
                      </label>
                      <div className="self-end pb-1">
                        <button type="button" onClick={() => removeZone(i)}
                          className="px-3 py-2 bg-red-50 dark:bg-red-900/20 text-red-600 rounded-lg text-sm font-medium">
                          Remove zone
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ), "text-purple-600")}

        {section(CreditCard, "Payments (Nepal)", (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {[["codEnabled", "Cash on Delivery (COD)"], ["esewaEnabled", "eSewa QR"], ["fonepayEnabled", "FonePay QR"], ["khaltiEnabled", "Khalti QR"], ["stripeEnabled", "Card (Stripe)"]]
                .map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                    <input type="checkbox" checked={Boolean(form[key])} onChange={(e) => set(key, e.target.checked)} />
                    {label}
                  </label>
                ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {field("eSewa ID / mobile", "esewaId", { placeholder: "98XXXXXXXX" })}
              {field("FonePay ID / mobile", "fonepayId", { placeholder: "98XXXXXXXX" })}
              {field("Khalti ID / mobile", "khaltiId", { placeholder: "98XXXXXXXX" })}
              <ImageField label="eSewa QR" value={form.esewaQrURL} onChange={(v) => set("esewaQrURL", v)} />
              <ImageField label="FonePay QR" value={form.fonepayQrURL} onChange={(v) => set("fonepayQrURL", v)} />
              <ImageField label="Khalti QR" value={form.khaltiQrURL} onChange={(v) => set("khaltiQrURL", v)} />
              {field("Bank name", "bankName")}
              {field("Bank account name", "bankAccountName")}
              {field("Bank account number", "bankAccountNumber")}
              <ImageField label="Bank QR" value={form.bankQrURL} onChange={(v) => set("bankQrURL", v)} />
            </div>
            <div>
              <label className={labelCls}>Payment instructions (shown to customer)</label>
              <textarea rows={3} className={inputCls} value={form.paymentDetails}
                onChange={(e) => set("paymentDetails", e.target.value)}
                placeholder="Scan the QR, pay, then send screenshot on WhatsApp with your order number." />
            </div>
          </div>
        ), "text-green-600")}

        {section(Palette, "Theme", (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              ["Primary colour (buttons/links)", "primaryColor"],
              ["Accent colour (prices/badges)", "accentColor"],
            ].map(([label, key]) => (
              <div key={key}>
                <label className={labelCls}>{label}</label>
                <div className="flex gap-2 items-center">
                  <input type="color" className="w-12 h-10 rounded cursor-pointer" value={form[key] || "#2563eb"}
                    onChange={(e) => set(key, e.target.value)} />
                  <input className={inputCls} value={form[key] || ""} onChange={(e) => set(key, e.target.value)} />
                  <span className="shrink-0 px-3 py-2 rounded-lg text-white text-sm font-medium" style={{ background: form[key] || "#2563eb" }}>Preview</span>
                </div>
              </div>
            ))}
          </div>
        ), "text-pink-600")}

        {section(Share2, "Social links", (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {field("Facebook page URL", "facebookURL", { type: "url" })}
            {field("Instagram URL", "instagramURL", { type: "url" })}
            {field("TikTok URL", "tiktokURL", { type: "url" })}
            {field("YouTube URL", "youtubeURL", { type: "url" })}
          </div>
        ), "text-indigo-600")}

        <div className="flex justify-end">
          <button type="submit" disabled={saving}
            className="flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium disabled:opacity-50">
            <Save className="w-5 h-5" /> {saving ? "Saving…" : "Save settings"}
          </button>
        </div>
      </form>
    </div>
  );
}
