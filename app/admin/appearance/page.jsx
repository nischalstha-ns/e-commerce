"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, setDoc, serverTimestamp,
} from "firebase/firestore";
import { Palette, Plus, Copy, Trash2, Check, RotateCcw, Save, Eye } from "lucide-react";
import toast from "react-hot-toast";
import AdminOnly from "../components/AdminOnly";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, labelCls, cardCls } from "../products/components/shared";
import {
  DEFAULT_THEME, normalizeTheme, duplicateTheme, activateTheme, rollbackTheme,
} from "@/lib/cms/appearance";

/**
 * Theme manager: themes collection holds saved themes; settings/theme holds
 * { activeThemeId, active, previous } for storefront readers + one-click
 * rollback. NOTE: "themes" collection + settings/theme need Firestore rules.
 */
const COLOR_KEYS = ["primary", "secondary", "accent", "background", "surface", "text", "border"];
const PRESETS = [
  { name: "Modern Blue", colors: { primary: "#2563eb", accent: "#16a34a" } },
  { name: "Elegant Purple", colors: { primary: "#8b5cf6", accent: "#f59e0b" } },
  { name: "Nature Green", colors: { primary: "#10b981", accent: "#f59e0b" } },
  { name: "Sunset Orange", colors: { primary: "#f97316", accent: "#dc2626" } },
  { name: "Ocean Teal", colors: { primary: "#0891b2", accent: "#16a34a" } },
];

function ThemePreview({ theme }) {
  const t = normalizeTheme(theme);
  return (
    <div className="p-4 space-y-3 border" style={{ backgroundColor: t.colors.background, borderColor: t.colors.border, borderRadius: t.borderRadius, fontFamily: t.fontFamily }}>
      <div className="flex items-center justify-between">
        <span className="font-bold" style={{ color: t.colors.text }}>Nischal Fancy Store</span>
        <span className="text-xs px-2 py-1 text-white" style={{ backgroundColor: t.colors.accent, borderRadius: t.borderRadius }}>Sale</span>
      </div>
      <div className="p-3" style={{ backgroundColor: t.colors.surface, borderRadius: t.borderRadius }}>
        <p className="font-medium" style={{ color: t.colors.text }}>Sample product</p>
        <p className="text-sm" style={{ color: t.colors.secondary }}>Rs. 999 · In stock</p>
        <span className="inline-block mt-2 px-4 py-2 text-white text-sm font-medium" style={{ backgroundColor: t.colors.primary, borderRadius: t.borderRadius }}>
          Add to cart
        </span>
      </div>
    </div>
  );
}

