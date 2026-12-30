"use client";

/**
 * Storefront blog post — published, non-scheduled posts only.
 * Content is plain text (blank-line paragraphs, "## " headings,
 * "- " bullets) rendered as React text nodes, never raw HTML.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firestore/firebase";
import { isLiveBlogPost } from "@/lib/shop/blog";
import Header from "../../components/Header.jsx";
import StorefrontFooter from "../../components/StorefrontFooter.jsx";
import LoadingSpinner from "../../components/LoadingSpinner";

function renderContent(content) {
  const blocks = String(content || "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block, i) => {
    if (block.startsWith("## "))
      return (
        <h2 key={i} className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-8 mb-3">
          {block.slice(3)}
        </h2>
      );
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length && lines.every((l) => l.startsWith("- ")))
      return (
        <ul key={i} className="list-disc pl-6 space-y-1 text-gray-700 dark:text-gray-300 my-4">
          {lines.map((l, j) => <li key={j}>{l.slice(2)}</li>)}
        </ul>
      );
    return (
      <p key={i} className="text-gray-700 dark:text-gray-300 leading-relaxed my-4">
        {lines.join(" ")}
      </p>
    );
  });
}

export default function BlogPostPage() {
  const { slug } = useParams();
  const [post, setPost] = useState(undefined); // undefined=loading, null=not found

  useEffect(() => {
    if (!db || !slug) {
      setPost(null);
      return;
    }
    let cancelled = false;
    getDocs(
      query(
        collection(db, "blogPosts"),
        where("slug", "==", String(slug)),
        where("status", "==", "published")
      )
    )
      .then((snap) => {
        if (cancelled) return;
        const found = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .find((p) => isLiveBlogPost(p));
        setPost(found || null);
        if (found) document.title = found.seoTitle || found.title;
      })
      .catch(() => !cancelled && setPost(null));
    return () => { cancelled = true; };
  }, [slug]);

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900 flex flex-col">
      <Header />
      <main className="flex-1 container mx-auto px-4 py-10 max-w-3xl w-full">
        {post === undefined ? (
          <div className="flex justify-center py-16">
            <LoadingSpinner size="lg" label="Loading post…" />
          </div>
        ) : post === null ? (
          <div className="text-center py-16">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Post Not Found</h1>
            <p className="text-gray-600 dark:text-gray-400 mt-2">
              This post does not exist or has not been published yet.
            </p>
            <Link href="/blog" className="inline-block mt-4 text-blue-600 font-semibold hover:underline">
              Back to blog
            </Link>
          </div>
        ) : (
          <article>
            <Link href="/blog" className="text-sm text-blue-600 dark:text-blue-400 font-semibold hover:underline">
              ← All posts
            </Link>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mt-3">{post.title}</h1>
            <p className="text-sm text-gray-500 mt-2">
              {post.author ? `By ${post.author}` : ""}
              {Array.isArray(post.tags) && post.tags.length
                ? `${post.author ? " · " : ""}${post.tags.join(", ")}`
                : ""}
            </p>
            {post.coverImage && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={post.coverImage} alt="" className="w-full rounded-xl mt-6 object-cover max-h-96" />
            )}
            <div className="mt-4">{renderContent(post.content)}</div>
          </article>
        )}
      </main>
      <StorefrontFooter />
    </div>
  );
}
