"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from "firebase/firestore";
import { FileText, Plus, Edit, Trash2, X, Search, Eye } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, labelCls, fmtDate } from "../products/components/shared";

/**
 * Pages CMS on the `pages` collection:
 * { title, slug, content, status: published|draft, seoTitle, seoDescription }
 * Content is plain text with blank-line paragraphs (## heading, - bullet).
 * The storefront should render published pages at /<slug> (about, contact,
 * shipping, returns, privacy, terms…) — footer links stop 404ing once it does.
 */
const STARTERS = [
  ["About Us", "about"], ["Contact", "contact"], ["Shipping & Delivery", "shipping"],
  ["Returns & Exchange", "returns"], ["Privacy Policy", "privacy"], ["Terms & Conditions", "terms"],
];
const slugify = (v) =>
  String(v || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const empty = { title: "", slug: "", content: "", status: "draft", seoTitle: "", seoDescription: "", publishAt: "" };

export default function PagesPage() {
  const [pages, setPages] = useState(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(undefined);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!db) {
      setPages([]);
      return undefined;
    }
    return onSnapshot(
      collection(db, "pages"),
      (snap) => setPages(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => {
        setPages([]);
        toast.error(`Could not load pages: ${err.message} (Firestore rules for "pages" may be missing)`);
      }
    );
  }, []);

  const filtered = useMemo(() => {
    const list = pages || [];
    if (!search.trim()) return list;
    const term = search.trim().toLowerCase();
    return list.filter((p) => p.title?.toLowerCase().includes(term) || p.slug?.includes(term));
  }, [pages, search]);

  const missingStarters = STARTERS.filter(([, slug]) => !(pages || []).some((p) => p.slug === slug));

  const openEdit = (p, starter) => {
    if (starter) setForm({ ...empty, title: starter[0], slug: starter[1], status: "published" });
    else setForm(p ? { ...empty, ...p,
      publishAt: p.publishAt
        ? new Date(typeof p.publishAt === "object" && p.publishAt.seconds
            ? p.publishAt.seconds * 1000 : p.publishAt).toISOString().slice(0, 16)
        : "",
    } : empty);
    setEditing(p || null);
  };

  const save = async (e) => {
    e.preventDefault();
    const slug = slugify(form.slug || form.title);
    if (!form.title.trim()) return toast.error("Page title is required");
    if (!slug) return toast.error("Page slug is required");
    if ((pages || []).some((p) => p.slug === slug && p.id !== editing?.id)) {
      return toast.error(`Slug /${slug} is already used`);
    }
    const publishAt = form.publishAt ? new Date(form.publishAt) : null;
    if (publishAt && Number.isNaN(publishAt.getTime()))
      return toast.error("Invalid publish date/time");
    const data = {
      title: form.title.trim(), slug, content: form.content,
      status: form.status === "published" ? "published" : "draft",
      // Scheduled publishing: future publishAt hides page on storefront.
      publishAt: publishAt ? publishAt.toISOString() : null,
      seoTitle: form.seoTitle.trim(), seoDescription: form.seoDescription.trim(),
      updatedAt: serverTimestamp(),
    };
    setSaving(true);
    try {
      if (editing?.id) await updateDoc(doc(db, "pages", editing.id), data);
      else await addDoc(collection(db, "pages"), { ...data, timestampCreate: serverTimestamp() });
      toast.success(`Page /${slug} saved (${data.status})`);
      setEditing(undefined);
    } catch (err) {
      toast.error(err.message || "Failed to save page");
    } finally {
      setSaving(false);
    }
  };

  if (pages === null) return <LoadingSpinner size="lg" label="Loading pages…" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Pages</h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">About, contact, shipping, returns and other shop pages.</p>
        </div>
        <button onClick={() => openEdit(null)} className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700">
          <Plus className="w-5 h-5" /> New page
        </button>
      </div>

      {missingStarters.length > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-4 py-3">
          <p className="text-sm font-medium text-amber-900 dark:text-amber-100 mb-2">
            Standard shop pages not created yet — footer links to these will 404 until they exist and are published:
          </p>
          <div className="flex flex-wrap gap-2">
            {missingStarters.map(([title, slug]) => (
              <button key={slug} onClick={() => openEdit(null, [title, slug])}
                className="px-3 py-1.5 bg-white dark:bg-gray-800 rounded-lg text-sm font-medium border border-amber-300 dark:border-amber-700">
                + {title} (/{slug})
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
        <input className={`${inputCls} !pl-10 !py-2.5 bg-white dark:bg-gray-800`} placeholder="Search pages…"
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <FileText className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No pages yet</h3>
        </div>
      ) : (
        <div className="overflow-x-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-700/60 text-left">
              <tr>
                <th className="px-4 py-3">Title</th><th className="px-4 py-3">URL</th>
                <th className="px-4 py-3">Status</th><th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id} className="border-t dark:border-gray-700">
                  <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">{p.title}</td>
                  <td className="px-4 py-3 text-blue-600">/{p.slug}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full ${
                      p.status === "published" ? "bg-green-100 text-green-800" : "bg-yellow-100 text-yellow-800"}`}>
                      {p.status || "draft"}
                      {p.publishAt && new Date(typeof p.publishAt === "object" && p.publishAt.seconds ? p.publishAt.seconds * 1000 : p.publishAt).getTime() > Date.now()
                        ? " · scheduled" : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{fmtDate(p.updatedAt || p.timestampCreate)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <button title="Preview" aria-label="Preview" className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg" onClick={() => setPreview(p)}>
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        title={p.status === "published" ? "Unpublish" : "Publish"}
                        className="px-2 py-1 text-xs font-medium bg-gray-100 dark:bg-gray-700 rounded-lg"
                        onClick={() => updateDoc(doc(db, "pages", p.id), {
                          status: p.status === "published" ? "draft" : "published",
                          updatedAt: serverTimestamp(),
                        }).then(() => toast.success(p.status === "published" ? "Moved to draft" : "Published"))
                          .catch((err) => toast.error(err.message))}
                      >
                        {p.status === "published" ? "Unpublish" : "Publish"}
                      </button>
                      <button title="Edit" aria-label="Edit" className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg" onClick={() => openEdit(p)}>
                        <Edit className="w-4 h-4" />
                      </button>
                      <button title="Delete" aria-label="Delete" className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        onClick={() => confirm(`Delete page "${p.title}" (/${p.slug})?`) &&
                          deleteDoc(doc(db, "pages", p.id)).then(() => toast.success("Page deleted")).catch((err) => toast.error(err.message))}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== undefined && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2" onClick={() => setEditing(undefined)}>
          <div className="w-full max-w-2xl bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-h-[94vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{editing ? "Edit page" : "New page"}</h3>
              <button onClick={() => setEditing(undefined)} aria-label="Close" className="text-gray-400"><X className="w-6 h-6" /></button>
            </div>
            <form onSubmit={save} className="p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Title *</label>
                  <input className={inputCls} value={form.title} autoFocus required
                    onChange={(e) => { set("title", e.target.value); if (!editing) set("slug", slugify(e.target.value)); }} />
                </div>
                <div>
                  <label className={labelCls}>URL slug</label>
                  <div className="flex items-center gap-1">
                    <span className="text-gray-400">/</span>
                    <input className={inputCls} value={form.slug} onChange={(e) => set("slug", slugify(e.target.value))} placeholder="about" />
                  </div>
                </div>
              </div>
              <div>
                <label className={labelCls}>Content</label>
                <textarea rows={12} className={`${inputCls} font-mono text-sm`} value={form.content}
                  onChange={(e) => set("content", e.target.value)}
                  placeholder={"Write the page here.\n\n## Heading\n- Bullet point\n- Another point\n\nBlank line = new paragraph."} />
                <p className="text-xs text-gray-500 mt-1">Plain text: blank line = paragraph, <code>## </code> = heading, <code>- </code> = bullet.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>SEO title</label>
                  <input className={inputCls} value={form.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Publish at (schedule, optional)</label>
                  <input type="datetime-local" className={inputCls} value={form.publishAt || ""}
                    onChange={(e) => set("publishAt", e.target.value)} />
                  <p className="text-xs text-gray-500 mt-1">Future date = hidden until then.</p>
                </div>
                <div>
                  <label className={labelCls}>Status</label>
                  <select className={inputCls} value={form.status} onChange={(e) => set("status", e.target.value)}>
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className={labelCls}>SEO description</label>
                  <input className={inputCls} value={form.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(undefined)} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
                  {saving ? "Saving…" : "Save page"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2" onClick={() => setPreview(null)}>
          <div className="w-full max-w-2xl bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-h-[92vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-2xl font-bold text-gray-900 dark:text-white">{preview.title}</h3>
                <p className="text-sm text-blue-600">/{preview.slug} · {preview.status}</p>
              </div>
              <button onClick={() => setPreview(null)} aria-label="Close" className="text-gray-400"><X className="w-6 h-6" /></button>
            </div>
            <div className="mt-4 space-y-3 text-gray-800 dark:text-gray-200">
              {(preview.content || "").split(/\n{2,}/).map((block, i) => {
                const lines = block.split("\n").filter(Boolean);
                if (lines.every((l) => l.startsWith("- "))) {
                  return <ul key={i} className="list-disc pl-5">{lines.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>;
                }
                if (block.startsWith("## ")) return <h4 key={i} className="text-lg font-semibold">{block.slice(3)}</h4>;
                return <p key={i} className="whitespace-pre-line">{block}</p>;
              })}
              {!preview.content && <p className="text-gray-500">No content yet.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
