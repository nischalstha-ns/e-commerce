// Content-Security-Policy with a per-request nonce (edge-safe: no Node
// imports, so middleware can use it).
//
// script-src: 'nonce-<random>' + 'strict-dynamic' — Next.js stamps its
// inline hydration/RSC scripts with the nonce from this header (see
// middleware.ts), and scripts those trusted scripts load inherit trust.
// 'unsafe-inline' is GONE from script-src. The host allowlist that follows
// is a fallback for browsers without strict-dynamic support; supporting
// browsers ignore it. In development only, 'unsafe-eval' is added because
// Next/React-refresh HMR needs it — production never gets it.
//
// style-src keeps 'unsafe-inline': HeroUI/framer-motion inject inline
// styles at runtime and there is no nonce path for style attributes.
// Inline styles cannot execute script, so this is the documented residual
// risk; everything else (object/worker/manifest/frame-ancestors/base-uri)
// stays locked down.

export function generateNonce(): string {
  // 128 bits from Web Crypto, base64 — available in edge and Node runtimes.
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function buildContentSecurityPolicy(
  nonce: string,
  opts: { dev?: boolean } = {},
): string {
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    ...(opts.dev ? ["'unsafe-eval'"] : []),
    // Fallback hosts for browsers without strict-dynamic (ignored otherwise).
    'https://js.stripe.com',
    'https://www.gstatic.com',
    'https://apis.google.com',
  ].join(' ');
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // HeroUI/framer-motion runtime inline styles (see header note).
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.cloudinary.com https://api.stripe.com wss://*.firebaseio.com",
    "frame-src https://js.stripe.com https://hooks.stripe.com https://*.firebaseapp.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}
