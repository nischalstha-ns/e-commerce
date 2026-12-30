import {
  bearerToken,
  computeConflicts,
  decideIdempotency,
  planStockDelta,
  posEventDocId,
  posPayloadHash,
  timingSafeTokenEqual,
  validatePosSyncPayload,
} from "@/lib/pos/sync";
import {
  buildBackup,
  canonicalStringify,
  clampBackupLimit,
  toJsonSafe,
  verifyBackup,
} from "@/lib/backup/export";
import {
  cacheControlValue,
  cacheHeaders,
  decodeCursor,
  encodeCursor,
  paginateArray,
  parsePaginationParams,
} from "@/lib/performance/pagination";

describe("POS sync payload validation", () => {
  const valid = {
    idempotencyKey: "pos-2026-0001",
    source: "nfs-pos",
    items: [{ productId: "p1", delta: -2 }],
  };

  test("accepts a valid payload and defaults source", () => {
    const r = validatePosSyncPayload({ idempotencyKey: "key-12345", items: valid.items });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.source).toBe("pos");
  });

  test("rejects bad key, empty items, zero/fractional/huge deltas, slash ids", () => {
    for (const bad of [
      { ...valid, idempotencyKey: "short" },
      { ...valid, idempotencyKey: "has space in it" },
      { ...valid, items: [] },
      { ...valid, items: [{ productId: "p1", delta: 0 }] },
      { ...valid, items: [{ productId: "p1", delta: 1.5 }] },
      { ...valid, items: [{ productId: "p1", delta: -10001 }] },
      { ...valid, items: [{ productId: "a/b", delta: -1 }] },
      { ...valid, occurredAt: "not-a-date" },
      null,
      "nope",
    ]) {
      expect(validatePosSyncPayload(bad).ok).toBe(false);
    }
  });

  test("merges duplicate product+variant lines before stock checks", () => {
    const r = validatePosSyncPayload({
      ...valid,
      items: [
        { productId: "p1", delta: -2 },
        { productId: "p1", delta: -3 },
        { productId: "p1", variantId: "m-red", delta: -1 },
      ],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.items).toHaveLength(2);
      expect(r.value.items.find((i) => !i.variantId)?.delta).toBe(-5);
    }
  });

  test("lines cancelling to zero are rejected", () => {
    const r = validatePosSyncPayload({
      ...valid,
      items: [
        { productId: "p1", delta: -2 },
        { productId: "p1", delta: 2 },
      ],
    });
    expect(r.ok).toBe(false);
  });
});

