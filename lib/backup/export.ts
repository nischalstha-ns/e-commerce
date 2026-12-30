import { createHash } from "crypto";

/**
 * Pure backup manifest / integrity logic (no Firestore, no HTTP).
 *
 * A backup is a JSON object:
 *   { format, version, createdAt, truncated, counts, collections, checksum }
 * `checksum` is the SHA-256 of the canonical (key-sorted) JSON of
 * { version, counts, collections }, so any edit to the data — or to the
 * claimed counts — is detected by verifyBackup() before a restore is even
 * considered. Restore is dry-run only (see app/api/backup/restore): this
 * module never writes anything.
 */

export const BACKUP_FORMAT = "nfs-ecom-backup";
// v2 adds productPrivate (cost/supplier field-split) + blogPosts.
// v1 files (settings/products/orders only) still verify.
export const BACKUP_VERSION = 2;
export const BACKUP_LEGACY_COLLECTIONS = ["settings", "products", "orders"] as const;
/** Hard bound per collection on export, so one request cannot stream the
 *  whole database. Larger shops export in slices / use Firestore PITR. */
export const BACKUP_MAX_PER_COLLECTION = 1000;
export const BACKUP_DEFAULT_PER_COLLECTION = 500;
export const BACKUP_COLLECTIONS = [
  "settings", "products", "productPrivate", "orders", "blogPosts",
] as const;
export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];

export type BackupDoc = Record<string, unknown> & { id: string };
export type BackupCollections = Partial<Record<BackupCollection, BackupDoc[]>>;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  /** True when at least one collection hit the export bound. */
  truncated: boolean;
  counts: Record<string, number>;
  collections: BackupCollections;
  checksum: string;
}

/** Deterministic JSON: object keys sorted recursively, arrays kept in order. */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`)
    .join(",")}}`;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function backupChecksum(
  version: number,
  counts: Record<string, number>,
  collections: BackupCollections
): string {
  return sha256Hex(canonicalStringify({ version, counts, collections }));
}

/** Build a complete, checksummed backup object from already-fetched docs. */
export function buildBackup(
  collections: BackupCollections,
  opts: { createdAt?: string; truncated?: boolean } = {}
): BackupFile {
  const counts: Record<string, number> = {};
  for (const name of BACKUP_COLLECTIONS) {
    counts[name] = collections[name]?.length ?? 0;
  }
  const normalised: BackupCollections = {};
  for (const name of BACKUP_COLLECTIONS) normalised[name] = collections[name] ?? [];
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: opts.createdAt ?? new Date().toISOString(),
    truncated: Boolean(opts.truncated),
    counts,
    collections: normalised,
    checksum: backupChecksum(BACKUP_VERSION, counts, normalised),
  };
}

export interface BackupVerification {
  ok: boolean;
  errors: string[];
  counts: Record<string, number>;
  totalDocs: number;
  createdAt: string | null;
  truncated: boolean;
}

/** Verify schema + integrity of an untrusted backup object. Pure: reads
 *  nothing, writes nothing. Used by the dry-run restore endpoint. */
