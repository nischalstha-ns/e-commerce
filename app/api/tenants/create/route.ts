import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { clientIp, rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";

// SaaS tenant creation. SECURITY: a tenant is NOT main-shop staff.
// This route must never set users/{uid}.role — "shop" normalises to
// shop_admin for the whole store (lib/auth/permissions.ts), so granting
// it here was privilege escalation for any signed-in customer. Staff
// roles are assigned by super_admin only. Likewise the paid plan is
// only a *request* until Stripe confirms payment (webhook); the tenant
// starts on free limits so an unpaid "enterprise" plan grants nothing.
const VALID_PLANS = ["free", "basic", "pro", "enterprise"];
const RESERVED = new Set([
  "admin", "api", "www", "app", "login", "sign-up", "checkout", "cart",
  "billing", "dashboard", "support", "help", "nischal", "nischalfancystore",
  "shop", "store", "super-admin", "onboarding", "profile", "orders",
]);

export async function POST(request: NextRequest) {
  try {
    const uid = await verifyRequestToken(request);
    if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!(await rateLimitAsync(`tenant-create:${uid}:${clientIp(request.headers)}`, 5, 60 * 60 * 1000)))
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });

    const body: any = await readCappedJson(request, 4096);
    if (!body || typeof body !== "object")
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const businessName = String(body.businessName || "").trim().slice(0, 120);
    const cleanSubdomain = String(body.subdomain || "").toLowerCase().trim();
    const requestedPlan = VALID_PLANS.includes(body.plan) ? body.plan : null;
    if (businessName.length < 2)
      return NextResponse.json({ error: "Business name is required" }, { status: 400 });
    if (!/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/.test(cleanSubdomain) || RESERVED.has(cleanSubdomain))
      return NextResponse.json(
        { error: "Subdomain must be 3-32 chars: lowercase letters, numbers, hyphens (not reserved)" },
        { status: 400 });
    if (body.plan && !requestedPlan)
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 });

    const db = await getAdminDb();
    const now = new Date().toISOString();
    // Deterministic id = subdomain makes the uniqueness check atomic
    // (tx.create fails if taken) instead of a racy query-then-add.
    const tenantRef = db.collection("tenants").doc(cleanSubdomain);
    const userRef = db.collection("users").doc(uid);

    let outcome: { status: number; body: any } | null = null;
    await db.runTransaction(async (tx: any) => {
      const [userSnap, tenantSnap] = await Promise.all([tx.get(userRef), tx.get(tenantRef)]);
      const existingTenantId = userSnap.data()?.tenantId;
      if (existingTenantId) {
        // Idempotent retry (e.g. billing checkout failed): hand back the
        // caller's own tenant so they can resume, never create a second.
        const own = existingTenantId === cleanSubdomain ? tenantSnap
          : await tx.get(db.collection("tenants").doc(String(existingTenantId)));
        if (own.exists && own.data()?.ownerId === uid) {
          outcome = { status: 200, body: { tenant: {
            id: own.id, name: own.data()?.name, subdomain: own.data()?.subdomain,
          }, duplicate: true } };
          return;
        }
        outcome = { status: 409, body: { error: "This account already has a store" } };
        return;
      }
      if (tenantSnap.exists) {
        outcome = { status: 409, body: { error: "Subdomain is already taken" } };
        return;
      }
      tx.create(tenantRef, {
        name: businessName,
        subdomain: cleanSubdomain,
        ownerId: uid,
        plan: "free",
        requestedPlan: requestedPlan || "free",
        status: requestedPlan && requestedPlan !== "free" ? "pending_payment" : "active",
        subscriptionStatus: "none",
        usage: { products: 0, orders: 0, storage: 0 },
        limits: { products: 20, orders: 100, storage: 100 },
        createdAt: now, updatedAt: now,
      });
      // Link only. Role is deliberately untouched (see header note).
      tx.set(userRef, { tenantId: cleanSubdomain, updatedAt: now }, { merge: true });
      outcome = { status: 201, body: { tenant: {
        id: cleanSubdomain, name: businessName, subdomain: cleanSubdomain,
      } } };
    });
    const result = outcome as unknown as { status: number; body: any };
    return NextResponse.json(result.body, { status: result.status });
  } catch (error: any) {
    console.error("Tenant create error:", error?.message || error);
    return NextResponse.json({ error: "Failed to create store" }, { status: 500 });
  }
}
