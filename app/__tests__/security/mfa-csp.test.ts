// Admin MFA (TOTP) + CSP nonce — pure-logic + fake-Firestore tests.
// Live Firebase/Authenticator NOT exercised here.
process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

import {
  base32Decode, base32Encode, formatSecret, generateTotpSecret, hotp,
  otpauthUri, totpAt, totpCounter, verifyTotp,
} from '@/lib/security/mfa/totp';
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, hashRecoveryCode,
  matchRecoveryCode, mintStepUpToken, verifyRecoveryCode, verifyStepUpToken,
} from '@/lib/security/mfa/crypto';
import {
  confirmEnrollment, disableMfa, mfaStatus, startEnrollment,
  verifyAndConsumeCode,
} from '@/lib/security/mfa/store';
import { buildContentSecurityPolicy, generateNonce } from '@/lib/security/csp';

// RFC 6238 Appendix B SHA-1 test secret: ASCII "12345678901234567890".
const RFC_SECRET_B32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('TOTP RFC 6238 vectors (SHA-1, 8 digits)', () => {
  const vectors: Array<[number, string]> = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];
  test.each(vectors)('time %is -> %s', (seconds, expected) => {
    expect(hotp(RFC_SECRET_B32, Math.floor(seconds / 30), 8)).toBe(expected);
  });

  test('base32 round-trips and matches the RFC secret', () => {
    expect(base32Encode(Buffer.from('12345678901234567890'))).toBe(RFC_SECRET_B32);
    expect(base32Decode(RFC_SECRET_B32).toString()).toBe('12345678901234567890');
    expect(base32Decode(RFC_SECRET_B32.toLowerCase()).toString())
      .toBe('12345678901234567890');
  });

  test('verify accepts ±1 step, rejects outside window and bad shapes', () => {
    const atMs = 1_700_000_000_000;
    const counter = totpCounter(atMs);
    expect(verifyTotp(RFC_SECRET_B32, hotp(RFC_SECRET_B32, counter), atMs)).toBe(counter);
    expect(verifyTotp(RFC_SECRET_B32, hotp(RFC_SECRET_B32, counter - 1), atMs)).toBe(counter - 1);
    expect(verifyTotp(RFC_SECRET_B32, hotp(RFC_SECRET_B32, counter + 1), atMs)).toBe(counter + 1);
    expect(verifyTotp(RFC_SECRET_B32, hotp(RFC_SECRET_B32, counter + 2), atMs)).toBeNull();
    expect(verifyTotp(RFC_SECRET_B32, '12345', atMs)).toBeNull();
    expect(verifyTotp(RFC_SECRET_B32, 'abcdef', atMs)).toBeNull();
    expect(verifyTotp(RFC_SECRET_B32, '', atMs)).toBeNull();
  });

  test('generated secret + otpauth URI shape', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/); // 160 bits
    expect(totpAt(secret)).toMatch(/^\d{6}$/);
    const uri = otpauthUri({ secretBase32: secret, account: 'admin@example.com' });
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('algorithm=SHA1');
    expect(formatSecret(secret)).toContain(' ');
  });
});