describe("POS idempotency + token", () => {
  const payload = {
    idempotencyKey: "pos-2026-0001",
    source: "nfs-pos",
    items: [{ productId: "p1", delta: -2 }],
  };

  test("hash is order-insensitive, content-sensitive", () => {
    const a = posPayloadHash(payload);
    const b = posPayloadHash({
      ...payload,
      items: [
        { productId: "p2", delta: 1 },
        { productId: "p1", delta: -2 },
      ],
    });
    const c = posPayloadHash({
      ...payload,
      items: [
        { productId: "p1", delta: -2 },
        { productId: "p2", delta: 1 },
      ],
    });
    expect(b).toBe(c);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  test("dedupe decision: apply / duplicate / key reuse", () => {
    const hash = posPayloadHash(payload);
    expect(decideIdempotency(null, hash)).toBe("apply");
    expect(decideIdempotency({ payloadHash: hash }, hash)).toBe("duplicate");
    expect(decideIdempotency({ payloadHash: "other" }, hash)).toBe("key_reuse_conflict");
    expect(posEventDocId("a:b/c")).toMatch(/^[0-9a-f]{64}$/);
  });

  test("timing-safe token check fails closed", () => {
    const secret = "a-long-enough-pos-secret";
    expect(timingSafeTokenEqual(secret, secret)).toBe(true);
    expect(timingSafeTokenEqual("wrong-token-value-xx", secret)).toBe(false);
    expect(timingSafeTokenEqual(secret, undefined)).toBe(false);
    expect(timingSafeTokenEqual(secret, "short")).toBe(false);
    expect(timingSafeTokenEqual(null, secret)).toBe(false);
    expect(bearerToken("Bearer abc")).toBe("abc");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("POS stock conflicts", () => {
  test("planStockDelta: sale, restock, oversell, untracked", () => {
    expect(planStockDelta(10, -3)).toEqual({ ok: true, before: 10, after: 7 });
    expect(planStockDelta(0, 5)).toEqual({ ok: true, before: 0, after: 5 });
    expect(planStockDelta(2, -3).reason).toBe("insufficient_stock");
    expect(planStockDelta(null, -1).reason).toBe("untracked_stock");
    expect(planStockDelta(undefined, 1).reason).toBe("untracked_stock");
  });

  test("computeConflicts reports every problem line", () => {
    const stock: Record<string, number | null> = { p1: 1, p2: null, p3: 9 };
    const conflicts = computeConflicts(
      [
        { productId: "p1", delta: -2 },
        { productId: "p2", delta: -1 },
        { productId: "p3", delta: -1 },
        { productId: "gone", delta: -1 },
        { productId: "p3", variantId: "xl", delta: -1 },
      ],
      (i) => stock[i.productId],
      (i) => (i.productId === "gone" ? "product" : i.variantId ? "variant" : "ok")
    );
    expect(conflicts.map((c) => c.reason)).toEqual([
      "insufficient_stock",
      "untracked_stock",
      "product_not_found",
      "variant_not_found",
    ]);
    expect(conflicts[0].available).toBe(1);
  });
});

describe("backup manifest + verify (dry-run restore validation)", () => {
  const backup = buildBackup(
    {
      settings: [{ id: "shop", deliveryFee: 100 }],
      products: [{ id: "p1", name: "Shirt", stock: 3 }],
      orders: [{ id: "o1", total: 800 }],
    },
    { createdAt: "2026-12-30T00:00:00.000Z" }
  );

  test("builds counts + sha256 checksum and verifies clean", () => {
    expect(backup.counts).toEqual({
      settings: 1, products: 1, productPrivate: 0, orders: 1, blogPosts: 0,
    });
    expect(backup.checksum).toMatch(/^[0-9a-f]{64}$/);
    const v = verifyBackup(JSON.parse(JSON.stringify(backup)));
    expect(v.ok).toBe(true);
    expect(v.totalDocs).toBe(3);
  });

  test("tampered data or counts fail the checksum", () => {
    const tampered = JSON.parse(JSON.stringify(backup));
    tampered.collections.products[0].stock = 999;
    expect(verifyBackup(tampered).ok).toBe(false);
    const recount = JSON.parse(JSON.stringify(backup));
    recount.counts.products = 5;
    const v = verifyBackup(recount);
    expect(v.ok).toBe(false);
    expect(v.errors.join(" ")).toMatch(/counts\.products/);
  });

  test("schema errors: wrong format, unknown collection, duplicate/missing id", () => {
    expect(verifyBackup({}).ok).toBe(false);
    expect(verifyBackup(null).ok).toBe(false);
    const unknown = JSON.parse(JSON.stringify(backup));
    unknown.collections.users = [];
    expect(verifyBackup(unknown).errors.join(" ")).toMatch(/unknown collection/);
    const dup = buildBackup({ products: [{ id: "p1" }, { id: "p1" }] });
    expect(verifyBackup(dup).errors.join(" ")).toMatch(/duplicate id/);
    const noId = buildBackup({ products: [{ name: "x" } as never] });
    expect(verifyBackup(noId).ok).toBe(false);
  });

  test("canonical stringify is key-order independent; limit clamps", () => {
    expect(canonicalStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalStringify({ a: { c: 3, d: 2 }, b: 1 })
    );
    expect(clampBackupLimit("99999")).toBe(1000);
    expect(clampBackupLimit("0")).toBe(1);
    expect(clampBackupLimit("junk")).toBe(500);
    expect(clampBackupLimit(null)).toBe(500);
  });

  test("toJsonSafe converts Firestore-like timestamps", () => {
    expect(toJsonSafe({ at: { _seconds: 0 }, list: [{ toDate: () => new Date(0) }] })).toEqual({
      at: "1970-01-01T00:00:00.000Z",
      list: ["1970-01-01T00:00:00.000Z"],
    });
  });
});

describe("cursor pagination + cache headers", () => {
  const items = Array.from({ length: 25 }, (_, i) => ({ id: `id-${i}` }));

  test("cursor round-trips and rejects garbage", () => {
    const c = encodeCursor({ v: 1, lastId: "id-9", sortValue: 123 });
    expect(decodeCursor(c)).toEqual({ v: 1, lastId: "id-9", sortValue: 123 });
    expect(decodeCursor("!!!not-base64-json")).toBeNull();
    expect(decodeCursor(null)).toBeNull();
  });

  test("parsePaginationParams clamps limit and flags bad cursor", () => {
    expect(parsePaginationParams(new URLSearchParams("limit=500")).limit).toBe(100);
    expect(parsePaginationParams(new URLSearchParams("")).limit).toBe(20);
    expect(parsePaginationParams({ limit: "-3" }).limit).toBe(20);
    expect(parsePaginationParams({ cursor: "garbage!!" }).cursorError).toBe("Invalid cursor");
  });

  test("paginateArray walks pages without overlap or restart", () => {
    const p1 = paginateArray(items, { limit: 10, cursor: null }, (i) => i.id);
    expect(p1.items).toHaveLength(10);
    expect(p1.hasMore).toBe(true);
    const p2 = paginateArray(
      items,
      { limit: 10, cursor: decodeCursor(p1.nextCursor) },
      (i) => i.id
    );
    expect(p2.items[0].id).toBe("id-10");
    const p3 = paginateArray(
      items,
      { limit: 10, cursor: decodeCursor(p2.nextCursor) },
      (i) => i.id
    );
    expect(p3.items).toHaveLength(5);
    expect(p3.hasMore).toBe(false);
    expect(p3.nextCursor).toBeNull();
    const unknown = paginateArray(
      items,
      { limit: 10, cursor: { v: 1, lastId: "deleted" } },
      (i) => i.id
    );
    expect(unknown.items).toHaveLength(0);
  });

  test("cache headers: sensitive is no-store, catalogue is public+swr", () => {
    expect(cacheControlValue("no-store")).toBe("no-store, max-age=0");
    expect(cacheHeaders("no-store")["Cache-Control"]).toContain("no-store");
    expect(cacheControlValue("public")).toContain("stale-while-revalidate");
    expect(cacheControlValue("static")).toContain("immutable");
    expect(cacheControlValue("private", { maxAge: 30 })).toBe("private, max-age=30");
  });
});
