import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";

/**
 * Admin gate for backup routes — same pattern as app/api/database/test:
 * verify the Firebase ID token, then require role admin/super_admin on the
 * users/{uid} document. Returns { uid, db } or a ready-to-return error
 * response (401 signed out, 403 not admin).
 */
export async function requireAdmin(request: NextRequest) {
  const uid = await verifyRequestToken(request).catch(() => null);
  if (!uid) {
    return {
      error: NextResponse.json({ error: "Please sign in" }, { status: 401 }),
    } as const;
  }
  try {
    const db = await getAdminDb();
    const snap = await db.collection("users").doc(uid).get();
    const role = String(snap.data()?.role || "customer");
    if (!["admin", "super_admin"].includes(role)) {
      return {
        error: NextResponse.json({ error: "Admin access required" }, { status: 403 }),
      } as const;
    }
    return { uid, db } as const;
  } catch {
    return {
      error: NextResponse.json(
        { error: "Database not configured" },
        { status: 503 }
      ),
    } as const;
  }
}
