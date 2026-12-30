import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { requirePermission } from "@/lib/security/serverGuard";
import { readCappedJson } from "@/lib/security/rateLimit";
import { planBranchAllocation, planTransfer } from "@/lib/commerce/branches";

// Branch stock allocation + transfers, server-validated in a transaction.
// POST { action:"allocate", productId, branchId, quantity }
// POST { action:"transfer", productId, fromBranchId, toBranchId, quantity, note? }
// A transfer updates product.branchStock, writes stockTransfers/{id} and
// two stockMovements (transfer_out/in); total product.stock is unchanged.
export async function POST(request: NextRequest) {
  const guard = await requirePermission(request, "inventory:update");
  if (guard.response) return guard.response;
  const { actor } = guard;
  try {
    const body: any = await readCappedJson(request, 8192);
    const action = String(body?.action || "transfer");
    const productId = String(body?.productId || "").trim();
    if (!productId) return NextResponse.json({ error: "productId is required" }, { status: 400 });
    const db = await getAdminDb();
    const productRef = db.collection("products").doc(productId);
    const now = new Date().toISOString();

    if (action === "allocate") {
      const branchId = String(body?.branchId || "").trim();
      let branchStock: Record<string, number> | null = null;
      await db.runTransaction(async (tx: any) => {
        const [pSnap, bSnap] = await Promise.all([
          tx.get(productRef), tx.get(db.collection("branches").doc(branchId)),
        ]);
        if (!pSnap.exists) throw Object.assign(new Error("Product not found"), { status: 404 });
        if (!bSnap.exists) throw Object.assign(new Error("Branch not found"), { status: 404 });
        branchStock = planBranchAllocation(pSnap.data(), branchId, body?.quantity);
        tx.update(productRef, { branchStock, timestampUpdate: now });
      });
      return NextResponse.json({ success: true, productId, branchStock });
    }

    if (action !== "transfer")
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    const fromBranchId = String(body?.fromBranchId || "").trim();
    const toBranchId = String(body?.toBranchId || "").trim();
    const transferRef = db.collection("stockTransfers").doc();
    let result: any = null;
    await db.runTransaction(async (tx: any) => {
      const [pSnap, fromSnap, toSnap] = await Promise.all([
        tx.get(productRef),
        tx.get(db.collection("branches").doc(fromBranchId)),
        tx.get(db.collection("branches").doc(toBranchId)),
      ]);
      if (!pSnap.exists) throw Object.assign(new Error("Product not found"), { status: 404 });
      const plan = planTransfer({
        product: pSnap.data(), productId,
        fromBranch: fromSnap.exists ? fromSnap.data() : null,
        toBranch: toSnap.exists ? toSnap.data() : null,
        fromBranchId, toBranchId,
        quantity: body?.quantity, actor: actor.uid,
        note: body?.note, now, transferId: transferRef.id,
      });
      tx.update(productRef, { branchStock: plan.branchStock, timestampUpdate: now });
      tx.set(transferRef, plan.transfer);
      for (const movement of plan.movements)
        tx.set(db.collection("stockMovements").doc(), movement);
      result = { transferId: transferRef.id, branchStock: plan.branchStock,
                 quantity: plan.transfer.quantity };
    });
    return NextResponse.json({ success: true, ...result });
  } catch (e: any) {
    const status = Number(e?.status) || (/branch|product|quantity|allocated|stock/i.test(e?.message || "") ? 400 : 500);
    if (status === 500) console.error("Branch transfer error:", e?.message || e);
    return NextResponse.json(
      { error: status === 500 ? "Transfer failed" : e.message }, { status });
  }
}
