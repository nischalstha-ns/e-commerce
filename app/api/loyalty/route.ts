import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { requireAuth } from "@/lib/security/serverGuard";
import {
  EARN_RUPEES_PER_POINT, MAX_REDEEM_FRACTION, MIN_REDEEM_POINTS,
} from "@/lib/shop/loyalty";

// Signed-in customer's own loyalty balance + recent ledger entries.
export async function GET(request: NextRequest) {
  const guard = await requireAuth(request);
  if (guard.response) return guard.response;
  try {
    const db = await getAdminDb();
    const [userSnap, ledgerSnap] = await Promise.all([
      db.collection("users").doc(guard.actor.uid).get(),
      db.collection("loyaltyLedger").where("userId", "==", guard.actor.uid)
        .limit(50).get().catch(() => null),
    ]);
    const entries = (ledgerSnap?.docs || [])
      .map((d: any) => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 20);
    return NextResponse.json({
      balance: Math.max(0, Math.floor(Number(userSnap.data()?.loyaltyPoints) || 0)),
      earnRupeesPerPoint: EARN_RUPEES_PER_POINT,
      minRedeemPoints: MIN_REDEEM_POINTS,
      maxRedeemFraction: MAX_REDEEM_FRACTION,
      entries,
    });
  } catch (e: any) {
    console.error("Loyalty read error:", e?.message || e);
    return NextResponse.json({ error: "Could not load loyalty points" }, { status: 500 });
  }
}