export function verifyBackup(input: unknown): BackupVerification {
  const errors: string[] = [];
  const fail = (counts: Record<string, number> = {}): BackupVerification => ({
    ok: false,
    errors,
    counts,
    totalDocs: Object.values(counts).reduce((a, b) => a + b, 0),
    createdAt: null,
    truncated: false,
  });

  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    errors.push("Backup must be a JSON object");
    return fail();
  }
  const b = input as Record<string, unknown>;
  if (b.format !== BACKUP_FORMAT) errors.push(`format must be "${BACKUP_FORMAT}"`);
  const fileVersion = b.version === 1 ? 1 : BACKUP_VERSION;
  if (b.version !== 1 && b.version !== BACKUP_VERSION)
    errors.push(`version must be 1 or ${BACKUP_VERSION}`);
  const fileCollections: readonly string[] =
    fileVersion === 1 ? BACKUP_LEGACY_COLLECTIONS : BACKUP_COLLECTIONS;
  if (typeof b.createdAt !== "string" || !Number.isFinite(Date.parse(b.createdAt))) {
    errors.push("createdAt must be an ISO date-time string");
  }
  if (typeof b.checksum !== "string" || !/^[0-9a-f]{64}$/.test(b.checksum)) {
    errors.push("checksum must be a lowercase SHA-256 hex string");
  }
  if (typeof b.collections !== "object" || b.collections === null || Array.isArray(b.collections)) {
    errors.push("collections must be an object");
    return fail();
  }

  const collections = b.collections as Record<string, unknown>;
  const counts: Record<string, number> = {};
  const clean: BackupCollections = {};
  for (const name of Object.keys(collections)) {
    if (!(BACKUP_COLLECTIONS as readonly string[]).includes(name)) {
      errors.push(`unknown collection "${name}" (allowed: ${BACKUP_COLLECTIONS.join(", ")})`);
    }
  }
  for (const name of fileCollections) {
    const docs = collections[name] ?? [];
    if (!Array.isArray(docs)) {
      errors.push(`collections.${name} must be an array`);
      counts[name] = 0;
      clean[name as BackupCollection] = [];
      continue;
    }
    if (docs.length > BACKUP_MAX_PER_COLLECTION) {
      errors.push(
        `collections.${name} has ${docs.length} docs, over the ${BACKUP_MAX_PER_COLLECTION} bound`
      );
    }
    const seen = new Set<string>();
    docs.forEach((doc, i) => {
      if (typeof doc !== "object" || doc === null || Array.isArray(doc)) {
        errors.push(`collections.${name}[${i}] must be an object`);
        return;
      }
      const id = (doc as Record<string, unknown>).id;
      if (typeof id !== "string" || !id || id.includes("/")) {
        errors.push(`collections.${name}[${i}].id must be a non-empty string without '/'`);
        return;
      }
      if (seen.has(id)) errors.push(`collections.${name} has duplicate id "${id}"`);
      seen.add(id);
    });
    counts[name] = docs.length;
    clean[name as BackupCollection] = docs as BackupDoc[];
  }

  const claimed = b.counts;
  if (typeof claimed !== "object" || claimed === null || Array.isArray(claimed)) {
    errors.push("counts must be an object");
  } else {
    for (const name of fileCollections) {
      if ((claimed as Record<string, unknown>)[name] !== counts[name]) {
        errors.push(
          `counts.${name} is ${String((claimed as Record<string, unknown>)[name])} but collections.${name} has ${counts[name]} docs`
        );
      }
    }
  }

  if (errors.length === 0) {
    const expected = backupChecksum(fileVersion, counts, clean);
    if (expected !== b.checksum) {
      errors.push("checksum mismatch: backup data was modified or corrupted");
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    counts,
    totalDocs: Object.values(counts).reduce((a, n) => a + n, 0),
    createdAt: typeof b.createdAt === "string" ? b.createdAt : null,
    truncated: Boolean(b.truncated),
  };
}

/** Clamp a requested per-collection export limit into [1, MAX]. */
export function clampBackupLimit(raw: unknown): number {
  const n = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n)) return BACKUP_DEFAULT_PER_COLLECTION;
  return Math.min(BACKUP_MAX_PER_COLLECTION, Math.max(1, Math.floor(n)));
}

/** Recursively convert Firestore values (Timestamp, etc.) to JSON-safe data. */
export function toJsonSafe(value: unknown): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map(toJsonSafe);
  if (typeof value === "object") {
    const v = value as Record<string, unknown> & { toDate?: unknown };
    if (typeof v.toDate === "function") {
      try {
        return (v.toDate as () => Date)().toISOString();
      } catch {
        return null;
      }
    }
    if (typeof v._seconds === "number") {
      return new Date(v._seconds * 1000).toISOString();
    }
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = toJsonSafe(val);
    return out;
  }
  return value;
}
