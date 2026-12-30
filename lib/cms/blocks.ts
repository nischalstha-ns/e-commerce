/** Pure CMS page-builder logic. Persisted shape: pages/{id} { title, slug,
 * status, sections: CmsBlock[], revisions: CmsRevision[], content }.
 * `content` is kept as a plain-text rendering for legacy readers. */

export type BlockType = "hero" | "text" | "product-grid" | "banner" | "testimonial";

export interface CmsBlock {
  id: string;
  type: BlockType;
  heading: string;
  body: string;
  imageUrl: string;
  ctaLabel: string;
  ctaUrl: string;
  /** product-grid: comma/space separated product ids or SKUs, or a category name. */
  productRefs: string;
  columns: number;
  author: string;
  visible: boolean;
}

export interface CmsRevision {
  id: string;
  savedAt: string; // ISO string (Firestore-safe, no Timestamp needed in array)
  label: string;
  title: string;
  slug: string;
  status: string;
  sections: CmsBlock[];
}

export const BLOCK_TYPES: { type: BlockType; label: string; hint: string }[] = [
  { type: "hero", label: "Hero", hint: "Big heading, text, image and button" },
  { type: "text", label: "Text", hint: "Heading + paragraphs (blank line = new paragraph)" },
  { type: "product-grid", label: "Product grid", hint: "Products by id/SKU or category" },
  { type: "banner", label: "Banner", hint: "Wide image with overlay text and button" },
  { type: "testimonial", label: "Testimonial", hint: "Customer quote with author" },
];

export const MAX_REVISIONS = 20;

let counter = 0;
export function newBlockId(now = Date.now()): string {
  counter += 1;
  return `blk-${now.toString(36)}-${counter.toString(36)}`;
}

const DEFAULTS: Record<BlockType, Partial<CmsBlock>> = {
  hero: { heading: "Welcome", body: "Tell shoppers what makes this page special.", ctaLabel: "Shop now", ctaUrl: "/" },
  text: { heading: "", body: "Write something…" },
  "product-grid": { heading: "Featured products", productRefs: "", columns: 4 },
  banner: { heading: "Special offer", body: "", ctaLabel: "See offer", ctaUrl: "/" },
  testimonial: { body: "Great quality and fast delivery!", author: "Happy customer" },
};

export function createBlock(type: BlockType, id?: string): CmsBlock {
  const safe: BlockType = BLOCK_TYPES.some((b) => b.type === type) ? type : "text";
  return {
    id: id || newBlockId(),
    type: safe,
    heading: "", body: "", imageUrl: "", ctaLabel: "", ctaUrl: "",
    productRefs: "", columns: 4, author: "", visible: true,
    ...DEFAULTS[safe],
  } as CmsBlock;
}

/** Coerce unknown Firestore data into valid blocks (drops junk, fills defaults). */
export function normalizeSections(raw: unknown): CmsBlock[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CmsBlock[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const base = createBlock((r.type as BlockType) || "text", typeof r.id === "string" && r.id ? r.id : undefined);
    if (seen.has(base.id)) base.id = newBlockId();
    seen.add(base.id);
    const str = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : base[k as keyof CmsBlock] as string);
    out.push({
      ...base,
      heading: str("heading"), body: str("body"), imageUrl: str("imageUrl"),
      ctaLabel: str("ctaLabel"), ctaUrl: str("ctaUrl"),
      productRefs: str("productRefs"), author: str("author"),
      columns: Math.min(6, Math.max(1, Math.round(Number(r.columns) || base.columns))),
      visible: r.visible !== false,
    });
  }
  return out;
}

export function moveBlock(sections: CmsBlock[], from: number, to: number): CmsBlock[] {
  if (from === to || from < 0 || to < 0 || from >= sections.length || to >= sections.length) return sections;
  const next = [...sections];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function updateBlock(sections: CmsBlock[], id: string, patch: Partial<CmsBlock>): CmsBlock[] {
  return sections.map((b) => (b.id === id ? { ...b, ...patch, id: b.id, type: b.type } : b));
}

export function removeBlock(sections: CmsBlock[], id: string): CmsBlock[] {
  return sections.filter((b) => b.id !== id);
}

export function duplicateBlock(sections: CmsBlock[], id: string, newId?: string): CmsBlock[] {
  const idx = sections.findIndex((b) => b.id === id);
  if (idx < 0) return sections;
  const copy = { ...sections[idx], id: newId || newBlockId() };
  return [...sections.slice(0, idx + 1), copy, ...sections.slice(idx + 1)];
}

export function slugify(v: unknown): string {
  return String(v || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function validatePage(input: { title?: string; slug?: string; sections?: CmsBlock[] }): string[] {
  const errors: string[] = [];
  if (!String(input.title || "").trim()) errors.push("Page title is required");
  if (!slugify(input.slug || input.title)) errors.push("Page slug is required");
  for (const b of input.sections || []) {
    if (b.ctaUrl && !/^(\/|https?:\/\/|tel:|mailto:)/i.test(b.ctaUrl.trim()))
      errors.push(`Block "${b.heading || b.type}": button URL must start with /, http(s)://, tel: or mailto:`);
    if (b.imageUrl && !/^(https?:\/\/|\/)/i.test(b.imageUrl.trim()))
      errors.push(`Block "${b.heading || b.type}": image URL must be http(s) or site-relative`);
  }
  return errors;
}

/** Plain-text rendering stored in `content` so legacy page readers still work. */
export function sectionsToText(sections: CmsBlock[]): string {
  return sections
    .filter((b) => b.visible)
    .map((b) => {
      const parts: string[] = [];
      if (b.heading) parts.push(`## ${b.heading}`);
      if (b.body) parts.push(b.type === "testimonial" ? `"${b.body}"${b.author ? ` — ${b.author}` : ""}` : b.body);
      if (b.type === "product-grid" && b.productRefs) parts.push(`[products: ${b.productRefs}]`);
      if (b.ctaLabel && b.ctaUrl) parts.push(`${b.ctaLabel}: ${b.ctaUrl}`);
      return parts.join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

export function makeRevision(
  page: { title: string; slug: string; status: string; sections: CmsBlock[] },
  label = "Saved",
  savedAt = new Date().toISOString(),
  id?: string
): CmsRevision {
  return {
    id: id || `rev-${savedAt.replace(/[^0-9]/g, "").slice(0, 14)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    savedAt, label,
    title: page.title, slug: page.slug, status: page.status,
    sections: normalizeSections(JSON.parse(JSON.stringify(page.sections || []))),
  };
}

/** Prepend a revision, capped at MAX_REVISIONS (newest first). */
export function pushRevision(revisions: unknown, rev: CmsRevision): CmsRevision[] {
  const list = Array.isArray(revisions) ? (revisions as CmsRevision[]) : [];
  return [rev, ...list].slice(0, MAX_REVISIONS);
}

export function restoreRevision(revisions: unknown, revisionId: string) {
  const list = Array.isArray(revisions) ? (revisions as CmsRevision[]) : [];
  const rev = list.find((r) => r && r.id === revisionId);
  if (!rev) return null;
  return {
    title: rev.title || "", slug: rev.slug || "",
    status: rev.status === "published" ? "published" : "draft",
    sections: normalizeSections(rev.sections),
  };
}

export function parseProductRefs(refs: string): string[] {
  return String(refs || "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
}
