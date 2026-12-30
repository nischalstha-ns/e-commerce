import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { bearerToken, timingSafeTokenEqual } from "@/lib/pos/sync";
import { cacheHeaders } from "@/lib/performance/pagination";

/** GET /api/pos/status — alias of GET /api/pos/sync for health checks.
 *  Same Bearer POS_SYNC_TOKEN auth; returns only bounded event summaries. */
export async function GET(request: NextRequest) {
  const headers = cacheHeaders("no-store");
  const expected = process.env.POS_SYNC_TOKEN;
  if (!expected || expected.length < 16) {
    return NextResponse.json(
      { success: false, configured: false, error: "POS sync is not configured" },
      { status: 503, headers }
    );
  }
  if (!timingSafeTokenEqual(bearerToken(request.headers.get("authorization")), expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }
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
      { headers }
    );
  } catch {
    return NextResponse.json(
      { error: "Database not configured" },
      { status: 503, headers }
    );
  }
}
