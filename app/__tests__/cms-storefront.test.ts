import { readFileSync } from "fs";
import { join } from "path";
import {
  safeUrl, safeImageUrl, escapeHtml, sanitizeSections, normalizeCmsPage,
  pickPublishedPage, pageSections, resolveMenus, moduleEnabled,
  filterMenuForModules, checkoutGates, matchGridProducts,
  validateGuestReview, reviewDisplayName, reviewIsVerified,
  HOME_PAGE_SLUGS, INFO_PAGE_SLUGS,
} from "@/lib/cms/storefront";
import { DEFAULT_MENUS, MODULE_DEFS } from "@/lib/cms/appearance";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

describe("safe URLs / escaping", () => {
  test("allows relative, anchor, https, tel, mailto", () => {
    expect(safeUrl("/shop?sale=1")).toBe("/shop?sale=1");
    expect(safeUrl("#top")).toBe("#top");
    expect(safeUrl("https://example.com/x")).toBe("https://example.com/x");
    expect(safeUrl("tel:+9779812345678")).toBe("tel:+9779812345678");
    expect(safeUrl("mailto:shop@example.com")).toBe("mailto:shop@example.com");
  });
  test("rejects script/data/protocol-relative/backslash tricks", () => {
    for (const bad of [
      "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>",
      "//evil.example/phish", "/\\evil.example", "https://exa mple.com",
      "vbscript:x", "", "  ", "shop", "ftp://example.com",
    ]) expect(safeUrl(bad)).toBeNull();
    expect(safeImageUrl("data:image/svg+xml,<svg onload=alert(1)>")).toBeNull();
    expect(safeImageUrl("//cdn.example/x.png")).toBeNull();
    expect(safeImageUrl("/banner.png")).toBe("/banner.png");
    expect(safeImageUrl("https://cdn.example/x.png")).toBe("https://cdn.example/x.png");
  });
  test("escapeHtml escapes markup", () => {
    expect(escapeHtml('<img src=x onerror="a">&\''))
      .toBe("&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
  });
});

describe("CMS sections/pages", () => {
  test("sanitize drops hidden/empty and strips unsafe urls, keeps text as text", () => {
    const out = sanitizeSections([
      { id: "1", type: "hero", heading: "<script>alert(1)</script>", body: "Hi",
        ctaLabel: "Click", ctaUrl: "javascript:alert(1)", imageUrl: "data:x", visible: true },
      { id: "2", type: "text", heading: "Hidden", body: "x", visible: false },
      { id: "3", type: "text", heading: "", body: "", visible: true },
      { id: "4", type: "banner", heading: "Sale", ctaLabel: "Shop", ctaUrl: "/shop", visible: true },
      "junk", null,
    ]);
    expect(out.map((b) => b.id)).toEqual(["1", "4"]);
    expect(out[0].heading).toContain("<script>"); // rendered as React text, not HTML
    expect(out[0].ctaUrl).toBe("");
    expect(out[0].imageUrl).toBe("");
    expect(out[1].ctaUrl).toBe("/shop");
  });
  test("only published pages are picked, alias order respected", () => {
    const pages = [
      { id: "a", title: "About draft", slug: "about", status: "draft", sections: [] },
      { id: "b", title: "About us", slug: "about-us", status: "published", content: "Hello" },
      { id: "c", title: "Home", slug: "homepage", status: "published", content: "Welcome" },
    ];
    expect(pickPublishedPage(pages, INFO_PAGE_SLUGS.about)?.id).toBe("b");
    expect(pickPublishedPage(pages, HOME_PAGE_SLUGS)?.id).toBe("c");
    expect(pickPublishedPage(pages, "missing")).toBeNull();
    expect(pickPublishedPage(null, "about")).toBeNull();
  });
  test("legacy content becomes a text section; empty page renders nothing", () => {
    const page = normalizeCmsPage({ title: "X", slug: "x", status: "published", content: "Para one" });
    expect(pageSections(page)).toHaveLength(1);
    expect(pageSections(page)[0].body).toBe("Para one");
    expect(pageSections(normalizeCmsPage({ title: "Y", slug: "y", status: "published" }))).toEqual([]);
    expect(normalizeCmsPage({})).toBeNull();
  });
  test("product grid matches id/sku/category, active only, capped, empty refs empty", () => {
    const products = [
      { id: "p1", sku: "SKU-1", categoryName: "Shoes", status: "active" },
      { id: "p2", sku: "SKU-2", categoryName: "Shoes", status: "active" },
      { id: "p3", sku: "SKU-3", categoryName: "Hats", status: "draft" },
      { id: "p4", categoryName: "Hats" },
    ];
    expect(matchGridProducts(products, "SKU-2, p1", 4).map((p) => p.id)).toEqual(["p2", "p1"]);
    expect(matchGridProducts(products, "Shoes", 4).map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(matchGridProducts(products, "Hats", 4).map((p) => p.id)).toEqual(["p4"]);
    expect(matchGridProducts(products, "", 4)).toEqual([]);
    expect(matchGridProducts(products, "Shoes", 1)).toHaveLength(2); // cap = columns*2
  });
});

describe("menus + modules", () => {
  test("missing menus doc falls back to real-route defaults", () => {
    const menus = resolveMenus(null);
    expect(menus.header).toEqual(DEFAULT_MENUS.header);
    expect(menus.footer.length).toBeGreaterThan(0);
    expect(menus.header.every((l) => safeUrl(l.url))).toBe(true);
  });
  test("saved menus: hidden/unsafe/dup links dropped; all-hidden stays empty", () => {
    const menus = resolveMenus({
      header: [
        { id: "1", label: "Sale", url: "/shop?sale=1", visible: true },
        { id: "2", label: "Hidden", url: "/x", visible: false },
        { id: "3", label: "Evil", url: "javascript:alert(1)", visible: true },
        { id: "4", label: "Sale", url: "/shop?sale=1", visible: true },
      ],
      footer: [{ id: "5", label: "Off", url: "/y", visible: false }],
    });
    expect(menus.header.map((l) => l.label)).toEqual(["Sale"]);
    expect(menus.footer).toEqual([]);
  });
  test("module defaults + gates for every MODULE_DEF", () => {
    for (const def of MODULE_DEFS) {
      expect(moduleEnabled(null, def.key)).toBe(def.defaultOn);
      expect(moduleEnabled({ modules: { [def.key]: !def.defaultOn } }, def.key)).toBe(!def.defaultOn);
    }
    expect(checkoutGates({ modules: { cod: false, coupons: false, guestCheckout: false } }))
      .toMatchObject({ cod: false, coupons: false, guestCheckout: false, delivery: true });
    const links = resolveMenus(null).header;
    expect(filterMenuForModules(links, { modules: { wishlist: false } })
      .some((l) => l.url === "/wishlist")).toBe(false);
    expect(filterMenuForModules(links, null).some((l) => l.url === "/wishlist")).toBe(true);
  });
});

describe("guest reviews", () => {
  test("valid guest review normalizes; verified-purchase pair enforced", () => {
    const ok = validateGuestReview({ productId: "p1", name: " Ram ", rating: 5, comment: "Great fit" });
    expect(ok).toMatchObject({ ok: true, value: { name: "Ram", rating: 5 } });
    expect(validateGuestReview({ productId: "p1", name: "", rating: 5, comment: "Great" }).ok).toBe(false);
    expect(validateGuestReview({ productId: "p1", name: "Ram", rating: 9, comment: "Great" }).ok).toBe(false);
    expect(validateGuestReview({ productId: "p1", name: "Ram", rating: 5, comment: "x" }).ok).toBe(false);
    expect(validateGuestReview({ productId: "p1", name: "Ram", rating: 5, comment: "Great", orderId: "o1" }).ok).toBe(false);
    expect(validateGuestReview({
      productId: "p1", name: "Ram", rating: 4, comment: "Great", orderId: "o1", phone: "9812345678",
    }).ok).toBe(true);
  });
  test("display name / verified tolerate legacy and API fields", () => {
    expect(reviewDisplayName({ name: "Sita" })).toBe("Sita");
    expect(reviewDisplayName({ customerName: "Hari" })).toBe("Hari");
    expect(reviewDisplayName({})).toBe("Customer");
    expect(reviewIsVerified({ verifiedPurchase: true })).toBe(true);
    expect(reviewIsVerified({ verified: true })).toBe(true);
    expect(reviewIsVerified({})).toBe(false);
  });
});

describe("wiring", () => {
  test("homepage, header, footer, info + cms pages consume CMS", () => {
    expect(read("app/components/HomeContent.jsx")).toContain("useHomepageCms");
    expect(read("app/components/HomeContent.jsx")).toContain("<CmsSections");
    expect(read("app/components/Header.jsx")).toContain("useMenus");
    expect(read("app/components/StorefrontFooter.jsx")).toContain("menus.footer");
    expect(read("app/components/StorefrontInfoPage.jsx")).toContain("INFO_PAGE_SLUGS");
    for (const slug of ["about", "help", "returns", "shipping", "contact"])
      expect(read(`app/${slug}/page.jsx`)).toContain(`cmsSlug="${slug}"`);
    const cmsPage = read("app/pages/[slug]/page.jsx");
    expect(cmsPage).toContain("useCmsPage");
    expect(cmsPage).toContain("Page Not Found");
    // No CMS HTML injection anywhere in the renderer.
    expect(read("app/components/CmsSections.jsx")).not.toContain("dangerouslySetInnerHTML");
  });
  test("module gates are wired across storefront surfaces", () => {
    expect(read("app/components/Header.jsx")).toContain("modules.wishlist");
    expect(read("app/components/Header.jsx")).toContain("modules.whatsapp");
    expect(read("app/shop/components/ProductCard.jsx")).toContain("modules.wishlist");
    expect(read("app/shop/components/ProductCard.jsx")).toContain("modules.reviews");
    expect(read("app/product/[id]/page.jsx")).toContain("modules.reviews");
    expect(read("app/wishlist/page.jsx")).toContain("modules.wishlist");
    expect(read("app/cart/page.jsx")).toContain("modules.coupons");
    const checkout = read("app/checkout/page.jsx");
    for (const gate of ["gates.cod", "gates.coupons", "gates.guestCheckout", "gates.delivery", "gates.whatsapp"])
      expect(checkout).toContain(gate);
  });
  test("guest review flow: form has no sign-in wall, API moderates + gates", () => {
    const product = read("app/product/[id]/page.jsx");
    expect(product).not.toContain("Sign In to Review");
    expect(product).toContain("Verified purchase");
    const api = read("app/api/reviews/route.ts");
    expect(api).toContain('status: "pending"');
    expect(api).toContain("rateLimit");
    expect(api).toContain('moduleEnabled');
    expect(api).toContain("verifiedPurchase");
    expect(read("lib/firestore/reviews/write.js")).toContain('fetch("/api/reviews"');
    expect(read("lib/firestore/reviews/read.js")).toContain('where("status", "==", filters.status)');
  });
  test("firestore rules: published pages, menus/modules public, approved reviews", () => {
    const rules = read("firestore.rules");
    expect(rules).toContain("match /settings/menus");
    expect(rules).toContain("match /settings/modules");
    expect(rules).toContain('resource.data.status == "published"');
    expect(rules).toContain('resource.data.status == "approved"');
  });
});
