// Coupons: Firestore `coupons/{CODE}` (doc id = upper-case code) or an
// auto-id doc with a `code` field. Fields understood:
//   code, type: "percent"|"percentage"|"fixed"|"amount",
//   value | discountValue | percent | amount, minSubtotal | minOrder,
//   maxDiscount, active | enabled | status:"active",
//   startsAt, expiresAt (ISO string | epoch ms | Firestore Timestamp),
//   usageLimit, usedCount
// evaluateCoupon is pure/unit-tested; validateCoupon reads Firestore.

export interface CouponResult {
  valid: boolean;
  code: string;
  discount: number;
  reason?: string;
}

export function normalizeCouponCode(raw: any): string {
  return String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 40);
}

function toTime(v: any): number | null {
  if (v == null) return null;
  if (typeof v === "object" && typeof v.toDate === "function") return v.toDate().getTime();
  if (typeof v === "object" && Number.isFinite(v.seconds)) return v.seconds * 1000;
  const t = typeof v === "number" ? v : Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

export function evaluateCoupon(coupon: any, subtotal: number, now = Date.now()): CouponResult {
  const code = normalizeCouponCode(coupon?.code);
  const fail = (reason: string): CouponResult => ({ valid: false, code, discount: 0, reason });
  if (!coupon || typeof coupon !== "object") return fail("Coupon not found");
  const sub = Number(subtotal);
  if (!Number.isFinite(sub) || sub <= 0) return fail("Cart is empty");
  const active =
    coupon.active !== false &&
    coupon.enabled !== false &&
    (!coupon.status || String(coupon.status).toLowerCase() === "active");
  if (!active) return fail("This coupon is not active");
  const starts = toTime(coupon.startsAt ?? coupon.validFrom);
  if (starts != null && now < starts) return fail("This coupon is not valid yet");
  const expires = toTime(coupon.expiresAt ?? coupon.validUntil ?? coupon.expiryDate);
  if (expires != null && now > expires) return fail("This coupon has expired");
  const limit = Number(coupon.usageLimit ?? coupon.maxUses);
  const used = Number(coupon.usedCount ?? coupon.timesUsed ?? 0);
  if (Number.isFinite(limit) && limit > 0 && used >= limit)
    return fail("This coupon has reached its usage limit");
  const min = Number(coupon.minSubtotal ?? coupon.minOrder ?? coupon.minimumAmount ?? 0);
  if (Number.isFinite(min) && min > 0 && sub < min)
    return fail(`This coupon needs a minimum order of Rs. ${min}`);

  const type = String(coupon.type || coupon.discountType || "percent").toLowerCase();
  const value = Number(coupon.value ?? coupon.discountValue ?? coupon.percent ?? coupon.amount);
  if (!Number.isFinite(value) || value <= 0) return fail("This coupon is not valid");
  let discount: number;
  if (type === "percent" || type === "percentage") {
    if (value > 100) return fail("This coupon is not valid");
    discount = (sub * value) / 100;
    const cap = Number(coupon.maxDiscount);
    if (Number.isFinite(cap) && cap > 0) discount = Math.min(discount, cap);
  } else if (type === "fixed" || type === "amount" || type === "flat") {
    discount = value;
  } else {
    return fail("This coupon is not valid");
  }
  discount = Math.min(Math.round(discount * 100) / 100, sub);
  if (discount <= 0) return fail("This coupon gives no discount");
  return { valid: true, code, discount };
}

/** Look a coupon up by code (doc-id first, then `code` field query). */
export async function findCoupon(db: any, rawCode: any): Promise<{ ref: any; data: any } | null> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return null;
  const byId = await db.collection("coupons").doc(code).get();
  if (byId.exists) return { ref: byId.ref, data: { code, ...byId.data() } };
  const q = await db.collection("coupons").where("code", "==", code).limit(1).get();
  if (!q.empty) return { ref: q.docs[0].ref, data: { code, ...q.docs[0].data() } };
  // Codes are sometimes stored lower-case in the field.
  const q2 = await db.collection("coupons").where("code", "==", code.toLowerCase()).limit(1).get();
  if (!q2.empty) return { ref: q2.docs[0].ref, data: { code, ...q2.docs[0].data() } };
  return null;
}

export async function validateCoupon(
  db: any,
  rawCode: any,
  subtotal: number
): Promise<CouponResult & { ref?: any }> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return { valid: false, code, discount: 0, reason: "Enter a coupon code" };
  const found = await findCoupon(db, code);
  if (!found) return { valid: false, code, discount: 0, reason: "Coupon not found" };
  return { ...evaluateCoupon(found.data, subtotal), ref: found.ref };
}
