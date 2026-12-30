// Multi-branch / warehouse stock. Pure planning logic.
//
// Model: `branches/{id}` { name, code, address, phone, active } and an
// optional per-product allocation map `product.branchStock = {branchId: qty}`.
// product.stock stays the total on hand; branchStock is where it sits
// (sum of allocations may be less than total = unallocated remainder, never
// more). A transfer moves allocation between branches, leaves total stock
// unchanged, and writes a stockTransfers doc + two stockMovements
// (transfer_out / transfer_in) so the ledger reconstructs branch levels.

export interface Branch {
  id?: string; name: string; code: string;
  address: string; phone: string; active: boolean;
}

export function validateBranch(raw: any): Branch {
  const name = String(raw?.name || "").trim().slice(0, 120);
  const code = String(raw?.code || "").trim().toUpperCase()
    .replace(/[^A-Z0-9-]/g, "").slice(0, 20);
  if (!name) throw new Error("Branch name is required");
  if (!code) throw new Error("Branch code is required (letters/numbers)");
  const phoneRaw = String(raw?.phone || "").trim().slice(0, 20);
  return {
    name, code,
    address: String(raw?.address || "").trim().slice(0, 300),
    phone: phoneRaw,
    active: raw?.active !== false,
  };
}

export function branchStockOf(product: any): Record<string, number> {
  const raw = product?.branchStock;
  const out: Record<string, number> = {};
  if (raw && typeof raw === "object")
    for (const [k, v] of Object.entries(raw)) {
      const n = Math.floor(Number(v));
      if (k && Number.isFinite(n) && n >= 0) out[k] = n;
    }
  return out;
}

export function allocatedTotal(product: any): number {
  return Object.values(branchStockOf(product)).reduce((s, n) => s + n, 0);
}

/** Set one branch's allocation; sum must never exceed total stock. Pure. */
export function planBranchAllocation(
  product: any, branchId: string, quantity: number,
): Record<string, number> {
  const qty = Math.floor(Number(quantity));
  if (!branchId) throw new Error("Branch is required");
  if (!Number.isFinite(qty) || qty < 0) throw new Error("Quantity must be 0 or more");
  const next = { ...branchStockOf(product), [branchId]: qty };
  const total = Number(product?.stock);
  if (Number.isFinite(total) && Object.values(next).reduce((s, n) => s + n, 0) > total)
    throw new Error(`Branch allocations cannot exceed total stock (${total})`);
  return next;
}

export interface TransferPlan {
  branchStock: Record<string, number>;
  movements: Array<Record<string, any>>;
  transfer: Record<string, any>;
}

/**
 * Plan a stock transfer between branches. Throws customer/staff-safe
 * errors; never lets a branch go negative and never changes total stock.
 */
export function planTransfer(input: {
  product: any; productId: string;
  fromBranch: any; toBranch: any;
  fromBranchId: string; toBranchId: string;
  quantity: number; actor?: string; note?: string; now?: string;
  transferId: string;
}): TransferPlan {
  const qty = Math.floor(Number(input.quantity));
  if (!input.productId) throw new Error("Product is required");
  if (!input.fromBranchId || !input.toBranchId) throw new Error("Both branches are required");
  if (input.fromBranchId === input.toBranchId)
    throw new Error("Source and destination branches must differ");
  if (!Number.isFinite(qty) || qty < 1) throw new Error("Transfer quantity must be at least 1");
  if (!input.fromBranch) throw new Error("Source branch not found");
  if (!input.toBranch) throw new Error("Destination branch not found");
  if (input.fromBranch.active === false) throw new Error("Source branch is inactive");
  if (input.toBranch.active === false) throw new Error("Destination branch is inactive");

  const current = branchStockOf(input.product);
  const fromBefore = current[input.fromBranchId] || 0;
  const toBefore = current[input.toBranchId] || 0;
  if (qty > fromBefore)
    throw new Error(
      `Only ${fromBefore} allocated at ${input.fromBranch.name || "source branch"} — allocate stock there first`);
  const branchStock = {
    ...current,
    [input.fromBranchId]: fromBefore - qty,
    [input.toBranchId]: toBefore + qty,
  };
  const now = input.now || new Date().toISOString();
  const actor = String(input.actor || "system");
  const base = {
    productId: String(input.productId),
    actor, transferId: input.transferId, createdAt: now,
  };
  return {
    branchStock,
    movements: [
      { ...base, type: "transfer_out", delta: -qty, branchId: input.fromBranchId,
        quantityBefore: fromBefore, quantityAfter: fromBefore - qty,
        reason: `Transfer to ${input.toBranch.name || input.toBranchId}` },
      { ...base, type: "transfer_in", delta: qty, branchId: input.toBranchId,
        quantityBefore: toBefore, quantityAfter: toBefore + qty,
        reason: `Transfer from ${input.fromBranch.name || input.fromBranchId}` },
    ],
    transfer: {
      productId: String(input.productId),
      productName: String(input.product?.name || ""),
      fromBranchId: input.fromBranchId,
      fromBranchName: String(input.fromBranch.name || ""),
      toBranchId: input.toBranchId,
      toBranchName: String(input.toBranch.name || ""),
      quantity: qty, status: "completed", actor,
      ...(input.note?.trim() ? { note: input.note.trim().slice(0, 300) } : {}),
      createdAt: now,
    },
  };
}
