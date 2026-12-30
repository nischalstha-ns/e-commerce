import { NextRequest, NextResponse } from "next/server";
import { buildContentSecurityPolicy, generateNonce } from "./lib/security/csp";

const PROTECTED_ROUTES = ["/dashboard", "/orders", "/profile", "/checkout", "/cart"];
const ADMIN_ROUTES = ["/admin", "/super-admin"];
const AUTH_ROUTES = ["/login", "/sign-up", "/forgot-password"];

function getTokenFromCookies(request: NextRequest): string | null {
  return (
    request.cookies.get("firebase-auth-token")?.value ||
    request.cookies.get("__session")?.value ||
    null
  );
}

function applySecurityHeaders(response: NextResponse, csp: string): NextResponse {
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(self)");
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains; preload"
  );
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Per-request CSP nonce. Next.js reads the nonce from the CSP request
  // header and stamps it on its inline hydration/RSC scripts, which is
  // what lets script-src drop 'unsafe-inline' (see lib/security/csp.ts).
  // Trade-off: nonce CSP requires dynamic rendering for HTML pages.
  const nonce = generateNonce();
  const csp = buildContentSecurityPolicy(nonce, {
    dev: process.env.NODE_ENV === "development",
  });

  const isProtectedRoute = PROTECTED_ROUTES.some((route) => pathname.startsWith(route));
  const isAdminRoute = ADMIN_ROUTES.some((route) => pathname.startsWith(route));
  const isAuthRoute = AUTH_ROUTES.some((route) => pathname.startsWith(route));

  const token = getTokenFromCookies(request);

  // Redirect unauthenticated users away from protected routes
  if ((isProtectedRoute || isAdminRoute) && !token) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return applySecurityHeaders(NextResponse.redirect(loginUrl), csp);
  }

  // MFA step-up UX gate: the session route sets an `mfa-enrolled` hint
  // cookie for MFA-enrolled staff; without the signed `mfa-verified`
  // cookie, bounce admin pages to the profile step-up prompt. This hint
  // is NOT the security boundary (it is just a cookie) — the real check
  // is in lib/security/serverGuard.ts, which verifies enrollment in
  // Firestore + the HMAC-signed step-up cookie on every guarded API call.
  if (
    isAdminRoute &&
    token &&
    request.cookies.get("mfa-enrolled")?.value === "1" &&
    !request.cookies.get("mfa-verified")?.value
  ) {
    const profileUrl = new URL("/profile", request.url);
    profileUrl.searchParams.set("mfa", "required");
    return applySecurityHeaders(NextResponse.redirect(profileUrl), csp);
  }

  // Redirect authenticated users away from auth pages
  if (isAuthRoute && token) {
    return applySecurityHeaders(NextResponse.redirect(new URL("/", request.url)), csp);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  return applySecurityHeaders(response, csp);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|api/webhook|.*\\.png$|.*\\.jpg$|.*\\.svg$).*)",
  ],
};
