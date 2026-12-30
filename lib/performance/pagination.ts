/**
 * Cursor-pagination + cache-header helpers (pure, unit-tested).
 *
 * Existing performance pieces this complements (not replaced):
 *  - lib/performance/virtualScroll.tsx — windowed list rendering.
 *  - next.config.js — security headers + `Cache-Control: no-store` on /api/*.
 *  - lib/firestore/products/read.js — SWR subscription with deduping.
 * Use these helpers for new list endpoints instead of offset paging:
 * cursors stay stable while rows are inserted, and the limit is always
 * clamped so a client cannot request an unbounded page.
 */

export const PAGINATION = { defaultLimit: 20, maxLimit: 100 } as const;

export interface Cursor {
  v: 1;
  /** Id of the last item of the previous page. */
  lastId: string;
  /** Optional sort value of that item (e.g. timestamp millis). */
  sortValue?: string | number;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      parsed.v !== 1 ||
      typeof parsed.lastId !== "string" ||
      !parsed.lastId
    ) {
      return null;
    }
    const sortValue =
      typeof parsed.sortValue === "string" || typeof parsed.sortValue === "number"
        ? parsed.sortValue
        : undefined;
    return { v: 1, lastId: parsed.lastId, ...(sortValue !== undefined ? { sortValue } : {}) };
  } catch {
    return null;
  }
}

export interface PaginationParams {
  limit: number;
  cursor: Cursor | null;
  /** Set when a cursor was supplied but could not be decoded. */
  cursorError: string | null;
}

/** Parse `?limit=&cursor=` from URLSearchParams or a plain record.
 *  Limit is clamped to [1, maxLimit]; a malformed cursor is reported,
 *  never silently treated as "start from the beginning". */
export function parsePaginationParams(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
  opts: { defaultLimit?: number; maxLimit?: number } = {}
): PaginationParams {
  const get = (name: string): string | null => {
    if (input instanceof URLSearchParams) return input.get(name);
    const v = input[name];
    return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
  };
  const maxLimit = opts.maxLimit ?? PAGINATION.maxLimit;
  const defaultLimit = opts.defaultLimit ?? PAGINATION.defaultLimit;
  const rawLimit = Number(get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(maxLimit, Math.max(1, Math.floor(rawLimit)))
    : defaultLimit;

  const rawCursor = get("cursor");
  const cursor = decodeCursor(rawCursor);
  return {
    limit,
    cursor,
    cursorError: rawCursor && !cursor ? "Invalid cursor" : null,
  };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

/** Page an already-sorted in-memory list by cursor (fallback paths and
 *  tests). For Firestore, prefer query.startAfter(cursor.sortValue) with
 *  limit+1 and build the cursor from the last returned doc the same way. */
export function paginateArray<T>(
  sortedItems: T[],
  params: { limit: number; cursor: Cursor | null },
  getId: (item: T) => string,
  getSortValue?: (item: T) => string | number
): Page<T> {
  let start = 0;
  if (params.cursor) {
    const idx = sortedItems.findIndex((i) => getId(i) === params.cursor!.lastId);
    // Unknown cursor id: return an empty page rather than restarting,
    // which would duplicate items the client already saw.
    start = idx === -1 ? sortedItems.length : idx + 1;
  }
  const slice = sortedItems.slice(start, start + params.limit + 1);
  const hasMore = slice.length > params.limit;
  const items = hasMore ? slice.slice(0, params.limit) : slice;
  const last = items[items.length - 1];
  return {
    items,
    hasMore,
    nextCursor:
      hasMore && last
        ? encodeCursor({
            v: 1,
            lastId: getId(last),
            ...(getSortValue ? { sortValue: getSortValue(last) } : {}),
          })
        : null,
  };
}

export type CacheKind = "no-store" | "private" | "public" | "static";

/** Cache-Control value per response kind. Authenticated/admin/POS/backup
 *  responses must use "no-store"; "public" is for catalogue reads only. */
export function cacheControlValue(
  kind: CacheKind,
  opts: { maxAge?: number; staleWhileRevalidate?: number } = {}
): string {
  switch (kind) {
    case "no-store":
      return "no-store, max-age=0";
    case "private":
      return `private, max-age=${opts.maxAge ?? 0}`;
    case "public": {
      const maxAge = opts.maxAge ?? 60;
      const swr = opts.staleWhileRevalidate ?? 300;
      return `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=${swr}`;
    }
    case "static":
      return `public, max-age=${opts.maxAge ?? 31536000}, immutable`;
  }
}

export function cacheHeaders(
  kind: CacheKind,
  opts: { maxAge?: number; staleWhileRevalidate?: number } = {}
): Record<string, string> {
  return { "Cache-Control": cacheControlValue(kind, opts) };
}
