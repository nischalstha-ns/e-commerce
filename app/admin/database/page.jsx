"use client";

import { useEffect, useState } from "react";
import { collection, getDocs, limit, query, doc, getDoc } from "firebase/firestore";
import { Database, CheckCircle2, XCircle, Loader2, PlugZap, ShieldAlert } from "lucide-react";
import toast from "react-hot-toast";
import { db, auth } from "@/lib/firestore/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { inputCls, labelCls, cardCls } from "../products/components/shared";

/**
 * Database connection status. Shows only whether each env var is SET
 * (names only — values are never rendered), tests the live Firestore
 * connection from this browser, and offers honest Supabase/custom
 * endpoint testers. The storefront/admin actually run on Firebase;
 * Supabase/custom are NOT wired to the shop — testing only, nothing is
 * saved to the server (URL kept in this browser's localStorage).
 */
const ENV_GROUPS = [
  ["Firebase (active database)", [
    "NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
    "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
    "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID", "NEXT_PUBLIC_FIREBASE_APP_ID",
  ]],
  ["Cloudinary (image uploads)", [
    "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME", "NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET",
  ]],
  ["Optional", [
    "NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_APP_URL",
  ]],
];
// Next.js only inlines NEXT_PUBLIC_* vars referenced statically.
const ENV_PRESENT = {
  NEXT_PUBLIC_FIREBASE_API_KEY: Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: Boolean(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: Boolean(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: Boolean(process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID),
  NEXT_PUBLIC_FIREBASE_APP_ID: Boolean(process.env.NEXT_PUBLIC_FIREBASE_APP_ID),
  NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: Boolean(process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID),
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: Boolean(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME),
  NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: Boolean(process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: Boolean(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY),
  NEXT_PUBLIC_APP_URL: Boolean(process.env.NEXT_PUBLIC_APP_URL),
};
const SERVER_ONLY = [
  "FIREBASE_ADMIN_CLIENT_EMAIL", "FIREBASE_ADMIN_PRIVATE_KEY",
  "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET",
  "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET",
];

const StatusPill = ({ ok, label }) => (
  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
    ok ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
    {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
    {label || (ok ? "Set" : "Missing")}
  </span>
);

export default function DatabasePage() {
  const { user, userRole } = useAuth();
  const [test, setTest] = useState(null); // {ok, ms, detail}
  const [testing, setTesting] = useState(false);
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [supabaseKey, setSupabaseKey] = useState("");
  const [supabaseResult, setSupabaseResult] = useState(null);
  const [customUrl, setCustomUrl] = useState("");
  const [customResult, setCustomResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [serverTest, setServerTest] = useState(null);

  useEffect(() => {
    try {
      setSupabaseUrl(localStorage.getItem("admin-supabase-url") || "");
      setCustomUrl(localStorage.getItem("admin-custom-db-url") || "");
    } catch {}
  }, []);

  const testFirebase = async () => {
    setTesting(true);
    setTest(null);
    const started = performance.now();
    try {
      if (!db) throw new Error("Firebase is not initialised — check the NEXT_PUBLIC_FIREBASE_* env vars and redeploy");
      const [products, settings] = await Promise.all([
        getDocs(query(collection(db, "products"), limit(1))),
        getDoc(doc(db, "settings", "store")).catch(() => null),
      ]);
      setTest({
        ok: true,
        ms: Math.round(performance.now() - started),
        detail: `Firestore reachable · products readable (${products.size} sample doc) · settings/store ${settings?.exists() ? "exists" : "not created yet (save Settings once)"} · signed in as ${user?.email || "—"} (${userRole || "no role"})`,
      });
    } catch (err) {
      setTest({ ok: false, ms: Math.round(performance.now() - started), detail: err.message });
    } finally {
      setTesting(false);
    }
  };

  // Server-side provider check (/api/database/test, admin-only): returns
  // configured/reachable booleans for server secrets we cannot see here.
  const testServer = async () => {
    setBusy("server");
    setServerTest(null);
    try {
      const token = auth?.currentUser ? await auth.currentUser.getIdToken() : null;
      const res = await fetch("/api/database/test", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setServerTest(body.providers);
    } catch (err) {
      setServerTest({ error: err.message });
    } finally {
      setBusy("");
    }
  };

  const testSupabase = async () => {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(supabaseUrl.trim())) {
      return toast.error("Enter a Supabase project URL like https://xxxx.supabase.co");
    }
    setBusy("supabase");
    setSupabaseResult(null);
    const started = performance.now();
    try {
      localStorage.setItem("admin-supabase-url", supabaseUrl.trim());
      const res = await fetch(`${supabaseUrl.trim().replace(/\/$/, "")}/rest/v1/`, {
        headers: supabaseKey ? { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } : {},
      });
      setSupabaseResult({
        ok: res.ok || res.status === 401,
        detail: res.ok
          ? `Reachable (HTTP ${res.status}) in ${Math.round(performance.now() - started)}ms`
          : res.status === 401
            ? "Reachable, but the anon key was rejected (HTTP 401) — paste the project's anon/public key"
            : `HTTP ${res.status} in ${Math.round(performance.now() - started)}ms`,
      });
    } catch (err) {
      setSupabaseResult({ ok: false, detail: `Could not reach it: ${err.message}` });
    } finally {
      setBusy("");
      setSupabaseKey(""); // never keep the key around
    }
  };

  const testCustom = async () => {
    let url;
    try {
      url = new URL(customUrl.trim());
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    } catch {
      return toast.error("Enter a valid http(s) endpoint URL");
    }
    setBusy("custom");
    setCustomResult(null);
    const started = performance.now();
    try {
      localStorage.setItem("admin-custom-db-url", customUrl.trim());
      const res = await fetch(url.toString(), { method: "GET" });
      setCustomResult({
        ok: res.ok,
        detail: `HTTP ${res.status} in ${Math.round(performance.now() - started)}ms${res.ok ? "" : " (endpoint answered, but not OK)"}`,
      });
    } catch (err) {
      setCustomResult({
        ok: false,
        detail: `Request failed (${err.message}) — endpoint down, or it blocks browser/CORS requests. A server-side proxy would be needed.`,
      });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-3">
          <Database className="w-8 h-8 text-blue-600" /> Database
        </h2>
        <p className="text-gray-600 dark:text-gray-400 mt-1">
          This shop runs on <strong>Firebase Firestore</strong>. Values of keys are never shown here — only whether they are set.
        </p>
      </div>

      <section className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Firebase connection</h3>
          <button onClick={testFirebase} disabled={testing}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
            {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />}
            {testing ? "Testing…" : "Test connection"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 mb-4">
          <StatusPill ok={Boolean(db)} label={db ? "Firestore initialised" : "Firestore not initialised"} />
          <StatusPill ok={Boolean(auth?.currentUser)} label={auth?.currentUser ? `Signed in (${userRole || "role?"})` : "Not signed in"} />
        </div>
        {test && (
          <div className={`rounded-lg px-4 py-3 text-sm ${test.ok
            ? "bg-green-50 dark:bg-green-900/20 text-green-800 dark:text-green-200"
            : "bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200"}`}>
            <strong>{test.ok ? "✓ Connected" : "✗ Failed"}</strong> in {test.ms}ms — {test.detail}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
          {ENV_GROUPS.map(([title, names]) => (
            <div key={title}>
              <h4 className="font-medium text-gray-900 dark:text-white mb-2">{title}</h4>
              <ul className="space-y-1.5">
                {names.map((name) => (
                  <li key={name} className="flex items-center justify-between gap-3 text-sm">
                    <code className="text-gray-600 dark:text-gray-300 break-all">{name}</code>
                    <StatusPill ok={ENV_PRESENT[name]} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h4 className="font-medium text-gray-900 dark:text-white mb-2 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-500" /> Server-only secrets
            </h4>
            <p className="text-sm text-gray-500 mb-2">
              These must exist only in the hosting provider&apos;s env settings (Vercel), never in the browser.
              This page cannot and does not read them.
            </p>
            <ul className="space-y-1 text-sm">
              {SERVER_ONLY.map((name) => (
                <li key={name}><code className="text-gray-600 dark:text-gray-300">{name}</code></li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-6 border-t dark:border-gray-700 pt-4">
          <button onClick={testServer} disabled={busy === "server"}
            className="flex items-center gap-2 px-4 py-2 bg-gray-800 dark:bg-gray-700 text-white rounded-lg font-medium disabled:opacity-50">
            {busy === "server" && <Loader2 className="w-4 h-4 animate-spin" />}
            Test server configuration (admin API)
          </button>
          {serverTest?.error && <p className="mt-3 text-sm text-red-600">✗ {serverTest.error}</p>}
          {serverTest && !serverTest.error && (
            <ul className="mt-3 space-y-1.5 text-sm">
              {Object.entries(serverTest).map(([name, info]) => (
                <li key={name} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium capitalize w-36">{name}</span>
                  {Object.entries(info).map(([k, v]) => (
                    <StatusPill key={k} ok={Boolean(v)} label={`${k}: ${v ? "yes" : "no"}`} />
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-xs text-gray-500 mt-4">
          Missing a NEXT_PUBLIC_* var? Add it in Vercel → Project → Settings → Environment Variables, then redeploy
          (public vars are baked in at build time).
        </p>
      </section>

      <section className={cardCls}>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Supabase (not connected)</h3>
        <p className="text-sm text-gray-500 mt-1 mb-4">
          Honest status: the shop does <strong>not</strong> read/write Supabase today. This only tests whether a
          Supabase project answers. The anon key is used for the test and then cleared — it is not stored.
          Migrating the shop to Supabase would be a separate project (schema + data migration + code change).
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Supabase project URL</label>
            <input className={inputCls} placeholder="https://xxxx.supabase.co" value={supabaseUrl}
              onChange={(e) => setSupabaseUrl(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Anon / public key (test only, not saved)</label>
            <input className={inputCls} type="password" autoComplete="off" placeholder="eyJ…"
              value={supabaseKey} onChange={(e) => setSupabaseKey(e.target.value)} />
          </div>
        </div>
        <button onClick={testSupabase} disabled={busy === "supabase"}
          className="mt-4 flex items-center gap-2 px-4 py-2 bg-gray-800 dark:bg-gray-700 text-white rounded-lg font-medium disabled:opacity-50">
          {busy === "supabase" && <Loader2 className="w-4 h-4 animate-spin" />} Test Supabase
        </button>
        {supabaseResult && (
          <p className={`mt-3 text-sm ${supabaseResult.ok ? "text-green-600" : "text-red-600"}`}>
            {supabaseResult.ok ? "✓" : "✗"} {supabaseResult.detail}
          </p>
        )}
      </section>

      <section className={cardCls}>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Custom database / API endpoint (not connected)</h3>
        <p className="text-sm text-gray-500 mt-1 mb-4">
          Same honest status: nothing in the shop uses a custom endpoint yet. Paste a health-check URL to see if it
          answers from the browser. Real integration needs a server-side API route (credentials must never live in the browser).
        </p>
        <label className={labelCls}>Endpoint URL (GET)</label>
        <input className={inputCls} placeholder="https://api.example.com/health" value={customUrl}
          onChange={(e) => setCustomUrl(e.target.value)} />
        <button onClick={testCustom} disabled={busy === "custom"}
          className="mt-4 flex items-center gap-2 px-4 py-2 bg-gray-800 dark:bg-gray-700 text-white rounded-lg font-medium disabled:opacity-50">
          {busy === "custom" && <Loader2 className="w-4 h-4 animate-spin" />} Test endpoint
        </button>
        {customResult && (
          <p className={`mt-3 text-sm ${customResult.ok ? "text-green-600" : "text-red-600"}`}>
            {customResult.ok ? "✓" : "✗"} {customResult.detail}
          </p>
        )}
      </section>
    </div>
  );
}
