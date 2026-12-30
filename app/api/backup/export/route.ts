import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/backup/admin-auth";
import {
  BACKUP_COLLECTIONS,
  buildBackup,
  clampBackupLimit,
  toJsonSafe,
  type BackupCollections,
  type BackupDoc,
} from "@/lib/backup/export";
import { cacheHeaders } from "@/lib/performance/pagination";

/**
 * GET /api/backup/export?limit=500 — admin-only bounded backup export.
 * Exports settings/products/orders (at most `limit` docs each, hard cap
 * 1000) with a SHA-256 integrity checksum (see lib/backup/export.ts).
 * Orders contain customer details: treat the file as sensitive, store it
 * encrypted/offline. `truncated: true` means a collection hit the bound
 * and the export is NOT a complete backup.
 */
export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  const limit = clampBackupLimit(request.nextUrl.searchParams.get("limit"));
  const collections: BackupCollections = {};
  let truncated = false;
  try {
    for (const name of BACKUP_COLLECTIONS) {
      // limit+1 detects truncation without a separate count query.
      const snap = await auth.db.collection(name).limit(limit + 1).get();
      if (snap.docs.length > limit) truncated = true;
      collections[name] = snap.docs.slice(0, limit).map((doc) => ({
        id: doc.id,
        ...(toJsonSafe(doc.data()) as Record<string, unknown>),
      })) as BackupDoc[];
    }
  } catch {
    return NextResponse.json(
      { error: "Backup export failed" },
      { status: 500, headers: cacheHeaders("no-store") }
    );
  }

  const backup = buildBackup(collections, { truncated });
  const stamp = backup.createdAt.replace(/[:.]/g, "-");
  return NextResponse.json(backup, {
    headers: {
      ...cacheHeaders("no-store"),
      "Content-Disposition": `attachment; filename="ecom-backup-${stamp}.json"`,
    },
  });
}
