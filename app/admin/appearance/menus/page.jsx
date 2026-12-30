"use client";

import { useEffect, useState } from "react";
import { doc, getDoc, setDoc, serverTimestamp, collection, onSnapshot } from "firebase/firestore";
import { Menu as MenuIcon, Plus, Trash2, GripVertical, Eye, EyeOff, Save, ArrowUp, ArrowDown } from "lucide-react";
import toast from "react-hot-toast";
import AdminOnly from "../../components/AdminOnly";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, cardCls } from "../../products/components/shared";
import { normalizeMenus, validateMenuLink, moveMenuLink, DEFAULT_MENUS } from "@/lib/cms/appearance";

/**
 * Header/footer menu editor persisted to settings/menus
 * { header: MenuLink[], footer: MenuLink[] }. Published pages can be added
 * in one click (links to /pages/[slug]). Storefront header/footer
 * consume this doc; missing doc falls back to DEFAULT_MENUS.
 */
function MenuEditor({ title, links, onChange, pages }) {
  const [draft, setDraft] = useState({ label: "", url: "" });
  const [dragged, setDragged] = useState(null);

  const add = (link) => {
    const errors = validateMenuLink(link);
    if (errors.length) return toast.error(errors[0]);
    onChange([...links, { id: `link-${Date.now().toString(36)}`, label: link.label.trim(), url: link.url.trim(), visible: true }]);
    setDraft({ label: "", url: "" });
  };
  const patch = (id, p) => onChange(links.map((l) => (l.id === id ? { ...l, ...p } : l)));

  return (
    <section className={`${cardCls} space-y-3`}>
      <h3 className="font-semibold text-gray-900 dark:text-white">{title} ({links.length} links)</h3>
      {links.length === 0 && <p className="text-sm text-gray-500">No links yet.</p>}
      {links.map((link, i) => (
        <div
          key={link.id}
          draggable
          onDragStart={() => setDragged(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (dragged !== null && dragged !== i) onChange(moveMenuLink(links, dragged, i));
            setDragged(null);
          }}
          className={`flex items-center gap-2 ${dragged === i ? "opacity-50" : ""}`}
        >
          <GripVertical className="w-4 h-4 text-gray-400 cursor-grab shrink-0" />
          <input aria-label="Link label" className={`${inputCls} !w-40`} value={link.label}
            onChange={(e) => patch(link.id, { label: e.target.value })} />
          <input aria-label="Link URL" className={inputCls} value={link.url}
            onChange={(e) => patch(link.id, { url: e.target.value })} />
          <button aria-label="Move up" disabled={i === 0} className="p-1.5 text-gray-500 disabled:opacity-30"
            onClick={() => onChange(moveMenuLink(links, i, i - 1))}><ArrowUp className="w-4 h-4" /></button>
          <button aria-label="Move down" disabled={i === links.length - 1} className="p-1.5 text-gray-500 disabled:opacity-30"
            onClick={() => onChange(moveMenuLink(links, i, i + 1))}><ArrowDown className="w-4 h-4" /></button>
          <button aria-label={link.visible ? "Hide link" : "Show link"} className="p-1.5 text-gray-500"
            onClick={() => patch(link.id, { visible: !link.visible })}>
            {link.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
          <button aria-label="Delete link" className="p-1.5 text-red-600"
            onClick={() => onChange(links.filter((l) => l.id !== link.id))}><Trash2 className="w-4 h-4" /></button>
        </div>
      ))}

      <div className="flex flex-wrap gap-2 pt-2 border-t dark:border-gray-700">
        <input aria-label="New link label" className={`${inputCls} !w-40`} placeholder="Label" value={draft.label}
          onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
        <input aria-label="New link URL" className={`${inputCls} flex-1 min-w-40`} placeholder="/about or https://…" value={draft.url}
          onChange={(e) => setDraft({ ...draft, url: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && add(draft)} />
        <button onClick={() => add(draft)} className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-lg font-medium">
          <Plus className="w-4 h-4" /> Add link
        </button>
      </div>

      {pages.length > 0 && (
        <div>
          <p className="text-xs text-gray-500 mb-1.5">Add a published page:</p>
          <div className="flex flex-wrap gap-1.5">
            {pages.map((p) => (
              <button key={p.id} onClick={() => add({ label: p.title, url: `/pages/${p.slug}` })}
                className="px-2.5 py-1 bg-gray-100 dark:bg-gray-700 rounded-full text-xs font-medium">
                + {p.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function MenusPage() {
  const [menus, setMenus] = useState(null);
  const [pages, setPages] = useState([]);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!db) { setMenus(normalizeMenus(null)); return undefined; }
    getDoc(doc(db, "settings", "menus"))
      .then((snap) => setMenus(normalizeMenus(snap.exists() ? snap.data() : null)))
      .catch((err) => {
        setMenus(normalizeMenus(null));
        toast.error(`Could not load menus: ${err.message} (rules for settings/menus may be missing)`);
      });
    return onSnapshot(collection(db, "pages"),
      (snap) => setPages(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.status === "published")),
      () => setPages([]));
  }, []);

  const update = (key, links) => { setMenus((m) => ({ ...m, [key]: links })); setDirty(true); };

  const save = async () => {
    for (const link of [...menus.header, ...menus.footer]) {
      const errors = validateMenuLink(link);
      if (errors.length) return toast.error(`"${link.label || "link"}": ${errors[0]}`);
    }
    setSaving(true);
    try {
      await setDoc(doc(db, "settings", "menus"), { ...menus, updatedAt: serverTimestamp() }, { merge: true });
      setDirty(false);
      toast.success("Menus saved");
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  };

  if (!menus) return <LoadingSpinner size="lg" label="Loading menus…" />;

  return (
    <AdminOnly>
      <main className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <MenuIcon className="w-7 h-7" /> Menus
            </h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">Header and footer navigation links. Drag to reorder.{dirty ? " Unsaved changes." : ""}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => { setMenus(DEFAULT_MENUS); setDirty(true); }}
              className="px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">
              Reset to defaults
            </button>
            <button disabled={saving} onClick={save}
              className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
              <Save className="w-4 h-4" /> {saving ? "Saving…" : "Save menus"}
            </button>
          </div>
        </div>

        <section className={cardCls}>
          <h3 className="font-semibold text-gray-900 dark:text-white mb-2">Preview</h3>
          <div className="rounded-lg border dark:border-gray-700 overflow-hidden">
            <div className="flex flex-wrap gap-4 px-4 py-3 bg-white dark:bg-gray-800 border-b dark:border-gray-700">
              <strong className="text-gray-900 dark:text-white">NFS</strong>
              {menus.header.filter((l) => l.visible).map((l) => (
                <a key={l.id} href={l.url} className="text-blue-600">{l.label}</a>
              ))}
            </div>
            <div className="flex flex-wrap gap-4 px-4 py-3 bg-gray-50 dark:bg-gray-900">
              {menus.footer.filter((l) => l.visible).map((l) => (
                <a key={l.id} href={l.url} className="text-gray-600 dark:text-gray-300 text-sm">{l.label}</a>
              ))}
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <MenuEditor title="Header menu" links={menus.header} pages={pages} onChange={(links) => update("header", links)} />
          <MenuEditor title="Footer menu" links={menus.footer} pages={pages} onChange={(links) => update("footer", links)} />
        </div>
      </main>
    </AdminOnly>
  );
}
