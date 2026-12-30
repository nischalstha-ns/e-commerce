"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  collection, onSnapshot, addDoc, updateDoc, doc, serverTimestamp,
} from "firebase/firestore";
import {
  Plus, Trash2, Copy, Eye, EyeOff, GripVertical, Save, Rocket, History,
  ArrowUp, ArrowDown, LayoutTemplate, RotateCcw,
} from "lucide-react";
import toast from "react-hot-toast";
import AdminOnly from "../../components/AdminOnly";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, labelCls, cardCls, fmtDate } from "../../products/components/shared";
import {
  BLOCK_TYPES, createBlock, normalizeSections, moveBlock, updateBlock,
  removeBlock, duplicateBlock, slugify, validatePage, sectionsToText,
  makeRevision, pushRevision, restoreRevision, parseProductRefs,
} from "@/lib/cms/blocks";

/**
 * CMS page builder on pages/{id}: { title, slug, status, sections[],
 * revisions[] (capped snapshots), content (plain-text rendering for legacy
 * readers), seoTitle, seoDescription }. Draft/publish, drag reorder,
 * revision restore, live preview.
 */
function BlockPreview({ block, products }) {
  if (!block.visible) return null;
  if (block.type === "hero" || block.type === "banner") {
    return (
      <div className="relative rounded-xl overflow-hidden bg-gray-900 text-white">
        {block.imageUrl && <img src={block.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" />}
        <div className={`relative p-8 ${block.type === "hero" ? "py-14 text-center" : ""}`}>
          {block.heading && <h2 className="text-3xl font-bold">{block.heading}</h2>}
          {block.body && <p className="mt-2 text-gray-200 whitespace-pre-line">{block.body}</p>}
          {block.ctaLabel && block.ctaUrl && (
            <a href={block.ctaUrl} className="inline-block mt-4 px-5 py-2.5 bg-blue-600 rounded-lg font-medium">{block.ctaLabel}</a>
          )}
        </div>
      </div>
    );
  }
  if (block.type === "testimonial") {
    return (
      <figure className="rounded-xl bg-blue-50 dark:bg-blue-900/20 p-6 text-center">
        <blockquote className="text-lg italic text-gray-800 dark:text-gray-100">“{block.body}”</blockquote>
        {block.author && <figcaption className="mt-2 text-sm text-gray-500">— {block.author}</figcaption>}
      </figure>
    );
  }
  if (block.type === "product-grid") {
    const refs = parseProductRefs(block.productRefs);
    const matched = products.filter((p) =>
      refs.length === 0 ? false : refs.includes(p.id) || refs.includes(p.sku) ||
        refs.some((r) => (p.categoryName || "").toLowerCase() === r.toLowerCase())
    ).slice(0, block.columns * 2);
    return (
      <div>
        {block.heading && <h2 className="text-2xl font-bold mb-3 text-gray-900 dark:text-white">{block.heading}</h2>}
        {matched.length === 0 ? (
          <p className="text-sm text-gray-500 border border-dashed rounded-xl p-6 text-center">
            {refs.length ? `No products match: ${refs.join(", ")}` : "Add product ids/SKUs or a category name to fill this grid."}
          </p>
        ) : (
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(block.columns, 4)}, minmax(0,1fr))` }}>
            {matched.map((p) => (
              <div key={p.id} className="rounded-xl border dark:border-gray-700 overflow-hidden bg-white dark:bg-gray-800">
                {(p.imageURL || p.imageURLs?.[0]) && <img src={p.imageURL || p.imageURLs[0]} alt={p.name || ""} className="w-full h-28 object-cover" />}
                <div className="p-3">
                  <p className="font-medium truncate text-gray-900 dark:text-white">{p.name}</p>
                  <p className="text-sm text-blue-600">Rs. {p.salePrice && p.salePrice < p.price ? p.salePrice : p.price}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div>
      {block.heading && <h2 className="text-2xl font-bold mb-2 text-gray-900 dark:text-white">{block.heading}</h2>}
      {block.imageUrl && <img src={block.imageUrl} alt="" className="rounded-xl mb-3 max-h-72 w-full object-cover" />}
      {(block.body || "").split(/\n{2,}/).filter(Boolean).map((para, i) => (
        <p key={i} className="text-gray-700 dark:text-gray-300 whitespace-pre-line mb-2">{para}</p>
      ))}
      {block.ctaLabel && block.ctaUrl && <a href={block.ctaUrl} className="text-blue-600 font-medium">{block.ctaLabel} →</a>}
    </div>
  );
}

function PageBuilder() {
  const searchParams = useSearchParams();
  const [pages, setPages] = useState(null);
  const [products, setProducts] = useState([]);
  const [selectedId, setSelectedId] = useState(searchParams.get("page") || "");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [status, setStatus] = useState("draft");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [sections, setSections] = useState([]);
  const [revisions, setRevisions] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragged, setDragged] = useState(null);
  const [showPreview, setShowPreview] = useState(true);

  useEffect(() => {
    if (!db) { setPages([]); return undefined; }
    const unsubPages = onSnapshot(collection(db, "pages"),
      (snap) => setPages(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => { setPages([]); toast.error(`Could not load pages: ${err.message} (rules for "pages" may be missing)`); });
    const unsubProducts = onSnapshot(collection(db, "products"),
      (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), () => {});
    return () => { unsubPages(); unsubProducts(); };
  }, []);

  const loadPage = (p) => {
    setSelectedId(p?.id || "");
    setTitle(p?.title || "");
    setSlug(p?.slug || "");
    setStatus(p?.status === "published" ? "published" : "draft");
    setSeoTitle(p?.seoTitle || "");
    setSeoDescription(p?.seoDescription || "");
    // Pages created in the plain editor have content but no sections: seed one text block.
    setSections(p?.sections?.length ? normalizeSections(p.sections)
      : p?.content ? [{ ...createBlock("text"), heading: "", body: p.content }] : []);
    setRevisions(Array.isArray(p?.revisions) ? p.revisions : []);
    setDirty(false);
  };

  useEffect(() => {
    if (pages && selectedId && !title && !dirty) {
      const p = pages.find((x) => x.id === selectedId);
      if (p) loadPage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);

  const patchBlock = (id, patch) => { setSections((s) => updateBlock(s, id, patch)); setDirty(true); };

  const save = async (nextStatus) => {
    const finalStatus = nextStatus || status;
    const errors = validatePage({ title, slug, sections });
    if (errors.length) return toast.error(errors[0]);
    const finalSlug = slugify(slug || title);
    if ((pages || []).some((p) => p.slug === finalSlug && p.id !== selectedId)) {
      return toast.error(`Slug /${finalSlug} is already used by another page`);
    }
    const snapshot = makeRevision(
      { title: title.trim(), slug: finalSlug, status: finalStatus, sections },
      finalStatus === "published" ? "Published" : "Draft saved"
    );
    const data = {
      title: title.trim(), slug: finalSlug, status: finalStatus,
      sections, revisions: pushRevision(revisions, snapshot),
      content: sectionsToText(sections),
      seoTitle: seoTitle.trim(), seoDescription: seoDescription.trim(),
      updatedAt: serverTimestamp(),
    };
    setSaving(true);
    try {
      if (selectedId) {
        await updateDoc(doc(db, "pages", selectedId), data);
      } else {
        const ref = await addDoc(collection(db, "pages"), { ...data, timestampCreate: serverTimestamp() });
        setSelectedId(ref.id);
      }
      setStatus(finalStatus);
      setSlug(finalSlug);
      setRevisions(data.revisions);
      setDirty(false);
      toast.success(finalStatus === "published" ? `Published /${finalSlug}` : `Draft saved /${finalSlug}`);
    } catch (err) {
      toast.error(err.message || "Failed to save page");
    } finally { setSaving(false); }
  };

  const restore = (rev) => {
    const restored = restoreRevision(revisions, rev.id);
    if (!restored) return;
    if (!confirm(`Restore revision from ${fmtDate(rev.savedAt)}? Unsaved changes will be replaced (save after to persist).`)) return;
    setTitle(restored.title); setSlug(restored.slug); setStatus(restored.status);
    setSections(restored.sections); setDirty(true);
    toast.success("Revision loaded — press Save/Publish to persist it");
  };

  const sortedPages = useMemo(
    () => [...(pages || [])].sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""))),
    [pages]
  );

  if (pages === null) return <LoadingSpinner size="lg" label="Loading page builder…" />;

  return (
    <main className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <LayoutTemplate className="w-7 h-7" /> Page Builder
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">Build shop pages from blocks — drag to reorder, preview live, publish when ready. Published pages render at /pages/[slug]; slug “home” becomes the homepage, and about/help/returns/shipping/contact override those info pages.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setShowPreview((v) => !v)} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">
            {showPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />} Preview
          </button>
          <button disabled={saving} onClick={() => save("draft")} className="flex items-center gap-2 px-4 py-2.5 bg-gray-800 dark:bg-gray-700 text-white rounded-lg font-medium disabled:opacity-50">
            <Save className="w-4 h-4" /> {saving ? "Saving…" : "Save draft"}
          </button>
          <button disabled={saving} onClick={() => save("published")} className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
            <Rocket className="w-4 h-4" /> Publish
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Choose page to edit"
          className={`${inputCls} !w-auto bg-white dark:bg-gray-800`}
          value={selectedId}
          onChange={(e) => {
            const p = sortedPages.find((x) => x.id === e.target.value);
            if (dirty && !confirm("Discard unsaved changes?")) return;
            loadPage(p || null);
          }}
        >
          <option value="">— New page —</option>
          {sortedPages.map((p) => (
            <option key={p.id} value={p.id}>{p.title} (/{p.slug}) · {p.status || "draft"}</option>
          ))}
        </select>
        <button onClick={() => { if (!dirty || confirm("Discard unsaved changes?")) loadPage(null); }}
          className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg font-medium">
          <Plus className="w-4 h-4" /> New page
        </button>
        <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${status === "published" ? "bg-green-100 text-green-800" : "bg-yellow-100 text-yellow-800"}`}>
          {status}{dirty ? " · unsaved changes" : ""}
        </span>
        {slug && status === "published" && (
          <a href={`/${slugify(slug)}`} target="_blank" rel="noreferrer" className="text-sm text-blue-600 font-medium">View /{slugify(slug)} ↗</a>
        )}
      </div>

      <div className={`grid grid-cols-1 ${showPreview ? "xl:grid-cols-2" : ""} gap-6 items-start`}>
        <div className="space-y-4">
          <section className={`${cardCls} space-y-3`}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div><label className={labelCls}>Page title *</label>
                <input className={inputCls} value={title} onChange={(e) => { setTitle(e.target.value); if (!selectedId) setSlug(slugify(e.target.value)); setDirty(true); }} placeholder="About Us" /></div>
              <div><label className={labelCls}>URL slug</label>
                <div className="flex items-center gap-1"><span className="text-gray-400">/</span>
                  <input className={inputCls} value={slug} onChange={(e) => { setSlug(slugify(e.target.value)); setDirty(true); }} placeholder="about" /></div></div>
              <div><label className={labelCls}>SEO title</label>
                <input className={inputCls} value={seoTitle} onChange={(e) => { setSeoTitle(e.target.value); setDirty(true); }} /></div>
              <div><label className={labelCls}>SEO description</label>
                <input className={inputCls} value={seoDescription} onChange={(e) => { setSeoDescription(e.target.value); setDirty(true); }} /></div>
            </div>
          </section>

          <section className={cardCls}>
            <h3 className="font-semibold text-gray-900 dark:text-white mb-2">Add block</h3>
            <div className="flex flex-wrap gap-2">
              {BLOCK_TYPES.map((b) => (
                <button key={b.type} title={b.hint}
                  onClick={() => { setSections((s) => [...s, createBlock(b.type)]); setDirty(true); }}
                  className="px-3 py-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg text-sm font-medium border border-blue-200 dark:border-blue-800">
                  + {b.label}
                </button>
              ))}
            </div>
          </section>

          {sections.length === 0 && (
            <p className="text-center text-gray-500 py-10 border border-dashed rounded-xl">No blocks yet — add a hero, text or product grid above.</p>
          )}

          {sections.map((block, i) => (
            <section
              key={block.id}
              draggable
              onDragStart={() => setDragged(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged !== null && dragged !== i) { setSections((s) => moveBlock(s, dragged, i)); setDirty(true); }
                setDragged(null);
              }}
              className={`${cardCls} space-y-3 ${dragged === i ? "opacity-50" : ""} ${block.visible ? "" : "opacity-70"}`}
            >
              <div className="flex items-center gap-2">
                <GripVertical className="w-5 h-5 text-gray-400 cursor-grab shrink-0" />
                <span className="font-semibold text-gray-900 dark:text-white capitalize">{block.type.replace("-", " ")}</span>
                <span className="text-xs text-gray-400">#{i + 1}</span>
                <div className="flex-1" />
                <button aria-label="Move up" disabled={i === 0} className="p-1.5 text-gray-500 disabled:opacity-30 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                  onClick={() => { setSections((s) => moveBlock(s, i, i - 1)); setDirty(true); }}><ArrowUp className="w-4 h-4" /></button>
                <button aria-label="Move down" disabled={i === sections.length - 1} className="p-1.5 text-gray-500 disabled:opacity-30 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                  onClick={() => { setSections((s) => moveBlock(s, i, i + 1)); setDirty(true); }}><ArrowDown className="w-4 h-4" /></button>
                <button aria-label={block.visible ? "Hide block" : "Show block"} className="p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                  onClick={() => patchBlock(block.id, { visible: !block.visible })}>{block.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}</button>
                <button aria-label="Duplicate block" className="p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                  onClick={() => { setSections((s) => duplicateBlock(s, block.id)); setDirty(true); }}><Copy className="w-4 h-4" /></button>
                <button aria-label="Delete block" className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                  onClick={() => { if (confirm("Delete this block?")) { setSections((s) => removeBlock(s, block.id)); setDirty(true); } }}><Trash2 className="w-4 h-4" /></button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {block.type !== "testimonial" && (
                  <div className="md:col-span-2"><label className={labelCls}>Heading</label>
                    <input className={inputCls} value={block.heading} onChange={(e) => patchBlock(block.id, { heading: e.target.value })} /></div>
                )}
                <div className="md:col-span-2">
                  <label className={labelCls}>{block.type === "testimonial" ? "Quote" : "Text"}</label>
                  <textarea rows={block.type === "text" ? 5 : 3} className={inputCls} value={block.body}
                    onChange={(e) => patchBlock(block.id, { body: e.target.value })} />
                </div>
                {(block.type === "hero" || block.type === "banner" || block.type === "text") && (
                  <div className="md:col-span-2"><label className={labelCls}>Image URL (from Media library)</label>
                    <input className={inputCls} value={block.imageUrl} placeholder="https://…"
                      onChange={(e) => patchBlock(block.id, { imageUrl: e.target.value })} /></div>
                )}
                {block.type === "product-grid" && (
                  <>
                    <div><label className={labelCls}>Product ids / SKUs / category</label>
                      <input className={inputCls} value={block.productRefs} placeholder="SKU-1, SKU-2 or Shoes"
                        onChange={(e) => patchBlock(block.id, { productRefs: e.target.value })} /></div>
                    <div><label className={labelCls}>Columns</label>
                      <select className={inputCls} value={block.columns}
                        onChange={(e) => patchBlock(block.id, { columns: Number(e.target.value) })}>
                        {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select></div>
                  </>
                )}
                {block.type === "testimonial" && (
                  <div><label className={labelCls}>Author</label>
                    <input className={inputCls} value={block.author} onChange={(e) => patchBlock(block.id, { author: e.target.value })} /></div>
                )}
                {(block.type === "hero" || block.type === "banner" || block.type === "text") && (
                  <>
                    <div><label className={labelCls}>Button label</label>
                      <input className={inputCls} value={block.ctaLabel} onChange={(e) => patchBlock(block.id, { ctaLabel: e.target.value })} /></div>
                    <div><label className={labelCls}>Button URL</label>
                      <input className={inputCls} value={block.ctaUrl} placeholder="/products"
                        onChange={(e) => patchBlock(block.id, { ctaUrl: e.target.value })} /></div>
                  </>
                )}
              </div>
            </section>
          ))}

          {revisions.length > 0 && (
            <section className={cardCls}>
              <h3 className="font-semibold text-gray-900 dark:text-white mb-2 flex items-center gap-2">
                <History className="w-4 h-4" /> Revisions ({revisions.length})
              </h3>
              <ul className="space-y-2 text-sm">
                {revisions.map((rev) => (
                  <li key={rev.id} className="flex flex-wrap items-center gap-3 border-b dark:border-gray-700 last:border-0 pb-2">
                    <span className="text-gray-500">{fmtDate(rev.savedAt)}</span>
                    <span className="font-medium text-gray-900 dark:text-white">{rev.label}</span>
                    <span className="text-gray-500">{rev.sections?.length || 0} blocks · {rev.status}</span>
                    <button onClick={() => restore(rev)} className="ml-auto flex items-center gap-1 px-2.5 py-1 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">
                      <RotateCcw className="w-3.5 h-3.5" /> Restore
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {showPreview && (
          <section className="xl:sticky xl:top-24 bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5 space-y-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
              Preview · /{slugify(slug || title) || "page"} · {status}
            </p>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{title || "Untitled page"}</h1>
            {sections.filter((b) => b.visible).length === 0 && <p className="text-gray-500">Nothing to preview yet.</p>}
            {sections.map((b) => <BlockPreview key={b.id} block={b} products={products} />)}
          </section>
        )}
      </div>
    </main>
  );
}

export default function PageBuilderPage() {
  return (
    <AdminOnly>
      <Suspense fallback={<LoadingSpinner size="lg" label="Loading page builder…" />}>
        <PageBuilder />
      </Suspense>
    </AdminOnly>
  );
}
