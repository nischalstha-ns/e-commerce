import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import {
  bearerToken,
  computeConflicts,
  decideIdempotency,
  planStockDelta,
  posEventDocId,
  posPayloadHash,
  timingSafeTokenEqual,
  validatePosSyncPayload,
  type PosSyncItem,
} from "@/lib/pos/sync";
import { cacheHeaders } from "@/lib/performance/pagination";
import { clientIp, rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";

/**
 * POS stock sync — the ONLY write path for an external POS.
 * The POS never writes to Firestore directly (firestore.rules deny-all
 * covers posSyncEvents/stockMovements for clients); it sends signed stock
 * deltas here and the server applies them transactionally via Admin SDK.
 *
 * Auth: `Authorization: Bearer <POS_SYNC_TOKEN>` (server env, >= 16 chars),
 * compared in constant time. Unset token => 503, never open.
 *
 * POST body: { idempotencyKey, source?, deviceId?, occurredAt?,
 *              items: [{ productId, variantId?, delta }] }
 *  - 201 applied (stock + stockMovements + posSyncEvents in one tx)
 *  - 200 duplicate retry (same key + same payload; nothing re-applied)
 *  - 409 conflict (insufficient/untracked/missing stock, or key reuse with
 *        a different payload) — no stock changed; fix and retry with a
 *        NEW idempotency key.
 * GET: sync status — most recent events (bounded), same auth.
 */

const NO_STORE = cacheHeaders("no-store");

function authorised(request: NextRequest): NextResponse | null {
  const expected = process.env.POS_SYNC_TOKEN;
  if (!expected || expected.length < 16) {
    return NextResponse.json(
      { error: "POS sync is not configured" },
      { status: 503, headers: NO_STORE }
    );
  }
  if (!timingSafeTokenEqual(bearerToken(request.headers.get("authorization")), expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }
  return null;
}

interface Variant {
  id?: string;
  stock?: unknown;
  [k: string]: unknown;
}

function findVariant(product: Record<string, unknown>, variantId?: string): Variant | null {
  if (!variantId || !Array.isArray(product.variants)) return null;
  return (
    (product.variants as Variant[]).find((v) => String(v?.id ?? "") === variantId) ?? null
  );
}

export async function POST(request: NextRequest) {
  const authError = authorised(request);
  if (authError) return authError;

  if (!(await rateLimitAsync(`pos-sync:${clientIp(request.headers)}`, 120)))
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: NO_STORE });
  const body = await readCappedJson(request, 65536);
  const validated = validatePosSyncPayload(body);
  if (!validated.ok) {
    return NextResponse.json(
      { error: "Invalid POS sync payload", errors: validated.errors },
      { status: 400, headers: NO_STORE }
    );
  }
  const payload = validated.value;
  const payloadHash = posPayloadHash(payload);
  const eventId = posEventDocId(payload.idempotencyKey);
  const now = new Date().toISOString();

  let db;
  try {
    db = await getAdminDb();
  } catch {
    return NextResponse.json(
      { error: "Database not configured" },
      { status: 503, headers: NO_STORE }
    );
  }

  try {
    const outcome = await db.runTransaction(async (tx) => {
      const eventRef = db.collection("posSyncEvents").doc(eventId);
      const existing = await tx.get(eventRef);
      if (existing.exists) {
        const data = existing.data() ?? {};
        const decision = decideIdempotency(data, payloadHash);
        if (decision === "duplicate") {
          return {
            status: 200,
            body: {
              success: data.status === "applied",
              duplicate: true,
              eventStatus: data.status ?? null,
              idempotencyKey: payload.idempotencyKey,
              results: data.results ?? [],
              conflicts: data.conflicts ?? [],
            },
          };
        }
        return {
          status: 409,
          body: {
            success: false,
            error: "idempotencyKey was already used with a different payload",
            idempotencyKey: payload.idempotencyKey,
          },
        };
      }

      // Read every product first (Firestore tx: all reads before writes).
      const productIds = [...new Set(payload.items.map((i) => i.productId))];
      const snaps = new Map<string, Record<string, unknown> | null>();
      for (const id of productIds) {
        const snap = await tx.get(db.collection("products").doc(id));
        snaps.set(id, snap.exists ? (snap.data() as Record<string, unknown>) : null);
      }

      const stockOf = (item: PosSyncItem): number | null | undefined => {
        const product = snaps.get(item.productId);
        if (!product) return undefined;
        if (item.variantId) {
          const variant = findVariant(product, item.variantId);
          return typeof variant?.stock === "number" ? variant.stock : null;
        }
        return typeof product.stock === "number" ? product.stock : null;
      };
      const existsOf = (item: PosSyncItem): "product" | "variant" | "ok" => {
        const product = snaps.get(item.productId);
        if (!product) return "product";
        if (item.variantId && !findVariant(product, item.variantId)) return "variant";
        return "ok";
      };

      const conflicts = computeConflicts(payload.items, stockOf, existsOf);
      if (conflicts.length > 0) {
        // Record the conflict so a blind retry is answered idempotently;
        // no stock is touched. A corrected sync must use a new key.
        tx.set(eventRef, {
          idempotencyKey: payload.idempotencyKey,
          payloadHash,
          source: payload.source,
          deviceId: payload.deviceId ?? null,
          occurredAt: payload.occurredAt ?? null,
          status: "conflict",
          items: payload.items,
          conflicts,
          results: [],
          createdAt: now,
        });
        return {
          status: 409,
          body: {
            success: false,
            duplicate: false,
            eventStatus: "conflict",
            idempotencyKey: payload.idempotencyKey,
            conflicts,
          },
        };
      }

      // Apply: group lines per product so each doc is written once.
      const results: Array<Record<string, unknown>> = [];
      const byProduct = new Map<string, PosSyncItem[]>();
      for (const item of payload.items) {
        byProduct.set(item.productId, [...(byProduct.get(item.productId) ?? []), item]);
      }
      for (const [productId, lines] of byProduct) {
        const product = snaps.get(productId)!;
        const update: Record<string, unknown> = { timestampUpdate: now };
        let productStock = typeof product.stock === "number" ? product.stock : null;
        let variants: Variant[] | null = Array.isArray(product.variants)
          ? (product.variants as Variant[]).map((v) => ({ ...v }))
          : null;

        for (const line of lines) {
          if (line.variantId && variants) {
            const variant = variants.find((v) => String(v?.id ?? "") === line.variantId)!;
            const plan = planStockDelta(variant.stock, line.delta);
            variant.stock = plan.after;
            if (productStock !== null) productStock += line.delta;
            results.push({ ...line, before: plan.before, after: plan.after });
          } else {
            const plan = planStockDelta(productStock, line.delta);
            productStock = plan.after;
            results.push({ ...line, before: plan.before, after: plan.after });
          }
          const movementRef = db.collection("stockMovements").doc();
          tx.set(movementRef, {
            productId,
            variantId: line.variantId ?? null,
            delta: line.delta,
            source: payload.source,
            deviceId: payload.deviceId ?? null,
            idempotencyKey: payload.idempotencyKey,
            occurredAt: payload.occurredAt ?? null,
            createdAt: now,
          });
        }
        if (productStock !== null) update.stock = productStock;
        if (variants) update.variants = variants;
        tx.update(db.collection("products").doc(productId), update);
      }

      tx.set(eventRef, {
        idempotencyKey: payload.idempotencyKey,
        payloadHash,
        source: payload.source,
        deviceId: payload.deviceId ?? null,
        occurredAt: payload.occurredAt ?? null,
        status: "applied",
        items: payload.items,
        conflicts: [],
        results,
        createdAt: now,
      });
      return {
        status: 201,
        body: {
          success: true,
          duplicate: false,
          eventStatus: "applied",
          idempotencyKey: payload.idempotencyKey,
          results,
        },
      };
    });

    return NextResponse.json(outcome.body, { status: outcome.status, headers: NO_STORE });
  } catch {
    return NextResponse.json(
      { error: "POS sync failed; safe to retry with the same idempotencyKey" },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function GET(request: NextRequest) {
  const authError = authorised(request);
  if (authError) return authError;
  try {
    const db = await getAdminDb();
    const snap = await db
      .collection("posSyncEvents")
      .orderBy("createdAt", "desc")
      .limit(20)
      .get();
    const events = snap.docs.map((d) => {
      const data = d.data();
      return {
        idempotencyKey: data.idempotencyKey ?? null,
        status: data.status ?? null,
        source: data.source ?? null,
        deviceId: data.deviceId ?? null,
        itemCount: Array.isArray(data.items) ? data.items.length : 0,
        createdAt: data.createdAt ?? null,
      };
    });
    return NextResponse.json(
      { success: true, configured: true, recentEvents: events },
      { headers: NO_STORE }
    );
  } catch {
    return NextResponse.json(
      { error: "Database not configured" },
      { status: 503, headers: NO_STORE }
    );
  }
}
