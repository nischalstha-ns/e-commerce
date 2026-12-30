"use client";

/** Storefront blog index — published, non-scheduled posts only. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firestore/firebase";
import { isLiveBlogPost } from "@/lib/shop/blog";
import Header from "../components/Header.jsx";
import StorefrontFooter from "../components/StorefrontFooter.jsx";
import LoadingSpinner from "../components/LoadingSpinner";

const fmtDate = (v) => {
  const t =
    typeof v === "object" && v?.seconds ? v.seconds * 1000 : new Date(v).getTime();
  return Number.isFinite(t)
    ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
};

export default function BlogPage() {
  const [posts, setPosts] = useState(null);

  useEffect(() => {
    if (!db) {
      setPosts([]);
      return undefined;
    }
    // Rules only allow public reads of published posts, so the query
    // must constrain status; scheduled posts are filtered client-side.
    return onSnapshot(
      query(collection(db, "blogPosts"), where("status", "==", "published")),
      (snap) =>
        setPosts(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((p) => isLiveBlogPost(p))
            .sort((a, b) =>
              String(b.publishAt || b.timestampCreate?.seconds || "")
                .localeCompare(String(a.publishAt || a.timestampCreate?.seconds || "")))
        ),
      () => setPosts([])
    );
  }, []);

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900 flex flex-col">
      <Header />
      <main className="flex-1 container mx-auto px-4 py-10 max-w-5xl w-full">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Blog</h1>
        <p className="text-gray-600 dark:text-gray-400 mt-2">
          New arrivals, style notes and shop news.
        </p>
        {posts === null ? (
          <div className="flex justify-center py-16">
            <LoadingSpinner size="lg" label="Loading posts…" />
          </div>
        ) : posts.length === 0 ? (
          <p className="text-gray-500 py-16 text-center">
            No posts yet — check back soon, or{" "}
            <Link href="/shop" className="text-blue-600 font-semibold hover:underline">
              browse the shop
            </Link>
            .
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-8">
            {posts.map((p) => (
              <article key={p.id}
                className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden bg-white dark:bg-gray-800">
                {p.coverImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.coverImage} alt="" className="w-full h-48 object-cover" loading="lazy" />
                )}
                <div className="p-5">
                  <p className="text-xs text-gray-500">
                    {fmtDate(p.publishAt || p.timestampCreate)}
                    {p.author ? ` · ${p.author}` : ""}
                  </p>
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mt-1">
                    <Link href={`/blog/${p.slug}`} className="hover:underline">{p.title}</Link>
                  </h2>
                  {p.excerpt && (
                    <p className="text-gray-600 dark:text-gray-400 mt-2 text-sm">{p.excerpt}</p>
                  )}
                  <Link href={`/blog/${p.slug}`}
                    className="inline-block mt-3 text-blue-600 dark:text-blue-400 font-semibold text-sm hover:underline">
                    Read more
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
      <StorefrontFooter />
    </div>
  );
}