describe('MFA crypto', () => {
  test('AES-GCM encrypt/decrypt round-trip; ciphertext hides the secret', () => {
    const secret = generateTotpSecret();
    const stored = encryptSecret(secret);
    expect(stored.startsWith('v1.')).toBe(true);
    expect(stored).not.toContain(secret);
    expect(decryptSecret(stored)).toBe(secret);
    // Random IV: same plaintext encrypts differently each time.
    expect(encryptSecret(secret)).not.toBe(stored);
  });

  test('decrypt fails with a different key / tampered ciphertext', () => {
    const stored = encryptSecret('JBSWY3DPEHPK3PXP');
    const otherEnv = { MFA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64') } as any;
    expect(() => decryptSecret(stored, otherEnv)).toThrow();
    const tampered = stored.slice(0, -2) + (stored.endsWith('AA') ? 'BB' : 'AA');
    expect(() => decryptSecret(tampered)).toThrow();
  });

  test('fallback key derivation works without MFA_ENCRYPTION_KEY', () => {
    const env = { FIREBASE_ADMIN_PRIVATE_KEY: 'test-key-material' } as any;
    const stored = encryptSecret('JBSWY3DPEHPK3PXP', env);
    expect(decryptSecret(stored, env)).toBe('JBSWY3DPEHPK3PXP');
    expect(() => encryptSecret('x', {} as any)).toThrow(/MFA_ENCRYPTION_KEY/);
  });

  test('recovery codes: hashed, case/format-insensitive, match by index', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(codes[0]).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const hashes = codes.map(hashRecoveryCode);
    expect(hashes[0]).not.toContain(codes[0].replace(/-/g, ''));
    expect(verifyRecoveryCode(codes[3].toLowerCase(), hashes[3])).toBe(true);
    expect(verifyRecoveryCode(codes[3], hashes[4])).toBe(false);
    expect(matchRecoveryCode(codes[5].replace(/-/g, ''), hashes)).toBe(5);
    expect(matchRecoveryCode('AAAA-AAAA-AAAA', hashes)).toBe(-1);
  });

  test('step-up token binds uid + authTime, expires, rejects tampering', () => {
    const now = 1_700_000_000;
    const token = mintStepUpToken('uid1', 12345, now);
    expect(verifyStepUpToken(token, 'uid1', 12345, now + 60)).toBe(true);
    expect(verifyStepUpToken(token, 'uid2', 12345, now + 60)).toBe(false);
    // Fresh login (new auth_time) invalidates the earlier step-up.
    expect(verifyStepUpToken(token, 'uid1', 99999, now + 60)).toBe(false);
    expect(verifyStepUpToken(token, 'uid1', 12345, now + 13 * 3600)).toBe(false);
    expect(verifyStepUpToken(`${token}x`, 'uid1', 12345, now)).toBe(false);
    expect(verifyStepUpToken(null, 'uid1', 12345, now)).toBe(false);
    expect(verifyStepUpToken('garbage', 'uid1', 12345, now)).toBe(false);
  });
});

// Minimal in-memory Firestore fake (sequential; transaction = direct run).
function fakeDb() {
  const docs = new Map<string, any>();
  const added: any[] = [];
  const makeRef = (path: string) => ({
    path,
    get: async () => ({
      exists: docs.has(path),
      data: () => docs.get(path),
    }),
    set: async (data: any, opts?: any) => {
      docs.set(path, opts?.merge ? { ...(docs.get(path) || {}), ...data } : data);
    },
    update: async (data: any) => {
      docs.set(path, { ...(docs.get(path) || {}), ...data });
    },
    delete: async () => { docs.delete(path); },
  });
  const db: any = {
    collection: (name: string) => ({
      doc: (id: string) => makeRef(`${name}/${id}`),
      add: async (data: any) => { added.push({ collection: name, data }); },
    }),
    runTransaction: async (fn: any) => fn({
      get: (ref: any) => ref.get(),
      set: (ref: any, data: any, opts?: any) => { void ref.set(data, opts); },
      update: (ref: any, data: any) => { void ref.update(data); },
      delete: (ref: any) => { void ref.delete(); },
    }),
  };
  return { db, docs, added };
}

describe('MFA store (fake Firestore)', () => {
  test('enroll -> confirm -> verify, replay rejected, recovery single-use, disable', async () => {
    const { db, docs, added } = fakeDb();
    const uid = 'admin1';

    const started = await startEnrollment(uid, 'admin@example.com', db);
    expect(started.secret).toMatch(/^[A-Z2-7]{32}$/);
    // Stored pending secret is encrypted, never plaintext.
    const pending = docs.get(`mfaSecrets/${uid}`);
    expect(JSON.stringify(pending)).not.toContain(started.secret);
    expect((await mfaStatus(uid, db)).enabled).toBe(false);

    // Wrong code cannot confirm.
    const wrong = totpAt(started.secret) === '000000' ? '111111' : '000000';
    await expect(confirmEnrollment(uid, wrong, db)).rejects.toThrow(/Invalid/);

    const { recoveryCodes } = await confirmEnrollment(uid, totpAt(started.secret), db);
    expect(recoveryCodes).toHaveLength(10);
    const status = await mfaStatus(uid, db);
    expect(status.enabled).toBe(true);
    expect(status.recoveryCodesRemaining).toBe(10);
    // Mirror is sanitised: flag only, no secret material.
    const mirror = docs.get(`users/${uid}`);
    expect(mirror.twoFactorAuth.enabled).toBe(true);
    expect(JSON.stringify(mirror)).not.toContain(started.secret);

    // The confirming code itself is already consumed (replay guard).
    expect((await verifyAndConsumeCode(uid, totpAt(started.secret), db)).ok).toBe(false);
    // Next step's code works once, then replays are rejected.
    const nextCode = hotp(started.secret, totpCounter(Date.now()) + 1);
    expect(await verifyAndConsumeCode(uid, nextCode, db))
      .toMatchObject({ ok: true, method: 'totp' });
    expect((await verifyAndConsumeCode(uid, nextCode, db)).ok).toBe(false);

    // Recovery code works exactly once.
    expect(await verifyAndConsumeCode(uid, recoveryCodes[0], db))
      .toMatchObject({ ok: true, method: 'recovery', recoveryCodesRemaining: 9 });
    expect((await verifyAndConsumeCode(uid, recoveryCodes[0], db)).ok).toBe(false);

    // Re-enroll while enabled is refused; disable clears everything.
    await expect(startEnrollment(uid, 'admin@example.com', db))
      .rejects.toThrow(/already enabled/);
    await disableMfa(uid, db);
    expect((await mfaStatus(uid, db)).enabled).toBe(false);
    expect(docs.has(`mfaSecrets/${uid}`)).toBe(false);
    expect(docs.get(`users/${uid}`).twoFactorAuth.enabled).toBe(false);
    expect((await verifyAndConsumeCode(uid, recoveryCodes[1], db)).ok).toBe(false);

    // Audit events were written.
    const types = added.filter((a) => a.collection === 'auditLogs').map((a) => a.data.type);
    expect(types).toContain('mfa.enroll_started');
    expect(types).toContain('mfa.enrolled');
    expect(types).toContain('mfa.disabled');
  });
});

