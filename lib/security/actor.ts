// Pure actor helpers (no Next/firebase imports — unit-testable anywhere).
// The verifying guard lives in serverGuard.ts and re-exports these.
import { CanonicalRole, normalizeRole } from '../auth/permissions';

export interface ServerActor {
  uid: string;
  role: CanonicalRole;
  email: string | null;
  /** Token expiry, epoch seconds (from the ID token `exp` claim). */
  expiresAt: number | null;
  authTime: number | null;
}

/** Authorization header first, then the httpOnly session cookie. */
export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (header?.startsWith('Bearer ')) {
    const token = header.substring(7).trim();
    if (token) return token;
  }
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)firebase-auth-token=([^;]+)/);
  if (match) {
    try { return decodeURIComponent(match[1]); } catch { return match[1]; }
  }
  return null;
}

/** Build an actor from decoded claims + optional user-doc role (doc wins). */
export function actorFromClaims(
  decoded: any, docRole?: unknown,
): ServerActor | null {
  if (!decoded?.uid) return null;
  const role = docRole != null && String(docRole).trim() !== ''
    ? normalizeRole(docRole)
    : normalizeRole(decoded.role);
  return {
    uid: String(decoded.uid),
    role,
    email: decoded.email ? String(decoded.email) : null,
    expiresAt: Number.isFinite(decoded.exp) ? Number(decoded.exp) : null,
    authTime: Number.isFinite(decoded.auth_time) ? Number(decoded.auth_time) : null,
  };
}
