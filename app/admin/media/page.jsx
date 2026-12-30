"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  collection, onSnapshot, addDoc, deleteDoc, doc, serverTimestamp,
} from "firebase/firestore";
import { Image as ImageIcon, Upload, Copy, Trash2, Search, Link2 } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firestore/firebase";
import { uploadAdminImage } from "@/lib/firestore/products/write";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, fmtDate } from "../products/components/shared";

/**
 * Media library: uploads go to Cloudinary (via /api/upload) and are indexed
 * in the `media` collection { url, name, size, type, source, timestampCreate }
 * so they can be reused (copy URL into products/pages/settings). Product
 * photos already in use are listed read-only. Deleting removes the library
 * entry only — the Cloudinary asset itself is not deleted from here.
 */
export default function MediaPage() {
  const [media, setMedia] = useState(null);
  const [productImages, setProductImages] = useState([]);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("library");
  const [urlInput, setUrlInput] = useState("");
  const [uploading, setUploading] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    if (!db) {
      setMedia([]);
      return undefined;
    }
    const unsubMedia = onSnapshot(
      collection(db, "media"),
      (snap) => setMedia(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => {
        setMedia([]);
        toast.error(`Could not load media: ${err.message} (Firestore rules for "media" may be missing)`);
      }
    );
    const unsubProducts = onSnapshot(collection(db, "products"), (snap) => {
      const imgs = [];
      snap.forEach((d) => {
        const p = d.data();
        (p.imageURLs?.length ? p.imageURLs : p.imageURL ? [p.imageURL] : []).forEach((url) =>
          imgs.push({ url, name: p.name, sku: p.sku })
        );
      });
      setProductImages(imgs);
    }, () => {});
    return () => {
      unsubMedia();
      unsubProducts();
    };
  }, []);

  const items = useMemo(() => {
    const list = tab === "library" ? media || [] : productImages;
    if (!search.trim()) return list;
    const term = search.trim().toLowerCase();
    return list.filter((m) =>
      [m.name, m.sku, m.url].filter(Boolean).some((v) => String(v).toLowerCase().includes(term))
    );
  }, [media, productImages, tab, search]);

  const uploadFiles = async (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return toast.error("Choose image files");
    let ok = 0;
    for (let i = 0; i < imgs.length; i++) {
      setUploading(`Uploading ${i + 1}/${imgs.length}…`);
      try {
        const { url } = await uploadAdminImage(imgs[i], "media");
        await addDoc(collection(db, "media"), {
          url, name: imgs[i].name, size: imgs[i].size, type: imgs[i].type,
          source: "upload", timestampCreate: serverTimestamp(),
        });
        ok++;
      } catch (err) {
        toast.error(`${imgs[i].name}: ${err.message}`);
      }
    }
    setUploading("");
    if (ok) toast.success(`${ok} image${ok > 1 ? "s" : ""} added to media library`);
  };

  const addByUrl = async () => {
    const url = urlInput.trim();
    if (!/^https?:\/\//i.test(url)) return toast.error("Enter a valid image URL");
    try {
      await addDoc(collection(db, "media"), {
        url, name: url.split("/").pop()?.slice(0, 80) || "image",
        size: null, type: "url", source: "url", timestampCreate: serverTimestamp(),
      });
      setUrlInput("");
      toast.success("Image added");
    } catch (err) {
      toast.error(err.message || "Failed to add image");
    }
  };

  if (media === null) return <LoadingSpinner size="lg" label="Loading media…" />;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Media</h2>
        <p className="text-gray-600 dark:text-gray-400 mt-1">
          {media.length} library images · {productImages.length} product photos in use. Copy a URL to reuse it anywhere.
        </p>
      </div>

      <div
        className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl p-6 text-center cursor-pointer hover:border-blue-400 bg-white dark:bg-gray-800"
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); uploadFiles(e.dataTransfer.files); }}
      >
        <Upload className="w-10 h-10 mx-auto text-gray-400" />
        <p className="text-sm text-gray-500 mt-1">{uploading || "Click or drop images to upload (multiple allowed)"}</p>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => uploadFiles(e.target.files)} />
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="flex flex-1 min-w-64 gap-2">
          <input className={`${inputCls} bg-white dark:bg-gray-800`} placeholder="Add image by URL…"
            value={urlInput} onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addByUrl()} />
          <button onClick={addByUrl} className="shrink-0 flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">
            <Link2 className="w-4 h-4" /> Add URL
          </button>
        </div>
        <div className="relative flex-1 min-w-52">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input className={`${inputCls} !pl-10 bg-white dark:bg-gray-800`} placeholder="Search media…"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="flex gap-2">
        {[["library", `Library (${media.length})`], ["products", `Product photos (${productImages.length})`]].map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border ${tab === key
              ? "bg-blue-600 text-white border-blue-600"
              : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600"}`}>
            {label}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <ImageIcon className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No images here yet</h3>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {items.map((m, i) => (
            <div key={m.id || `${m.url}-${i}`} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden group">
              <img src={m.url} alt={m.name || ""} className="w-full h-36 object-cover" loading="lazy" />
              <div className="p-3">
                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{m.name || "Image"}</p>
                <p className="text-xs text-gray-500 truncate">
                  {m.sku ? `SKU ${m.sku}` : m.size ? `${Math.round(m.size / 1024)} KB` : m.source || ""}
                  {m.timestampCreate ? ` · ${fmtDate(m.timestampCreate).split(",")[0]}` : ""}
                </p>
                <div className="flex gap-2 mt-2">
                  <button
                    className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium"
                    onClick={() => { navigator.clipboard?.writeText(m.url); toast.success("Image URL copied"); }}
                  >
                    <Copy className="w-4 h-4" /> Copy URL
                  </button>
                  {tab === "library" && m.id && (
                    <button
                      title="Remove from library (Cloudinary file stays)"
                      aria-label="Remove from library"
                      className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                      onClick={() => confirm("Remove this image from the library? Products using the URL keep working.") &&
                        deleteDoc(doc(db, "media", m.id)).then(() => toast.success("Removed")).catch((err) => toast.error(err.message))}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
