// TOTP (RFC 6238) / HOTP (RFC 4226) — server only, zero dependencies.
// Node `crypto` HMAC-SHA1 (the algorithm every authenticator app supports;
// RFC 6238 test vectors for SHA-1 are covered in the unit tests).
//
// Verification returns the matched counter so the caller can persist it as
// `lastUsedCounter` and reject replays: a code is accepted only for a
// counter strictly greater than the last one consumed (see store.ts).
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the previous/next step as well (clock skew), never more. */
export const TOTP_WINDOW = 1;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 encoding, no padding (authenticator convention). */
export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** RFC 4648 base32 decoding; tolerates lowercase, spaces and padding. */
export function base32Decode(input: string): Buffer {
  const clean = String(input || '').toUpperCase().replace(/[\s=-]/g, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) throw new Error('Invalid base32 secret');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 160-bit secret (RFC 4226 recommends >= 128 bits), base32-encoded. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** HOTP for one counter. `secret` is base32. */
export function hotp(secretBase32: string, counter: number, digits = TOTP_DIGITS): string {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  // Counter is a 64-bit big-endian integer; JS numbers are exact to 2^53,
  // far beyond any 30s-step counter.
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totpCounter(atMs: number, period = TOTP_PERIOD_SECONDS): number {
  return Math.floor(atMs / 1000 / period);
}

export function totpAt(secretBase32: string, atMs = Date.now(), digits = TOTP_DIGITS): string {
  return hotp(secretBase32, totpCounter(atMs), digits);
}

/**
 * Verify a 6-digit code within ±TOTP_WINDOW steps.
 * Returns the matched counter, or null. The caller MUST enforce the replay
 * guard (matched > lastUsedCounter) atomically with persisting it.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  atMs = Date.now(),
  window = TOTP_WINDOW,
): number | null {
  const clean = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return null;
  const current = totpCounter(atMs);
  const given = Buffer.from(clean);
  let matched: number | null = null;
  // Check every candidate (no early exit) so timing does not reveal which
  // step matched.
  for (let delta = -window; delta <= window; delta++) {
    const counter = current + delta;
    if (counter < 0) continue;
    const expected = Buffer.from(hotp(secretBase32, counter));
    if (expected.length === given.length && timingSafeEqual(expected, given)) {
      matched = counter;
    }
  }
  return matched;
}

/** otpauth:// URI for authenticator apps (manual entry / tap-to-add). */
export function otpauthUri(opts: {
  secretBase32: string;
  account: string;
  issuer?: string;
}): string {
  const issuer = opts.issuer || 'Nischal Fancy Store';
  const label = encodeURIComponent(`${issuer}:${opts.account}`);
  const params = new URLSearchParams({
    secret: opts.secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** Group a base32 secret in 4s for manual entry display. */
export function formatSecret(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, '$1 ').trim();
}