export default function AppearancePage() {
  const [themes, setThemes] = useState(null);
  const [activeDoc, setActiveDoc] = useState(null);
  const [editing, setEditing] = useState(null); // theme object being edited (id may be undefined)
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!db) { setThemes([]); return undefined; }
    const unsubThemes = onSnapshot(collection(db, "themes"),
      (snap) => setThemes(snap.docs.map((d) => normalizeTheme({ id: d.id, ...d.data() }))),
      (err) => { setThemes([]); toast.error(`Could not load themes: ${err.message} (rules for "themes" may be missing)`); });
    const unsubActive = onSnapshot(doc(db, "settings", "theme"),
      (snap) => setActiveDoc(snap.exists() ? snap.data() : null), () => setActiveDoc(null));
    return () => { unsubThemes(); unsubActive(); };
  }, []);

  const persistActive = async (next, message) => {
    await setDoc(doc(db, "settings", "theme"), { ...next, updatedAt: serverTimestamp() }, { merge: true });
    // Mirror brand colors into settings/shop so existing storefront readers pick them up.
    await setDoc(doc(db, "settings", "shop"), {
      primaryColor: next.active.colors.primary,
      accentColor: next.active.colors.accent,
      updatedAt: serverTimestamp(),
    }, { merge: true }).catch(() => {});
    toast.success(message);
  };

  const activate = async (theme) => {
    try {
      await persistActive(activateTheme(activeDoc, theme), `Theme “${theme.name}” is now active`);
    } catch (err) { toast.error(err.message); }
  };

  const rollback = async () => {
    const next = rollbackTheme(activeDoc);
    if (!next) return toast.error("No previous theme to roll back to");
    try {
      await persistActive(next, `Rolled back to “${next.active.name}”`);
    } catch (err) { toast.error(err.message); }
  };

  const saveTheme = async (e) => {
    e.preventDefault();
    const theme = normalizeTheme(editing);
    if (!theme.name) return toast.error("Theme name is required");
    setSaving(true);
    try {
      const { id, ...data } = theme;
      if (id) {
        await updateDoc(doc(db, "themes", id), { ...data, updatedAt: serverTimestamp() });
        toast.success(`Theme “${theme.name}” saved`);
        if (activeDoc?.activeThemeId === id) await activate(theme);
      } else {
        const ref = await addDoc(collection(db, "themes"), { ...data, timestampCreate: serverTimestamp(), updatedAt: serverTimestamp() });
        toast.success(`Theme “${theme.name}” created`);
        setEditing({ ...theme, id: ref.id });
        return;
      }
      setEditing(theme);
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  };

  const createFromPreset = async (preset) => {
    const theme = normalizeTheme({ ...DEFAULT_THEME, name: preset.name, colors: { ...DEFAULT_THEME.colors, ...preset.colors } });
    try {
      const ref = await addDoc(collection(db, "themes"), { ...theme, timestampCreate: serverTimestamp(), updatedAt: serverTimestamp() });
      toast.success(`Theme “${preset.name}” created — activate it when ready`);
      setEditing({ ...theme, id: ref.id });
    } catch (err) { toast.error(err.message); }
  };

  const duplicate = async (theme) => {
    try {
      await addDoc(collection(db, "themes"), { ...duplicateTheme(theme), timestampCreate: serverTimestamp(), updatedAt: serverTimestamp() });
      toast.success(`Duplicated “${theme.name}”`);
    } catch (err) { toast.error(err.message); }
  };

  const remove = async (theme) => {
    if (activeDoc?.activeThemeId === theme.id) return toast.error("This theme is active — activate another theme first");
    if (!confirm(`Delete theme “${theme.name}”?`)) return;
    try {
      await deleteDoc(doc(db, "themes", theme.id));
      if (editing?.id === theme.id) setEditing(null);
      toast.success("Theme deleted");
    } catch (err) { toast.error(err.message); }
  };

  if (themes === null) return <LoadingSpinner size="lg" label="Loading themes…" />;
  const activeTheme = activeDoc?.active ? normalizeTheme(activeDoc.active) : null;
  const previewTheme = editing || activeTheme || DEFAULT_THEME;

  return (
    <AdminOnly>
      <main className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Palette className="w-7 h-7" /> Appearance
            </h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">
              Active theme: <strong>{activeTheme?.name || "none set (defaults)"}</strong>
              {activeDoc?.previous && <> · Previous: {normalizeTheme(activeDoc.previous).name}</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={rollback} disabled={!activeDoc?.previous}
              className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100 disabled:opacity-50">
              <RotateCcw className="w-4 h-4" /> Rollback to previous
            </button>
            <button onClick={() => setEditing({ ...DEFAULT_THEME, name: "New theme", colors: { ...DEFAULT_THEME.colors } })}
              className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium">
              <Plus className="w-4 h-4" /> New theme
            </button>
          </div>
        </div>

        <section className={cardCls}>
          <h3 className="font-semibold text-gray-900 dark:text-white mb-2">Start from a preset</h3>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((preset) => (
              <button key={preset.name} onClick={() => createFromPreset(preset)}
                className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-sm font-medium">
                <span className="w-4 h-4 rounded-full border" style={{ backgroundColor: preset.colors.primary }} />
                <span className="w-4 h-4 rounded-full border -ml-3" style={{ backgroundColor: preset.colors.accent }} />
                {preset.name}
              </button>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <section className="space-y-3">
            <h3 className="font-semibold text-gray-900 dark:text-white">Saved themes ({themes.length})</h3>
            {themes.length === 0 && (
              <p className="text-gray-500 border border-dashed rounded-xl p-8 text-center">No saved themes yet — create one from a preset or “New theme”.</p>
            )}
            {themes.map((theme) => {
              const isActive = activeDoc?.activeThemeId === theme.id;
              return (
                <div key={theme.id} className={`${cardCls} !p-4 ${isActive ? "ring-2 ring-blue-500" : ""}`}>
                  <div className="flex items-center gap-3">
                    <div className="flex -space-x-1">
                      {["primary", "accent", "secondary"].map((k) => (
                        <span key={k} className="w-6 h-6 rounded-full border-2 border-white dark:border-gray-800" style={{ backgroundColor: theme.colors[k] }} />
                      ))}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900 dark:text-white truncate">
                        {theme.name} {isActive && <span className="ml-1 px-2 py-0.5 text-xs bg-blue-100 text-blue-800 rounded-full">Active</span>}
                      </p>
                      <p className="text-xs text-gray-500">{theme.fontFamily} · radius {theme.borderRadius}px</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-3">
                    {!isActive && (
                      <button onClick={() => activate(theme)} className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-sm font-medium">
                        <Check className="w-4 h-4" /> Activate
                      </button>
                    )}
                    <button onClick={() => setEditing(theme)} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium">
                      <Eye className="w-4 h-4" /> Edit / preview
                    </button>
                    <button onClick={() => duplicate(theme)} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium">
                      <Copy className="w-4 h-4" /> Duplicate
                    </button>
                    <button onClick={() => remove(theme)} aria-label={`Delete ${theme.name}`}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-sm font-medium">
                      <Trash2 className="w-4 h-4" /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </section>

          <div className="space-y-4">
            <section className={cardCls}>
              <h3 className="font-semibold text-gray-900 dark:text-white mb-3">
                Preview{editing ? ` — ${editing.name}` : activeTheme ? ` — active (${activeTheme.name})` : " — defaults"}
              </h3>
              <ThemePreview theme={previewTheme} />
            </section>

            {editing && (
              <form onSubmit={saveTheme} className={`${cardCls} space-y-4`}>
                <h3 className="font-semibold text-gray-900 dark:text-white">{editing.id ? "Edit theme" : "New theme"}</h3>
                <div><label className={labelCls}>Name *</label>
                  <input className={inputCls} value={editing.name} required
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
                <div className="grid grid-cols-2 gap-3">
                  {COLOR_KEYS.map((key) => (
                    <div key={key}>
                      <label className={`${labelCls} capitalize`}>{key}</label>
                      <div className="flex items-center gap-2">
                        <input type="color" aria-label={`${key} color`} value={editing.colors[key]}
                          onChange={(e) => setEditing({ ...editing, colors: { ...editing.colors, [key]: e.target.value } })}
                          className="w-11 h-10 rounded border cursor-pointer shrink-0" />
                        <input className={inputCls} value={editing.colors[key]}
                          onChange={(e) => setEditing({ ...editing, colors: { ...editing.colors, [key]: e.target.value } })} />
                      </div>
                    </div>
                  ))}
                  <div><label className={labelCls}>Font family</label>
                    <select className={inputCls} value={editing.fontFamily}
                      onChange={(e) => setEditing({ ...editing, fontFamily: e.target.value })}>
                      {["Inter", "Roboto", "Open Sans", "Poppins", "system-ui"].map((f) => <option key={f}>{f}</option>)}
                    </select></div>
                  <div><label className={labelCls}>Corner radius: {editing.borderRadius}px</label>
                    <input type="range" min="0" max="32" className="w-full" value={editing.borderRadius}
                      onChange={(e) => setEditing({ ...editing, borderRadius: Number(e.target.value) })} /></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button disabled={saving} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
                    <Save className="w-4 h-4" /> {saving ? "Saving…" : "Save theme"}
                  </button>
                  {editing.id && activeDoc?.activeThemeId !== editing.id && (
                    <button type="button" onClick={() => activate(normalizeTheme(editing))}
                      className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg font-medium">
                      <Check className="w-4 h-4" /> Activate this theme
                    </button>
                  )}
                  <button type="button" onClick={() => setEditing(null)}
                    className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Close editor</button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
    </AdminOnly>
  );
}