describe('CSP nonce policy', () => {
  test('script-src has nonce + strict-dynamic, no unsafe-inline/eval in prod', () => {
    const nonce = generateNonce();
    const csp = buildContentSecurityPolicy(nonce);
    const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src'))!;
    expect(scriptSrc).toContain(`'nonce-${nonce}'`);
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    // Documented residual: inline styles for HeroUI/framer-motion.
    const styleSrc = csp.split(';').find((d) => d.trim().startsWith('style-src'))!;
    expect(styleSrc).toContain("'unsafe-inline'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
  });

  test('dev adds unsafe-eval (HMR); nonces are unique base64', () => {
    expect(buildContentSecurityPolicy('abc', { dev: true })).toContain("'unsafe-eval'");
    const a = generateNonce();
    const b = generateNonce();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Buffer.from(a, 'base64')).toHaveLength(16);
  });
});

describe('middleware CSP + MFA hint gate', () => {
  // jsdom lacks fetch globals that next/server needs; supply undici's
  // (already in node_modules via Next) before importing it.
  const util = require('util');
  (global as any).TextEncoder = (global as any).TextEncoder || util.TextEncoder;
  (global as any).TextDecoder = (global as any).TextDecoder || util.TextDecoder;
  const web = require('stream/web');
  for (const k of ['ReadableStream', 'WritableStream', 'TransformStream']) {
    (global as any)[k] = (global as any)[k] || web[k];
  }
  const undici = require('undici');
  (global as any).Request = (global as any).Request || undici.Request;
  (global as any).Response = (global as any).Response || undici.Response;
  (global as any).Headers = (global as any).Headers || undici.Headers;
  (global as any).fetch = (global as any).fetch || undici.fetch;
  const { NextRequest } = require('next/server');
  const { middleware } = require('../../../middleware');

  test('HTML response carries nonce CSP matching x-nonce propagation', () => {
    const res = middleware(new NextRequest('http://localhost:3000/'));
    const csp = res.headers.get('content-security-policy') || '';
    expect(csp).toMatch(/script-src[^;]*'nonce-[A-Za-z0-9+/=]+'/);
    expect(csp).toContain("'strict-dynamic'");
    expect(csp.split(';')[1]).not.toContain("'unsafe-inline'");
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });

  test('admin route + enrolled hint + no step-up cookie bounces to profile prompt', () => {
    const req = new NextRequest('http://localhost:3000/admin', {
      headers: { cookie: 'firebase-auth-token=tok; mfa-enrolled=1' },
    });
    const res = middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/profile?mfa=required');
    expect(res.headers.get('content-security-policy')).toContain("'nonce-");
  });

  test('admin route with step-up cookie passes through', () => {
    const req = new NextRequest('http://localhost:3000/admin', {
      headers: { cookie: 'firebase-auth-token=tok; mfa-enrolled=1; mfa-verified=abc.def' },
    });
    const res = middleware(req);
    expect(res.headers.get('location')).toBeNull();
  });
});
