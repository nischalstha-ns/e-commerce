import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/backup/admin-auth";
import { verifyBackup } from "@/lib/backup/export";
import { cacheHeaders } from "@/lib/performance/pagination";
import { readCappedJson } from "@/lib/security/rateLimit";

/**
 * POST /api/backup/restore — DRY-RUN ONLY. Validates a backup file's
 * schema and SHA-256 checksum and reports what a restore would contain.
 * It never writes, updates, or deletes anything: an actual restore is a
 * deliberate, offline operator action (see BACKUP-RESTORE.md), so a
 * compromised admin session or a bad file cannot wipe the shop here.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  const body = await readCappedJson(request, 10 * 1024 * 1024);
  if (body === null) {
    return NextResponse.json(
      { success: false, dryRun: true, errors: ["Body must be the backup JSON object"] },
      { status: 400, headers: cacheHeaders("no-store") }
    );
  }

  const result = verifyBackup(body);
  return NextResponse.json(
    {
      success: result.ok,
      dryRun: true,
      restored: false,
      message: result.ok
        ? "Backup is valid. Nothing was written (dry-run only)."
        : "Backup failed validation. Nothing was written.",
      errors: result.errors,
      counts: result.counts,
      totalDocs: result.totalDocs,
      backupCreatedAt: result.createdAt,
      truncated: result.truncated,
      ...(result.truncated
        ? { warning: "This export was truncated; it is not a complete backup." }
        : {}),
    },
    { status: result.ok ? 200 : 422, headers: cacheHeaders("no-store") }
  );
}
