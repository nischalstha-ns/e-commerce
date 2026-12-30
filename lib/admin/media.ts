/** Pure media-library search/tag helpers. Tags persist as media/{id}.tags[]. */

export function parseTags(input: unknown): string[] {
  const raw = Array.isArray(input) ? input.join(",") : String(input ?? "");
  return [...new Set(raw.split(/[,\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
}

export function collectTags(items: any[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of items || []) for (const t of parseTags(m?.tags)) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function filterMedia(items: any[], search = "", activeTag = ""): any[] {
  const term = String(search || "").trim().toLowerCase();
  const tag = String(activeTag || "").trim().toLowerCase();
  return (items || []).filter((m) => {
    if (tag && !parseTags(m?.tags).includes(tag)) return false;
    if (!term) return true;
    // "#tag" in the search box filters by tag too.
    if (term.startsWith("#")) return parseTags(m?.tags).includes(term.slice(1));
    return [m?.name, m?.sku, m?.url, ...(m?.tags || [])]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(term));
  });
}
