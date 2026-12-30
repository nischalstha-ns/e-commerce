"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from "firebase/firestore";
import { Newspaper, Plus, Edit, Trash2, Search, Eye } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, labelCls, fmtDate } from "../products/components/shared";
import { normalizeBlogPost, slugifyBlog } from "@/lib/shop/blog";

/**
 * Blog management on the `blogPosts` collection. Published posts render
 * at /blog and /blog/[slug]; drafts/scheduled stay hidden (rules +
 * isLiveBlogPost). Content is plain text: blank line = new paragraph,
 * "## " = heading, "- " = bullet — never raw HTML.
 */
const empty = {
  title: "", slug: "", excerpt: "", content: "", coverImage: "", author: "",
  tags: "", status: "draft", publishAt: "", seoTitle: "", seoDescription: "",
};

export default function BlogAdminPage() {
  const [posts, setPosts] = useState(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(undefined); // undefined=closed, null=new
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!db) {
      setPosts([]);
      return undefined;
    }
    return onSnapshot(
      collection(db, "blogPosts"),
      (snap) =>
        setPosts(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(b.updatedAt?.seconds || b.timestampCreate?.seconds || "")
              .localeCompare(String(a.updatedAt?.seconds || a.timestampCreate?.seconds || "")))
        ),
      (err) => {
        setPosts([]);
        toast.error(`Could not load posts: ${err.message} (Firestore rules for "blogPosts" may need deploying)`);
      }
    );
  }, []);

  const filtered = useMemo(() => {
    const list = posts || [];
    if (!search.trim()) return list;
    const term = search.trim().toLowerCase();
    return list.filter(
      (p) => p.title?.toLowerCase().includes(term) || p.slug?.includes(term)
    );
  }, [posts, search]);

  const openEdit = (post) => {
    setForm(
      post
        ? {
            ...empty, ...post,
            tags: Array.isArray(post.tags) ? post.tags.join(", ") : post.tags || "",
            publishAt: post.publishAt
              ? new Date(
                  typeof post.publishAt === "object" && post.publishAt.seconds
                    ? post.publishAt.seconds * 1000
                    : post.publishAt
                ).toISOString().slice(0, 16)
              : "",
          }
        : empty
    );
    setEditing(post || null);
  };

  const save = async (e) => {
    e.preventDefault();
    let data;
    try {
      data = normalizeBlogPost({
        ...form,
        publishAt: form.publishAt ? new Date(form.publishAt).toISOString() : null,
      });
    } catch (err) {
      return toast.error(err.message);
    }
    if ((posts || []).some((p) => p.slug === data.slug && p.id !== editing?.id))
      return toast.error(`Slug /blog/${data.slug} is already used`);
    setSaving(true);
    try {
      const payload = { ...data, updatedAt: serverTimestamp() };
      if (editing?.id) await updateDoc(doc(db, "blogPosts", editing.id), payload);
      else await addDoc(collection(db, "blogPosts"), { ...payload, timestampCreate: serverTimestamp() });
      toast.success(`Post /blog/${data.slug} saved (${data.status})`);
      setEditing(undefined);
    } catch (err) {
      toast.error(err.message || "Failed to save post");
    } finally {
      setSaving(false);
    }
  };

  if (posts === null) return <LoadingSpinner size="lg" label="Loading blog…" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Blog</h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Stories, new-arrival notes and style guides — published posts appear at <code>/blog</code>.
          </p>
        </div>
        <button onClick={() => openEdit(null)}
          className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700">
          <Plus className="w-5 h-5" /> New post
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
        <input className={`${inputCls} !pl-10 !py-2.5 bg-white dark:bg-gray-800`}
          placeholder="Search posts…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <Newspaper className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No posts yet</h3>
          <p className="text-gray-500 mt-1">Write your first post — it helps customers find the shop on Google.</p>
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
                  <td className="px-4 py-3 text-blue-600">/blog/{p.slug}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full ${
                      p.status === "published" ? "bg-green-100 text-green-800" : "bg-yellow-100 text-yellow-800"}`}>
                      {p.status || "draft"}
                      {p.publishAt && new Date(p.publishAt).getTime() > Date.now() ? " · scheduled" : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{fmtDate(p.updatedAt || p.timestampCreate)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      {p.status === "published" && (
                        <a title="View on storefront" href={`/blog/${p.slug}`} target="_blank" rel="noreferrer"
                          className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
                          <Eye className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        className="px-2 py-1 text-xs font-medium bg-gray-100 dark:bg-gray-700 rounded-lg"
                        onClick={() => updateDoc(doc(db, "blogPosts", p.id), {
                          status: p.status === "published" ? "draft" : "published",
                          updatedAt: serverTimestamp(),
                        }).then(() => toast.success(p.status === "published" ? "Moved to draft" : "Published"))
                          .catch((err) => toast.error(err.message))}>
                        {p.status === "published" ? "Unpublish" : "Publish"}
                      </button>
                      <button title="Edit" aria-label="Edit" onClick={() => openEdit(p)}
                        className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg">
                        <Edit className="w-4 h-4" />
                      </button>
                      <button title="Delete" aria-label="Delete"
                        className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        onClick={() => confirm(`Delete post "${p.title}"?`) &&
                          deleteDoc(doc(db, "blogPosts", p.id))
                            .then(() => toast.success("Post deleted"))
                            .catch((err) => toast.error(err.message))}>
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
        <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center overflow-y-auto p-4">
          <form onSubmit={save}
            className="bg-white dark:bg-gray-800 rounded-xl w-full max-w-3xl my-8 p-6 space-y-4">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white">
              {editing?.id ? "Edit post" : "New post"}
            </h3>
            <div>
              <label className={labelCls}>Title *</label>
              <input className={inputCls} value={form.title} required
                onChange={(e) => {
                  set("title", e.target.value);
                  if (!editing?.id) set("slug", slugifyBlog(e.target.value));
                }} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Slug (/blog/…)</label>
                <input className={inputCls} value={form.slug}
                  onChange={(e) => set("slug", slugifyBlog(e.target.value))} />
              </div>
              <div>
                <label className={labelCls}>Author</label>
                <input className={inputCls} value={form.author}
                  onChange={(e) => set("author", e.target.value)} placeholder="Shop team" />
              </div>
              <div>
                <label className={labelCls}>Cover image URL</label>
                <input className={inputCls} value={form.coverImage}
                  onChange={(e) => set("coverImage", e.target.value)} placeholder="https://…" />
              </div>
              <div>
                <label className={labelCls}>Tags (comma separated)</label>
                <input className={inputCls} value={form.tags}
                  onChange={(e) => set("tags", e.target.value)} placeholder="kurti, new arrival" />
              </div>
              <div>
                <label className={labelCls}>Status</label>
                <select className={inputCls} value={form.status}
                  onChange={(e) => set("status", e.target.value)}>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Publish at (optional, scheduling)</label>
                <input type="datetime-local" className={inputCls} value={form.publishAt}
                  onChange={(e) => set("publishAt", e.target.value)} />
              </div>
            </div>
            <div>
              <label className={labelCls}>Excerpt (blank = first lines of content)</label>
              <textarea className={inputCls} rows={2} value={form.excerpt}
                onChange={(e) => set("excerpt", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Content</label>
              <textarea className={inputCls} rows={12} value={form.content}
                onChange={(e) => set("content", e.target.value)}
                placeholder={"Write the post…\n\n## A heading\n- A bullet point\n- Another point"} />
              <p className="text-xs text-gray-500 mt-1">
                Blank line = new paragraph · <code>## </code> = heading · <code>- </code> = bullet.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>SEO title</label>
                <input className={inputCls} value={form.seoTitle}
                  onChange={(e) => set("seoTitle", e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>SEO description</label>
                <input className={inputCls} value={form.seoDescription}
                  onChange={(e) => set("seoDescription", e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(undefined)}
                className="px-4 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">
                Cancel
              </button>
              <button type="submit" disabled={saving}
                className="px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
                {saving ? "Saving…" : "Save post"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
