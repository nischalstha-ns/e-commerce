// Blog posts (pure helpers, unit-tested).
//
// Posts live in the `blogPosts` collection, managed in Admin > Blog and
// rendered at /blog + /blog/[slug]. Content is plain text with blank-line
// paragraphs ("## " heading, "- " bullet) — same safe format as CMS
// pages, never raw HTML, so a post can never inject markup.

export type BlogStatus = "draft" | "published";

export interface BlogPost {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImage: string;
  author: string;
  tags: string[];
  status: BlogStatus;
  publishAt: string | null;
  seoTitle: string;
  seoDescription: string;
}

export function slugifyBlog(value: any): string {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

const str = (v: any, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

/** First ~160 chars of content as a plain excerpt when none is written. */
export function deriveExcerpt(content: string, max = 160): string {
  const plain = String(content || "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^-\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  return `${plain.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

/** Validate + normalise raw admin form data. Throws on missing title. */
export function normalizeBlogPost(raw: any): BlogPost {
  const r = raw && typeof raw === "object" ? raw : {};
  const title = str(r.title, 200);
  if (!title) throw new Error("Post title is required");
  const slug = slugifyBlog(r.slug || title);
  if (!slug) throw new Error("Post slug is required");
  const content = typeof r.content === "string" ? r.content.slice(0, 50000) : "";
  let publishAt: string | null = null;
  if (r.publishAt) {
    const t =
      typeof r.publishAt === "object" && r.publishAt.seconds
        ? r.publishAt.seconds * 1000
        : new Date(r.publishAt).getTime();
    if (!Number.isFinite(t)) throw new Error("Invalid publish date/time");
    publishAt = new Date(t).toISOString();
  }
  const coverImage = str(r.coverImage, 1000);
  return {
    title,
    slug,
    excerpt: str(r.excerpt, 400) || deriveExcerpt(content),
    content,
    coverImage: /^https?:\/\//i.test(coverImage) ? coverImage : "",
    author: str(r.author, 120),
    tags: (Array.isArray(r.tags)
      ? r.tags
      : typeof r.tags === "string"
        ? r.tags.split(/[,|]/)
        : []
    )
      .map((t: any) => String(t).trim())
      .filter(Boolean)
      .slice(0, 20),
    status: r.status === "published" ? "published" : "draft",
    publishAt,
    seoTitle: str(r.seoTitle, 200),
    seoDescription: str(r.seoDescription, 400),
  };
}

/** Published and not scheduled for the future. */
export function isLiveBlogPost(post: any, now = Date.now()): boolean {
  if (!post || post.status !== "published") return false;
  if (!post.publishAt) return true;
  const t =
    typeof post.publishAt === "object" && post.publishAt.seconds
      ? post.publishAt.seconds * 1000
      : new Date(post.publishAt).getTime();
  return Number.isFinite(t) && t <= now;
}
