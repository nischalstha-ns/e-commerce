import { NextRequest, NextResponse } from "next/server";
import {
  bearerToken, getServerActor, mfaStepUpState, revokeUserSessions,
  verifyIdTokenChecked,
} from "@/lib/security/serverGuard";
import { MFA_COOKIE, MFA_HINT_COOKIE } from "@/lib/security/mfa/crypto";

// Session cookie + expiry/revocation (Phase 2).
// POST   { }                -> verify ID token (checkRevoked) and set the
//                              httpOnly cookie, capped at the token's own exp.
// POST   { action:"logout" }-> revoke refresh tokens + clear cookies.
// DELETE                    -> same logout/revoke (back-compatible).
// GET                       -> session status incl. expiry (checkRevoked).
// Revoking refresh tokens means the ID token fails checkRevoked verification
// immediately on guarded routes, instead of living out its 1h life.

const COOKIE = "firebase-auth-token";

function setSessionCookie(res: NextResponse, token: string, expiresAtSec: number | null) {
  const nowSec = Math.floor(Date.now() / 1000);
  const maxAge = expiresAtSec
    ? Math.max(0, Math.min(3600, expiresAtSec - nowSec))
    : 3600;
  res.cookies.set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge,
    secure: process.env.NODE_ENV === "production",
  });
  return maxAge;
}

function clearSessionCookies(res: NextResponse) {
  const opts = {
    httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 0,
    secure: process.env.NODE_ENV === "production",
  };
  res.cookies.set(COOKIE, "", opts);
  res.cookies.set("__session", "", opts);
  // MFA step-up never survives logout.
  res.cookies.set(MFA_COOKIE, "", opts);
  res.cookies.set(MFA_HINT_COOKIE, "", opts);
}

/**
 * MFA step-up state for the login response. The client uses
 * mfaRequired && !mfaVerified to prompt for a TOTP code right after
 * login; guarded APIs enforce it regardless (serverGuard). The
 * mfa-enrolled hint cookie lets middleware bounce /admin to that prompt.
 * Best-effort here: an enrollment-lookup failure reports not-required
 * (the API guard itself fails closed).
 */
async function mfaState(request: NextRequest) {
  const actor = await getServerActor(request);
  if (!actor) return { mfaRequired: false, mfaVerified: false };
  try {
    const state = await mfaStepUpState(request, actor);
    return { mfaRequired: state.required, mfaVerified: state.verified };
  } catch {
    return { mfaRequired: false, mfaVerified: false };
  }
}

function setMfaHintCookie(res: NextResponse, required: boolean) {
  res.cookies.set(MFA_HINT_COOKIE, required ? "1" : "", {
    httpOnly: true, sameSite: "lax", path: "/",
    maxAge: required ? 12 * 60 * 60 : 0,
    secure: process.env.NODE_ENV === "production",
  });
}

async function logout(request: NextRequest) {
  // Identify the user even if the token is already revoked/expired-ish:
  // verify without checkRevoked to get the uid, then revoke. Best-effort —
  // cookies are always cleared and the response never leaks validity.
  const token = bearerToken(request);
  let revoked = false;
  if (token) {
    const decoded = await verifyIdTokenChecked(token, false);
    if (decoded?.uid) revoked = await revokeUserSessions(decoded.uid);
  }
  const res = NextResponse.json({ ok: true, revoked });
  clearSessionCookies(res);
  return res;
}

export async function POST(request: NextRequest) {
  // Optional JSON body: { action: "logout" | "revoke" }. Existing callers
  // POST with no body — that still just sets the cookie.
  let action = "";
  try {
    const text = await request.clone().text();
    if (text) action = String(JSON.parse(text)?.action || "").toLowerCase();
  } catch { /* no/invalid body = plain session set */ }
  if (action === "logout" || action === "revoke") return logout(request);

  const token = bearerToken(request);
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const decoded = await verifyIdTokenChecked(token, true);
  if (!decoded) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const expiresAt = Number.isFinite(decoded.exp) ? Number(decoded.exp) : null;
  const mfa = await mfaState(request);
  const res = NextResponse.json({
    ok: true,
    expiresAt: expiresAt ? new Date(expiresAt * 1000).toISOString() : null,
    ...mfa,
  });
  setSessionCookie(res, token, expiresAt);
  setMfaHintCookie(res, mfa.mfaRequired);
  return res;
}

export async function GET(request: NextRequest) {
  const actor = await getServerActor(request); // checkRevoked inside
  if (!actor) return NextResponse.json({ authenticated: false }, { status: 401 });
  const mfa = await mfaState(request);
  return NextResponse.json({
    authenticated: true,
    uid: actor.uid,
    role: actor.role,
    expiresAt: actor.expiresAt ? new Date(actor.expiresAt * 1000).toISOString() : null,
    ...mfa,
  });
}

export async function DELETE(request: NextRequest) {
  return logout(request);
}
