import { NextRequest, NextResponse } from "next/server";
import { verifyRequestToken, getAdminDb } from "@/lib/saas/firebase-admin";
import { resolveOwnedTenant } from "@/lib/saas/billingGuard";
import { rateLimitAsync } from "@/lib/security/rateLimit";

export async function POST(request: NextRequest) {
  const uid = await verifyRequestToken(request);
  if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await rateLimitAsync(`billing-cancel:${uid}`, 5)))
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  try {
    const db = await getAdminDb();
    const owned = await resolveOwnedTenant(db, uid);
    if (!owned) return NextResponse.json({ error: "No tenant found" }, { status: 404 });
    const stripeSubscriptionId = owned.tenant.stripeSubscriptionId || owned.tenant.subscriptionId;
    if (!stripeSubscriptionId)
      return NextResponse.json({ error: "No subscription found" }, { status: 404 });
    const { cancelSubscription } = await import("@/lib/saas/stripe-real");
    await cancelSubscription(String(stripeSubscriptionId));
    await owned.tenantRef.update({
      plan: "free", status: "cancelled", subscriptionStatus: "cancelled",
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("Cancel subscription error:", error?.message || error);
    return NextResponse.json({ error: "Failed to cancel subscription" }, { status: 500 });
  }
}
