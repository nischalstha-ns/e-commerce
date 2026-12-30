import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { requirePermission } from "@/lib/security/serverGuard";

/**
 * Super-admin gate for backup / AI-admin / database routes.
 * Goes through serverGuard: token verified with checkRevoked, role from
 * users/{uid} (legacy "admin" = super_admin), and MFA step-up enforced
 * for enrolled staff. Only super_admin holds users:assign_role.
 */
export async function requireAdmin(request: NextRequest) {
  const guard = await requirePermission(request, "users:assign_role");
  if (guard.response) {
    // Preserve the historical 401/403 contract; pass MFA 403/503 through.
    return { error: guard.response } as const;
  }
  try {
    const db = await getAdminDb();
    return { uid: guard.actor.uid, actor: guard.actor, db } as const;
  } catch {
    return {
      error: NextResponse.json({ error: "Database not configured" }, { status: 503 }),
    } as const;
  }
}
