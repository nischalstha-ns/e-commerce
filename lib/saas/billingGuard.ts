// Server-only: resolve the caller's OWN tenant for billing routes.
// The tenant id on users/{uid} is only a pointer — ownership is always
// re-checked against tenants/{id}.ownerId, so a stale/forged pointer
// can never reach another tenant's Stripe customer/subscription.
export async function resolveOwnedTenant(db: any, uid: string) {
  const userSnap = await db.collection("users").doc(uid).get();
  const tenantId = userSnap.data()?.tenantId;
  if (!tenantId || typeof tenantId !== "string") return null;
  const tenantSnap = await db.collection("tenants").doc(tenantId).get();
  if (!tenantSnap.exists) return null;
  const tenant = tenantSnap.data();
  if (tenant?.ownerId !== uid) return null;
  return { tenantId, tenant, tenantRef: tenantSnap.ref };
}
