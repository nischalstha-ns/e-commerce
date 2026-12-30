// Server-side auth guard (Phase 2). Server only — never import from client
// components (it pulls firebase-admin dynamically at call time).
//
// Verifies the Firebase ID token with checkRevoked=true (so a revoked /
// logged-out session is rejected immediately, not at token expiry), then
// resolves the role from the users/{uid} doc (current system of record),
// falling back to the custom claim `role` when the doc has none. Both are
// normalised through the RBAC matrix in lib/auth/permissions.ts.
import { NextResponse } from 'next/server';
import { hasPermission } from '../auth/permissions';
import { actorFromClaims, bearerToken, ServerActor } from './actor';

export { actorFromClaims, bearerToken };
export type { ServerActor };

async function adminAuth(): Promise<any> {
  const { getAdminDb } = await import('../saas/firebase-admin');
  await getAdminDb(); // ensures the named "admin" app is initialised
  const { getApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  return getAuth(getApp('admin'));
}

/**
 * Verify an ID token. checkRevoked defaults true: revoked refresh tokens
 * (logout / password change / admin revoke) fail verification.
 * Returns decoded claims or null. Never throws.
 */
export async function verifyIdTokenChecked(
  token: string, checkRevoked = true,
): Promise<any | null> {
  if (!token) return null;
  try {
    const auth = await adminAuth();
    return await auth.verifyIdToken(token, checkRevoked);
  } catch {
    return null;
  }
}

/** Revoke all refresh tokens for a uid (logout everywhere). Never throws. */
export async function revokeUserSessions(uid: string): Promise<boolean> {
  if (!uid) return false;
  try {
    const auth = await adminAuth();
    await auth.revokeRefreshTokens(uid);
    return true;
  } catch (e: any) {
    console.error('revokeRefreshTokens failed:', e?.message || e);
    return false;
  }
}

/** Resolve the signed-in actor for a request, or null (guest/invalid/revoked). */
export async function getServerActor(request: Request): Promise<ServerActor | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const decoded = await verifyIdTokenChecked(token, true);
  if (!decoded) return null;
  let docRole: unknown;
  try {
    const { getAdminDb } = await import('../saas/firebase-admin');
    const db = await getAdminDb();
    const snap = await db.collection('users').doc(decoded.uid).get();
    docRole = snap.exists ? snap.data()?.role : undefined;
  } catch {
    docRole = undefined; // fall back to the claim role
  }
  return actorFromClaims(decoded, docRole);
}

export type GuardResult =
  | { actor: ServerActor; response?: undefined }
  | { actor?: undefined; response: NextResponse };

/**
 * Guard helper for API routes:
 *   const guard = await requirePermission(request, 'orders:update');
 *   if (guard.response) return guard.response;
 *   const { actor } = guard;
 */
export async function requirePermission(
  request: Request, permission: string,
): Promise<GuardResult> {
  const actor = await getServerActor(request);
  if (!actor)
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!hasPermission(actor.role, permission))
    return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { actor };
}

/** Guard for any signed-in user (no specific permission). */
export async function requireAuth(request: Request): Promise<GuardResult> {
  const actor = await getServerActor(request);
  if (!actor)
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  return { actor };
}
