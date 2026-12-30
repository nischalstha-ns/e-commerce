import type { MetadataRoute } from "next";
import { siteBaseUrl } from "@/lib/shop/settings";

export default function robots(): MetadataRoute.Robots {
  const base = siteBaseUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin", "/super-admin", "/test-admin", "/api/",
        "/checkout", "/cart", "/orders", "/profile", "/dashboard",
        "/billing", "/onboarding", "/login", "/sign-up", "/forgot-password",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
