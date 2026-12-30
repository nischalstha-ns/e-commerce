// MFA enrollment store — server only (Firebase Admin SDK, bypasses rules).
//
// Storage design:
//   mfaSecrets/{uid}   SERVER-ONLY (firestore.rules: deny all client access).
//                      Holds the AES-256-GCM encrypted TOTP secret, pending
//                      enrollment secret, lastUsedCounter (replay guard) and
//                      scrypt hashes of recovery codes. Never put any of
//                      this in users/{uid}: that doc is readable by the user
//                      and staff and writable by its owner.
//   users/{uid}.twoFactorAuth { enabled, method, enabledAt }
//                      Sanitised mirror for profile UI only. The guard
//                      never trusts it; enrollment truth is mfaSecrets.
//   auditLogs/{id}     Server-written audit events (mfa.*), readable by
//                      shop/super admins per existing rules.
//
// All verify-and-consume paths run in a Firestore transaction so the
// replay guard (lastUsedCounter) and single-use recovery codes cannot be
// raced by parallel requests.
import {
  decryptSecret, encryptSecret, generateRecoveryCodes,
  hashRecoveryCode, matchRecoveryCode,
} from './crypto';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp';

export const MFA_COLLECTION = 'mfaSecrets';
export const PENDING_TTL_MS = 10 * 60 * 1000;

export class MfaError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'MfaError';
  }
}

export interface MfaRecord {
  enabled: boolean;
  secretEnc?: string;
  pendingSecretEnc?: string;
  pendingExpiresAt?: number;
  lastUsedCounter?: number;
  recoveryCodeHashes?: string[];
  enrolledAt?: number;
  updatedAt?: number;
}

/** Minimal Firestore surface used here (real Admin SDK or a test fake). */
export interface MfaDb {
  collection(name: string): {
    doc(id: string): any;
    add(data: any): Promise<any>;
  };
  runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T>;
}

async function defaultDb(): Promise<MfaDb> {
  const { getAdminDb } = await import('../../saas/firebase-admin');
  return getAdminDb();
}

function ref(db: MfaDb, uid: string) {
  return db.collection(MFA_COLLECTION).doc(uid);
}

export async function getMfaRecord(
  uid: string, db?: MfaDb,
): Promise<MfaRecord | null> {
  const database = db || (await defaultDb());
  const snap = await ref(database, uid).get();
  return snap.exists ? (snap.data() as MfaRecord) : null;
}

export async function isMfaEnrolled(uid: string, db?: MfaDb): Promise<boolean> {
  const record = await getMfaRecord(uid, db);
  return Boolean(record?.enabled && record?.secretEnc);
}

/** Best-effort audit write; never blocks or fails the MFA operation. */
export async function auditMfa(
  event: string,
  uid: string,
  meta: Record<string, unknown> = {},
  db?: MfaDb,
): Promise<void> {
  try {
    const database = db || (await defaultDb());
    await database.collection('auditLogs').add({
      type: event,
      uid,
      ...meta,
      // Field name the admin finance audit panel already reads.
      timestampCreate: new Date(),
      createdAtMs: Date.now(),
    });
  } catch (e: any) {
    console.error('MFA audit write failed:', e?.message || e);
  }
}

function mirrorData(enabled: boolean, enrolledAt?: number) {
  return {
    twoFactorAuth: enabled
      ? { enabled: true, method: 'totp', enabledAt: enrolledAt || Date.now() }
      : { enabled: false, method: null, enabledAt: null },
    // Legacy flat fields the old (fake) flow wrote; keep them truthful.
    twoFactorEnabled: enabled,
    twoFactorPhone: null,
  };
}

/**
 * Begin enrollment: mint a pending secret (encrypted at rest, 10-minute
 * TTL). The plaintext secret is returned once for authenticator setup and
 * is only activated by confirmEnrollment() with a valid code.
 */
export async function startEnrollment(
  uid: string,
  account: string,
  db?: MfaDb,
): Promise<{ secret: string; otpauthUri: string; expiresAt: number }> {
  const database = db || (await defaultDb());
  const existing = await getMfaRecord(uid, database);
  if (existing?.enabled) {
    throw new MfaError('already_enabled', 'MFA is already enabled; disable it before re-enrolling.');
  }
  const secret = generateTotpSecret();
  const expiresAt = Date.now() + PENDING_TTL_MS;
  await ref(database, uid).set({
    enabled: false,
    pendingSecretEnc: encryptSecret(secret),
    pendingExpiresAt: expiresAt,
    updatedAt: Date.now(),
  }, { merge: true });
  await auditMfa('mfa.enroll_started', uid, {}, database);
  return { secret, otpauthUri: otpauthUri({ secretBase32: secret, account }), expiresAt };
}

/**
 * Confirm enrollment with a code from the authenticator. On success the
 * pending secret becomes active, its counter seeds the replay guard, and
 * fresh recovery codes are returned (plaintext, exactly once).
 */
