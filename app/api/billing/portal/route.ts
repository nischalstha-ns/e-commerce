import { NextRequest, NextResponse } from "next/server";
import { verifyRequestToken, getAdminDb } from "@/lib/saas/firebase-admin";
import { resolveOwnedTenant } from "@/lib/saas/billingGuard";
import { rateLimitAsync } from "@/lib/security/rateLimit";

export async function POST(request: NextRequest) {
  const uid = await verifyRequestToken(request);
  if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await rateLimitAsync(`billing-portal:${uid}`, 10)))
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  try {
    const db = await getAdminDb();
    const owned = await resolveOwnedTenant(db, uid);
    if (!owned) return NextResponse.json({ error: "No tenant found" }, { status: 404 });
    const stripeCustomerId = owned.tenant.stripeCustomerId;
    if (!stripeCustomerId)
      return NextResponse.json({ error: "No Stripe customer found" }, { status: 404 });
    const { createPortalSession } = await import("@/lib/saas/stripe-real");
    const url = await createPortalSession(String(stripeCustomerId));
    return NextResponse.json({ url });
  } catch (error: any) {
    console.error("Billing portal error:", error?.message || error);
    return NextResponse.json({ error: "Failed to create portal session" }, { status: 500 });
  }
}
