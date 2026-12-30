import type { MetadataRoute } from "next";
import { siteBaseUrl } from "@/lib/shop/settings";
import { isLivePage, isLiveProduct } from "@/lib/shop/discovery";
import { isLiveBlogPost } from "@/lib/shop/blog";

export const revalidate = 3600;

const STATIC_PATHS: Array<[string, number, MetadataRoute.Sitemap[number]["changeFrequency"]]> = [
  ["/", 1, "daily"],
  ["/shop", 0.9, "daily"],
  ["/about", 0.5, "monthly"],
  ["/contact", 0.5, "monthly"],
  ["/shipping", 0.4, "monthly"],
  ["/returns", 0.4, "monthly"],
  ["/track-order", 0.3, "monthly"],
  ["/blog", 0.6, "weekly"],
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteBaseUrl();
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map(([path, priority, changeFrequency]) => ({
    url: `${base}${path}`,
    lastModified: new Date(),
    changeFrequency,
    priority,
  }));
  // Product/category URLs when Firebase Admin is configured; the static
  // sitemap still serves when it is not (builds must never fail on SEO).
  try {
    const { getAdminDb } = await import("@/lib/saas/firebase-admin");
    const db = await getAdminDb();
    const [products, categories, pages, blogPosts] = await Promise.all([
      db.collection("products").where("status", "==", "active").limit(1000).get()
        .catch(() => db.collection("products").limit(1000).get()),
      db.collection("categories").limit(200).get().catch(() => null),
      db.collection("pages").where("status", "==", "published").limit(200).get().catch(() => null),
      db.collection("blogPosts").where("status", "==", "published").limit(200).get().catch(() => null),
    ]);
    for (const doc of products.docs) {
      const p = doc.data();
      if (!isLiveProduct(p)) continue; // hides scheduled (future publishAt)
      entries.push({
        url: `${base}/product/${doc.id}`,
        lastModified: p.timestampUpdate?.toDate?.() || p.updatedAt || new Date(),
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
    if (categories) for (const doc of categories.docs)
      entries.push({
        url: `${base}/category/${doc.id}`,
        lastModified: new Date(),
        changeFrequency: "weekly",
        priority: 0.7,
      });
    if (pages) for (const doc of pages.docs) {
      if (!isLivePage(doc.data())) continue; // scheduled pages stay out
      const slug = String(doc.data().slug || "").trim();
      if (!/^[a-z0-9-]+$/.test(slug)) continue;
      entries.push({
        url: `${base}/pages/${slug}`,
        lastModified: doc.data().updatedAt?.toDate?.() || new Date(),
        changeFrequency: "monthly",
        priority: 0.5,
      });
    }
    if (blogPosts) for (const doc of blogPosts.docs) {
      if (!isLiveBlogPost(doc.data())) continue;
      const slug = String(doc.data().slug || "").trim();
      if (!/^[a-z0-9-]+$/.test(slug)) continue;
      entries.push({
        url: `${base}/blog/${slug}`,
        lastModified: doc.data().updatedAt?.toDate?.() || new Date(),
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
  } catch { /* static entries only */ }
  return entries;
}
