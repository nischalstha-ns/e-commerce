import { NextRequest, NextResponse } from "next/server";
import { mfaStepUpState, requireAuth } from "@/lib/security/serverGuard";
import { clientIp, rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";
import {
  MFA_COOKIE, MFA_HINT_COOKIE, MFA_STEP_UP_TTL_SECONDS, mintStepUpToken,
  stepUpTokenFromCookieHeader, verifyStepUpToken,
} from "@/lib/security/mfa/crypto";
import {
  MfaError, auditMfa, confirmEnrollment, disableMfa, mfaStatus,
  regenerateRecoveryCodes, startEnrollment, verifyAndConsumeCode,
} from "@/lib/security/mfa/store";

// Admin MFA (TOTP) API. All actions require a verified Firebase ID token
// (requireAuth, checkRevoked) — deliberately NOT requirePermission, so an
// MFA-enrolled admin who has not stepped up yet can still reach `verify`.
//
//   GET  /api/auth/mfa                       -> enrollment + step-up status
//   POST { action: "enroll-start" }          -> { secret, otpauthUri, expiresAt }
//   POST { action: "enroll-confirm", code }  -> { recoveryCodes } (once)
//   POST { action: "verify", code }          -> step-up; sets mfa-verified cookie
//   POST { action: "disable", code }         -> TOTP/recovery code required
//   POST { action: "disable", password }     -> ...or password re-auth
//   POST { action: "regenerate-recovery", code } -> { recoveryCodes } (once)
//
// `code` accepts a 6-digit TOTP or a recovery code everywhere. Attempts
// are rate-limited per uid + IP and every outcome is audit-logged.

const ATTEMPT_LIMIT = 5;
const ATTEMPT_WINDOW_MS = 5 * 60 * 1000;

function cookieOpts(maxAge: number) {
  return {
    httpOnly: true, sameSite: "lax" as const, path: "/", maxAge,
    secure: process.env.NODE_ENV === "production",
  };
}

function setStepUpCookies(res: NextResponse, uid: string, authTime: number | null) {
  res.cookies.set(MFA_COOKIE, mintStepUpToken(uid, authTime),
    cookieOpts(MFA_STEP_UP_TTL_SECONDS));
  res.cookies.set(MFA_HINT_COOKIE, "1", cookieOpts(MFA_STEP_UP_TTL_SECONDS));
}

function clearStepUpCookies(res: NextResponse) {
  res.cookies.set(MFA_COOKIE, "", cookieOpts(0));
  res.cookies.set(MFA_HINT_COOKIE, "", cookieOpts(0));
}

/** Same-origin check for state-changing calls (CSRF defence in depth). */
function originOk(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser client; bearer token still required
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

/**
 * Password re-authentication via Identity Toolkit REST (server-side; the
 * password is never stored or logged). Returns true only if the password
 * belongs to this uid.
 */
async function verifyPassword(uid: string, email: string | null, password: string): Promise<boolean> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey || !email || !password) return false;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: false }),
      },
    );
    if (!res.ok) return false;
    const data: any = await res.json();
    return data?.localId === uid;
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const guard = await requireAuth(request);
  if (guard.response) return guard.response;
  const { actor } = guard;
  try {
    const status = await mfaStatus(actor.uid);
    let stepUpRequired = false;
    try {
      stepUpRequired = (await mfaStepUpState(request, actor)).required;
    } catch { /* status stays readable; the guard fails closed separately */ }
    const token = stepUpTokenFromCookieHeader(request.headers.get("cookie"));
    return NextResponse.json({
      ...status,
      stepUpRequired,
      stepUpVerified: status.enabled
        && verifyStepUpToken(token, actor.uid, actor.authTime),
    });
  } catch (e: any) {
    console.error("MFA status failed:", e?.message || e);
    return NextResponse.json({ error: "MFA unavailable" }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!originOk(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  const guard = await requireAuth(request);
  if (guard.response) return guard.response;
  const { actor } = guard;

  const body: any = await readCappedJson(request, 4096);
  const action = String(body?.action || "").toLowerCase();
  const code = typeof body?.code === "string" ? body.code : "";

  // Rate limit every sensitive action per account and per IP.
  const limited = !(await rateLimitAsync(
    `mfa:${action}:${actor.uid}`, ATTEMPT_LIMIT, ATTEMPT_WINDOW_MS,
  )) || !(await rateLimitAsync(
    `mfa-ip:${clientIp(request.headers)}`, 20, ATTEMPT_WINDOW_MS,
  ));
  if (limited) {
    await auditMfa("mfa.rate_limited", actor.uid, { action });
    return NextResponse.json(
      { error: "Too many MFA attempts. Wait a few minutes and try again." },
      { status: 429 },
    );
  }

  try {
    switch (action) {
      case "enroll-start": {
        const started = await startEnrollment(
          actor.uid, actor.email || actor.uid,
        );
        return NextResponse.json({ ok: true, ...started });
      }
      case "enroll-confirm": {
        const { recoveryCodes } = await confirmEnrollment(actor.uid, code);
        const res = NextResponse.json({ ok: true, enabled: true, recoveryCodes });
        setStepUpCookies(res, actor.uid, actor.authTime);
        return res;
      }
      case "verify": {
        const status = await mfaStatus(actor.uid);
        if (!status.enabled) {
          return NextResponse.json(
            { error: "MFA is not enabled for this account", code: "MFA_NOT_ENROLLED" },
            { status: 400 },
          );
        }
        const result = await verifyAndConsumeCode(actor.uid, code);
        if (!result.ok) {
          await auditMfa("mfa.verify_failed", actor.uid, {});
          return NextResponse.json({ error: "Invalid verification code" }, { status: 401 });
        }
        await auditMfa("mfa.verify_succeeded", actor.uid, { method: result.method });
        const res = NextResponse.json({
          ok: true, method: result.method,
          recoveryCodesRemaining: result.recoveryCodesRemaining ?? null,
        });
        setStepUpCookies(res, actor.uid, actor.authTime);
        return res;
      }
      case "disable": {
        const status = await mfaStatus(actor.uid);
        if (!status.enabled) {
          return NextResponse.json(
            { error: "MFA is not enabled for this account", code: "MFA_NOT_ENROLLED" },
            { status: 400 },
          );
        }
        // Disabling requires proof: a valid TOTP/recovery code OR the
        // account password. A stolen session cookie alone is not enough.
        let method: string | null = null;
        if (code) {
          const result = await verifyAndConsumeCode(actor.uid, code);
          if (result.ok) method = result.method || "totp";
        } else if (typeof body?.password === "string" && body.password) {
          if (await verifyPassword(actor.uid, actor.email, body.password)) {
            method = "password";
          }
        } else {
          return NextResponse.json(
            { error: "Enter a verification code or your password to disable MFA" },
            { status: 400 },
          );
        }
        if (!method) {
          await auditMfa("mfa.disable_failed", actor.uid, {});
          return NextResponse.json({ error: "Invalid verification code or password" }, { status: 401 });
        }
        await disableMfa(actor.uid);
        await auditMfa("mfa.disabled_via", actor.uid, { method });
        const res = NextResponse.json({ ok: true, enabled: false });
        clearStepUpCookies(res);
        return res;
      }
      case "regenerate-recovery": {
        const { recoveryCodes } = await regenerateRecoveryCodes(actor.uid, code);
        return NextResponse.json({ ok: true, recoveryCodes });
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e: any) {
    if (e instanceof MfaError) {
      if (e.code === "invalid_code") {
        await auditMfa("mfa.verify_failed", actor.uid, { action });
      }
      const status = e.code === "already_enabled" ? 409
        : e.code === "invalid_code" ? 401 : 400;
      return NextResponse.json({ error: e.message, code: e.code }, { status });
    }
    console.error("MFA action failed:", action, e?.message || e);
    return NextResponse.json({ error: "MFA unavailable" }, { status: 503 });
  }
}