export async function confirmEnrollment(
  uid: string,
  code: string,
  db?: MfaDb,
): Promise<{ recoveryCodes: string[] }> {
  const database = db || (await defaultDb());
  const recoveryCodes = generateRecoveryCodes();
  const result = await database.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref(database, uid));
    const record: MfaRecord | null = snap.exists ? snap.data() : null;
    if (!record?.pendingSecretEnc) {
      throw new MfaError('no_pending_enrollment', 'No pending MFA enrollment. Start again.');
    }
    if (!record.pendingExpiresAt || record.pendingExpiresAt < Date.now()) {
      throw new MfaError('enrollment_expired', 'Enrollment expired. Start again.');
    }
    const secret = decryptSecret(record.pendingSecretEnc);
    const matched = verifyTotp(secret, code);
    if (matched === null) {
      throw new MfaError('invalid_code', 'Invalid verification code.');
    }
    const now = Date.now();
    tx.set(ref(database, uid), {
      enabled: true,
      secretEnc: record.pendingSecretEnc,
      pendingSecretEnc: null,
      pendingExpiresAt: null,
      lastUsedCounter: matched,
      recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
      enrolledAt: now,
      updatedAt: now,
    });
    tx.set(database.collection('users').doc(uid), mirrorData(true, now), { merge: true });
    return { recoveryCodes };
  });
  await auditMfa('mfa.enrolled', uid, {}, database);
  return result;
}

export interface MfaVerifyResult {
  ok: boolean;
  method?: 'totp' | 'recovery';
  recoveryCodesRemaining?: number;
}

/**
 * Verify a TOTP or recovery code and consume it atomically:
 *  - TOTP: matched counter must exceed lastUsedCounter (replay guard),
 *    then lastUsedCounter advances to it in the same transaction.
 *  - Recovery: the matched hash is removed (single use).
 * Returns ok:false for any bad/replayed code; throws only on infra errors.
 */
export async function verifyAndConsumeCode(
  uid: string,
  code: string,
  db?: MfaDb,
): Promise<MfaVerifyResult> {
  const database = db || (await defaultDb());
  const clean = String(code || '').trim();
  const isTotpShape = /^\d{6}$/.test(clean.replace(/\s/g, ''));
  return database.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref(database, uid));
    const record: MfaRecord | null = snap.exists ? snap.data() : null;
    if (!record?.enabled || !record.secretEnc) return { ok: false };

    if (isTotpShape) {
      const secret = decryptSecret(record.secretEnc);
      const matched = verifyTotp(secret, clean);
      if (matched === null) return { ok: false };
      if (matched <= (record.lastUsedCounter ?? -1)) return { ok: false }; // replay
      tx.update(ref(database, uid), { lastUsedCounter: matched, updatedAt: Date.now() });
      return { ok: true, method: 'totp' as const };
    }

    const hashes = record.recoveryCodeHashes || [];
    const index = matchRecoveryCode(clean, hashes);
    if (index < 0) return { ok: false };
    const remaining = hashes.filter((_, i) => i !== index);
    tx.update(ref(database, uid), {
      recoveryCodeHashes: remaining, updatedAt: Date.now(),
    });
    return { ok: true, method: 'recovery' as const, recoveryCodesRemaining: remaining.length };
  });
}

/**
 * Replace all recovery codes. Requires a currently-valid TOTP/recovery
 * code, consumed in the same transaction. New codes returned once.
 */
export async function regenerateRecoveryCodes(
  uid: string,
  code: string,
  db?: MfaDb,
): Promise<{ recoveryCodes: string[] }> {
  const database = db || (await defaultDb());
  const verified = await verifyAndConsumeCode(uid, code, database);
  if (!verified.ok) throw new MfaError('invalid_code', 'Invalid verification code.');
  const recoveryCodes = generateRecoveryCodes();
  await ref(database, uid).update({
    recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
    updatedAt: Date.now(),
  });
  await auditMfa('mfa.recovery_regenerated', uid, { method: verified.method }, database);
  return { recoveryCodes };
}

/** Disable MFA entirely: secret + recovery hashes deleted, mirror cleared. */
export async function disableMfa(uid: string, db?: MfaDb): Promise<void> {
  const database = db || (await defaultDb());
  await database.runTransaction(async (tx: any) => {
    tx.delete(ref(database, uid));
    tx.set(database.collection('users').doc(uid), mirrorData(false), { merge: true });
  });
  await auditMfa('mfa.disabled', uid, {}, database);
}

export async function mfaStatus(
  uid: string, db?: MfaDb,
): Promise<{ enabled: boolean; enrolledAt: number | null; recoveryCodesRemaining: number }> {
  const record = await getMfaRecord(uid, db);
  const enabled = Boolean(record?.enabled && record?.secretEnc);
  return {
    enabled,
    enrolledAt: enabled ? (record?.enrolledAt ?? null) : null,
    recoveryCodesRemaining: enabled ? (record?.recoveryCodeHashes?.length ?? 0) : 0,
  };
}
