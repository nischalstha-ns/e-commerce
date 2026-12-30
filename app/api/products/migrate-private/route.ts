import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { requirePermission } from "@/lib/security/serverGuard";
import { hasLegacyPrivateFields, splitProductPrivate } from "@/lib/shop/productPrivacy";

// One-click field-split migration: moves legacy costPrice/supplier off
// the world-readable products docs into staff-only productPrivate docs.
// Idempotent — already-migrated products are skipped, and a private doc
// that already holds a value is never overwritten by a stale legacy one.
// Processes up to 500 legacy products per call; `remaining` tells the
// admin UI whether to run it again.
export async function POST(request: NextRequest) {
  const guard = await requirePermission(request, "products:update");
  if (guard.response) return guard.response;
  try {
    const db = await getAdminDb();
    const { FieldValue } = await import("firebase-admin/firestore");
    const snap = await db.collection("products").limit(2000).get();
    const legacy = snap.docs.filter((d: any) => hasLegacyPrivateFields(d.data()));
    const batchDocs = legacy.slice(0, 500);
    const now = new Date().toISOString();
    let migrated = 0;
    // Two writes per product (private set + public scrub): chunk at 200.
    for (let i = 0; i < batchDocs.length; i += 200) {
      const chunk = batchDocs.slice(i, i + 200);
      const privateSnaps = await Promise.all(
        chunk.map((d: any) => db.collection("productPrivate").doc(d.id).get())
      );
      const batch = db.batch();
      chunk.forEach((doc: any, idx: number) => {
        const { privateData } = splitProductPrivate(doc.data());
        const existing: any = privateSnaps[idx].exists ? privateSnaps[idx].data() : {};
        batch.set(
          db.collection("productPrivate").doc(doc.id),
          {
            costPrice:
              existing.costPrice !== undefined && existing.costPrice !== null
                ? existing.costPrice
                : privateData.costPrice,
            supplier: existing.supplier || privateData.supplier,
            migratedAt: now,
            timestampUpdate: now,
          },
          { merge: true }
        );
        batch.update(doc.ref, {
          costPrice: FieldValue.delete(),
          supplier: FieldValue.delete(),
          timestampUpdate: now,
        });
        migrated += 1;
      });
      await batch.commit();
    }
    return NextResponse.json({
      success: true,
      scanned: snap.size,
      migrated,
      remaining: Math.max(0, legacy.length - migrated),
    });
  } catch (e: any) {
    console.error("Product private migration error:", e?.message || e);
    return NextResponse.json({ error: "Migration failed" }, { status: 500 });
  }
}
