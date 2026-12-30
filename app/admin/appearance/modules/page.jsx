"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot, setDoc, serverTimestamp } from "firebase/firestore";
import { Blocks, Check } from "lucide-react";
import toast from "react-hot-toast";
import AdminOnly from "../../components/AdminOnly";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { cardCls } from "../../products/components/shared";
import { MODULE_DEFS, normalizeModules } from "@/lib/cms/appearance";

/**
 * Module toggles persisted to settings/modules { modules: {key: bool} }.
 * Storefront features read this doc to gate themselves (reviews,
 * wishlist, WhatsApp, coupons, COD, guest checkout, delivery...).
 */
export default function ModulesPage() {
  const [modules, setModules] = useState(null);
  const [savingKey, setSavingKey] = useState("");

  useEffect(() => {
    if (!db) { setModules(normalizeModules(null)); return undefined; }
    return onSnapshot(doc(db, "settings", "modules"),
      (snap) => setModules(normalizeModules(snap.exists() ? snap.data() : null)),
      (err) => {
        setModules(normalizeModules(null));
        toast.error(`Could not load modules: ${err.message} (rules for settings/modules may be missing)`);
      });
  }, []);

  const toggle = async (def) => {
    const next = { ...modules, [def.key]: !modules[def.key] };
    setModules(next); // optimistic; onSnapshot confirms
    setSavingKey(def.key);
    try {
      await setDoc(doc(db, "settings", "modules"), { modules: next, updatedAt: serverTimestamp() }, { merge: true });
      toast.success(`${def.label} ${next[def.key] ? "enabled" : "disabled"}`);
    } catch (err) {
      setModules(modules);
      toast.error(err.message);
    } finally { setSavingKey(""); }
  };

  if (!modules) return <LoadingSpinner size="lg" label="Loading modules…" />;
  const enabled = MODULE_DEFS.filter((d) => modules[d.key]).length;

  return (
    <AdminOnly>
      <main className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Blocks className="w-7 h-7" /> Modules
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Turn shop features on/off. {enabled}/{MODULE_DEFS.length} enabled. Changes save instantly to Firestore (settings/modules).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {MODULE_DEFS.map((def) => {
            const on = modules[def.key];
            return (
              <section key={def.key} className={`${cardCls} flex items-start justify-between gap-4`}>
                <div>
                  <h3 className="font-semibold text-gray-900 dark:text-white">{def.label}</h3>
                  <p className="text-sm text-gray-500 mt-1">{def.hint}</p>
                  <p className={`text-xs font-medium mt-2 ${on ? "text-green-600" : "text-gray-400"}`}>
                    {savingKey === def.key ? "Saving…" : on ? "Enabled" : "Disabled"}
                  </p>
                </div>
                <button
                  role="switch"
                  aria-checked={on}
                  aria-label={`${def.label} module`}
                  disabled={savingKey === def.key}
                  onClick={() => toggle(def)}
                  className={`relative shrink-0 w-12 h-7 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-green-600" : "bg-gray-300 dark:bg-gray-600"}`}
                >
                  <span className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow flex items-center justify-center transition-all ${on ? "left-6" : "left-1"}`}>
                    {on && <Check className="w-3 h-3 text-green-600" />}
                  </span>
                </button>
              </section>
            );
          })}
        </div>
      </main>
    </AdminOnly>
  );
}
