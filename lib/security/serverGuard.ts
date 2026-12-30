// Server-side auth guard (Phase 2). Server only — never import from client
// components (it pulls firebase-admin dynamically at call time).
//
// Verifies the Firebase ID token with checkRevoked=true (so a revoked /
// logged-out session is rejected immediately, not at token expiry), then
// resolves the role from the users/{uid} doc (current system of record),
// falling back to the custom claim `role` when the doc has none. Both are
// normalised through the RBAC matrix in lib/auth/permissions.ts.
import { NextResponse } from 'next/server';
import { hasPermission, isStaffRole } from '../auth/permissions';
import { actorFromClaims, bearerToken, ServerActor } from './actor';
import { stepUpTokenFromCookieHeader, verifyStepUpToken } from './mfa/crypto';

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
 * MFA step-up state for an actor (admin MFA design):
 *  - `required`: staff role AND TOTP enrolled (mfaSecrets/{uid}.enabled —
 *    Firestore truth, never the client-visible users-doc mirror).
 *  - `verified`: request carries the HMAC-signed `mfa-verified` cookie
 *    minted by POST /api/auth/mfa {action:"verify"}, bound to this uid
 *    and this login's auth_time (a fresh login invalidates it).
 * Customers are never required to step up, even if they enrolled.
 * Throws if the enrollment lookup fails — callers decide fail-open/closed.
 */
export async function mfaStepUpState(
  request: Request, actor: ServerActor,
): Promise<{ required: boolean; verified: boolean }> {
  if (!isStaffRole(actor.role)) return { required: false, verified: false };
  const { isMfaEnrolled } = await import('./mfa/store');
  const required = await isMfaEnrolled(actor.uid);
  if (!required) return { required: false, verified: false };
  const token = stepUpTokenFromCookieHeader(request.headers.get('cookie'));
  return { required, verified: verifyStepUpToken(token, actor.uid, actor.authTime) };
}

/**
 * Guard helper for API routes:
 *   const guard = await requirePermission(request, 'orders:update');
 *   if (guard.response) return guard.response;
 *   const { actor } = guard;
 *
 * MFA-enrolled staff must also have completed the TOTP step-up for this
 * login; otherwise 403 { code: "MFA_REQUIRED" } (client prompts for the
 * code, POSTs /api/auth/mfa verify, then retries). If enrollment cannot
 * be determined we fail CLOSED (503) rather than silently skipping MFA.
 * MFA management routes use requireAuth (not this guard) so an enrolled
 * admin can always reach the verify endpoint — no deadlock.
 */
/** CSRF defence: cookie-authenticated mutations must be same-origin.
 *  Bearer-token calls are not ambient credentials, so they skip this. */
function csrfOriginOk(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  if (request.headers.get('authorization')?.startsWith('Bearer ')) return true;
  const origin = request.headers.get('origin');
  if (!origin) return true; // non-browser client; SameSite=Lax still applies
  try { return new URL(origin).host === request.headers.get('host'); }
  catch { return false; }
}

export async function requirePermission(
  request: Request, permission: string,
): Promise<GuardResult> {
  if (!csrfOriginOk(request))
    return { response: NextResponse.json({ error: 'Invalid origin' }, { status: 403 }) };
  const actor = await getServerActor(request);
  if (!actor)
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!hasPermission(actor.role, permission))
    return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  if (isStaffRole(actor.role)) {
    let state: { required: boolean; verified: boolean };
    try {
      state = await mfaStepUpState(request, actor);
    } catch (e: any) {
      console.error('MFA enrollment check failed:', e?.message || e);
      return {
        response: NextResponse.json(
          { error: 'MFA check unavailable', code: 'MFA_CHECK_UNAVAILABLE' },
          { status: 503 },
        ),
      };
    }
    if (state.required && !state.verified) {
      return {
        response: NextResponse.json(
          { error: 'MFA verification required', code: 'MFA_REQUIRED' },
          { status: 403 },
        ),
      };
    }
  }
  return { actor };
}

/** Guard for any signed-in user (no specific permission). */
export async function requireAuth(request: Request): Promise<GuardResult> {
  if (!csrfOriginOk(request))
    return { response: NextResponse.json({ error: 'Invalid origin' }, { status: 403 }) };
  const actor = await getServerActor(request);
  if (!actor)
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  return { actor };
}
