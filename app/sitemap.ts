import type { MetadataRoute } from "next";
import { siteBaseUrl } from "@/lib/shop/settings";

export const revalidate = 3600;

const STATIC_PATHS: Array<[string, number, MetadataRoute.Sitemap[number]["changeFrequency"]]> = [
  ["/", 1, "daily"],
  ["/shop", 0.9, "daily"],
  ["/about", 0.5, "monthly"],
  ["/contact", 0.5, "monthly"],
  ["/shipping", 0.4, "monthly"],
  ["/returns", 0.4, "monthly"],
  ["/track-order", 0.3, "monthly"],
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
    const [products, categories] = await Promise.all([
      db.collection("products").where("status", "==", "active").limit(1000).get()
        .catch(() => db.collection("products").limit(1000).get()),
      db.collection("categories").limit(200).get().catch(() => null),
    ]);
    for (const doc of products.docs) {
      const p = doc.data();
      if (p.status && p.status !== "active") continue;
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
  } catch { /* static entries only */ }
  return entries;
}
