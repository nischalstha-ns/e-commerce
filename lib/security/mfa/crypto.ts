// MFA secret protection at rest + recovery codes + step-up cookie tokens.
// Server only, zero dependencies (Node `crypto`).
//
// Encryption key: set MFA_ENCRYPTION_KEY to 32 random bytes, base64 or hex
// (`openssl rand -base64 32`). If it is unset we derive a key from the
// Firebase Admin private key material and warn loudly — that keeps MFA
// working on an unconfigured deploy, but rotating the service-account key
// would then make stored TOTP secrets undecryptable (users re-enroll), so
// production MUST set MFA_ENCRYPTION_KEY. If neither is available we throw:
// never store a TOTP secret in plaintext.
import {
  createCipheriv, createDecipheriv, createHash, createHmac,
  randomBytes, scryptSync, timingSafeEqual,
} from 'crypto';

let warnedFallback = false;

function decodeKeyMaterial(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
  try {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === 32) return buf;
  } catch { /* fall through */ }
  return null;
}

/**
 * Resolve the 32-byte MFA master key.
 * `env` is injectable for tests. Throws when no key material exists.
 */
export function mfaMasterKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const configured = env.MFA_ENCRYPTION_KEY;
  if (configured) {
    const decoded = decodeKeyMaterial(configured);
    if (decoded) return decoded;
    // Any other non-empty value is treated as a passphrase and stretched
    // with SHA-256 — still far better than plaintext, but a real random
    // 32-byte key is preferred (documented in .env.example).
    return createHash('sha256').update(`mfa-encryption-key:${configured}`).digest();
  }
  const fallbackMaterial = env.FIREBASE_ADMIN_PRIVATE_KEY;
  if (fallbackMaterial) {
    if (!warnedFallback) {
      warnedFallback = true;
      console.warn(
        '[mfa] MFA_ENCRYPTION_KEY is not set — deriving the MFA encryption ' +
        'key from FIREBASE_ADMIN_PRIVATE_KEY. Set MFA_ENCRYPTION_KEY ' +
        '(openssl rand -base64 32) before enrolling admins in production; ' +
        'rotating the service-account key will invalidate enrolled secrets.',
      );
    }
    return createHash('sha256')
      .update(`mfa-fallback-derived:${fallbackMaterial}`)
      .digest();
  }
  throw new Error(
    'MFA_ENCRYPTION_KEY is not set and no fallback key material is available',
  );
}

/** Domain-separated subkey so one master key never serves two purposes. */
function subkey(label: string, env?: NodeJS.ProcessEnv): Buffer {
  return createHmac('sha256', mfaMasterKey(env)).update(label).digest();
}

// --- AES-256-GCM secret encryption -------------------------------------------
// Stored format: v1.<iv b64url>.<authTag b64url>.<ciphertext b64url>

export function encryptSecret(plaintext: string, env?: NodeJS.ProcessEnv): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', subkey('mfa-secret-encryption', env), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'),
    ciphertext.toString('base64url')].join('.');
}

export function decryptSecret(stored: string, env?: NodeJS.ProcessEnv): string {
  const parts = String(stored || '').split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Unknown MFA secret format');
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv(
    'aes-256-gcm', subkey('mfa-secret-encryption', env), Buffer.from(ivB64, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final(),
  ]).toString('utf8');
}

// --- Recovery codes ------------------------------------------------------------
// Shown to the user exactly once; only scrypt hashes (per-code salt) are
// stored. Each code is single-use: the caller removes its hash on use.

export const RECOVERY_CODE_COUNT = 10;
// Unambiguous alphabet (no 0/O, 1/I/L) for hand transcription.
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(12);
    let raw = '';
    for (const b of bytes) raw += RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length];
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(normalizeRecoveryCode(code), salt, 32);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyRecoveryCode(code: string, stored: string): boolean {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'base64url');
    const expected = Buffer.from(parts[2], 'base64url');
    const actual = scryptSync(normalizeRecoveryCode(code), salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Find which stored hash a recovery code matches (index), or -1.
 * Checks every hash so timing does not reveal the position.
 */
export function matchRecoveryCode(code: string, hashes: string[]): number {
  let found = -1;
  hashes.forEach((hash, i) => {
    if (verifyRecoveryCode(code, hash)) found = i;
  });
  return found;
}

// --- Step-up ("MFA verified") cookie token ------------------------------------
// HMAC-SHA256 signed payload, httpOnly cookie `mfa-verified`:
//   { uid, authTime, iat, exp }
// Binding to the Firebase ID token's `auth_time` means a fresh login
// (new auth_time) invalidates any earlier step-up, while hourly token
// refreshes (same auth_time) do not force re-verification. The cookie is
// a claim the server minted after a successful TOTP/recovery check; it is
// never trusted without the signature + uid + authTime match.

export const MFA_COOKIE = 'mfa-verified';
/** Non-secret hint so middleware can bounce /admin to the step-up prompt.
 *  Not a security boundary — serverGuard enforces MFA from Firestore. */
export const MFA_HINT_COOKIE = 'mfa-enrolled';
export const MFA_STEP_UP_TTL_SECONDS = 12 * 60 * 60;

export interface MfaStepUpPayload {
  uid: string;
  authTime: number | null;
  iat: number;
  exp: number;
}

export function mintStepUpToken(
  uid: string,
  authTime: number | null,
  nowSec = Math.floor(Date.now() / 1000),
  env?: NodeJS.ProcessEnv,
): string {
  const payload: MfaStepUpPayload = {
    uid, authTime, iat: nowSec, exp: nowSec + MFA_STEP_UP_TTL_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', subkey('mfa-step-up-cookie', env))
    .update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyStepUpToken(
  token: string | null | undefined,
  uid: string,
  authTime: number | null,
  nowSec = Math.floor(Date.now() / 1000),
  env?: NodeJS.ProcessEnv,
): boolean {
  if (!token) return false;
  const [body, sig, ...rest] = token.split('.');
  if (!body || !sig || rest.length) return false;
  let expected: string;
  try {
    expected = createHmac('sha256', subkey('mfa-step-up-cookie', env))
      .update(body).digest('base64url');
  } catch {
    return false; // no key material -> fail closed
  }
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return payload.uid === uid
      && (payload.authTime ?? null) === (authTime ?? null)
      && Number.isFinite(payload.exp) && payload.exp > nowSec;
  } catch {
    return false;
  }
}

/** Read the step-up cookie value out of a Cookie header. */
export function stepUpTokenFromCookieHeader(cookieHeader: string | null): string | null {
  const match = (cookieHeader || '').match(
    new RegExp(`(?:^|;\\s*)${MFA_COOKIE}=([^;]+)`),
  );
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}
