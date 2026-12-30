import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";
import {
  createSubscriptionCheckoutSession,
  createStripeCustomer,
  STRIPE_PRICES,
} from "@/lib/saas/stripe-real";

const PLAN_TO_PRICE: Record<string, string> = {
  basic: STRIPE_PRICES.basic,
  pro: STRIPE_PRICES.pro,
  enterprise: STRIPE_PRICES.enterprise,
};

export async function POST(request: NextRequest) {
  try {
    const uid = await verifyRequestToken(request);
    if (!uid) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!(await rateLimitAsync(`billing-checkout:${uid}`, 10)))
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    const body: any = await readCappedJson(request, 4096);
    if (!body || typeof body !== "object")
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const { tenantId, plan } = body;

    if (!tenantId || typeof tenantId !== "string") {
      return NextResponse.json({ error: "Tenant ID is required" }, { status: 400 });
    }

    if (plan !== undefined && plan !== "free" &&
        !Object.prototype.hasOwnProperty.call(PLAN_TO_PRICE, plan)) {
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
    }
    const priceId = plan && plan !== "free" ? PLAN_TO_PRICE[plan] : null;

    const db = await getAdminDb();
    const tenantSnap = await db.collection("tenants").doc(tenantId).get();
    if (!tenantSnap.exists) {
      return NextResponse.json({ error: "Store not found" }, { status: 404 });
    }
    const tenant = tenantSnap.data()!;
    if (tenant.ownerId !== uid) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Free plan needs no checkout — confirm only for the verified owner.
    if (!priceId) {
      return NextResponse.json({ url: "/dashboard?plan=free" });
    }
    let customerId = tenant.stripeCustomerId;
    if (!customerId) {
      const userSnap = await db.collection("users").doc(uid).get();
      const email = userSnap.data()?.email || "";
      customerId = await createStripeCustomer(email, tenant.name || "Store owner");
      await db.collection("tenants").doc(tenantId).update({
        stripeCustomerId: customerId,
        updatedAt: new Date().toISOString(),
      });
    }

    const url = await createSubscriptionCheckoutSession(customerId, priceId, tenantId, plan);
    return NextResponse.json({ url });
  } catch (error: any) {
    console.error("Billing checkout error:", error?.message || error);
    return NextResponse.json(
      { error: "Failed to create billing checkout" },
      { status: 500 }
    );
  }
}
