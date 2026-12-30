/** Pure bulk-selection + CSV export helpers for admin lists. */

export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // formula-injection guard
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function rowsToCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/** Objects -> CSV using explicit columns [{key,label}] or first row's keys. */
export function objectsToCsv(
  items: Record<string, unknown>[],
  columns?: { key: string; label: string }[]
): string {
  const cols = columns && columns.length
    ? columns
    : [...new Set(items.flatMap((i) => Object.keys(i || {})))].map((k) => ({ key: k, label: k }));
  return rowsToCsv([
    cols.map((c) => c.label),
    ...items.map((i) => cols.map((c) => {
      const v = i?.[c.key];
      return v && typeof v === "object" ? JSON.stringify(v) : v;
    })),
  ]);
}

export function exportFilename(base: string, date = new Date()): string {
  const slug = String(base || "export").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "export";
  return `${slug}-${date.toISOString().slice(0, 10)}.csv`;
}

export function toggleSelection(selected: Iterable<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

export function selectAll(ids: string[]): Set<string> {
  return new Set(ids.filter(Boolean));
}

/** "all" | "some" | "none" for a header checkbox over the visible ids. */
export function selectionState(selected: Iterable<string>, visibleIds: string[]): "all" | "some" | "none" {
  if (!visibleIds.length) return "none";
  const set = new Set(selected);
  const n = visibleIds.filter((id) => set.has(id)).length;
  return n === 0 ? "none" : n === visibleIds.length ? "all" : "some";
}

export function chunk<T>(items: T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size) || 1);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/** Escape for embedding values in a print-window HTML report. */
export function escHtml(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}
