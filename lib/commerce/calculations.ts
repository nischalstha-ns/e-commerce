// Commerce calculators (Phase 3). Pure logic: partial cancellation,
// invoice numbering/data, supplier purchases, damage, stock counting and
// inventory valuation. Money is rounded to 2dp at every boundary.
import { round2 } from './paymentLedger';

export interface OrderLine {
  productId: string;
  variantId?: string;
  name?: string;
  price: number;
  quantity: number;
}

// --- Partial cancellation ------------------------------------------------------

export interface PartialCancelResult {
  cancelledLines: Array<OrderLine & { cancelledQuantity: number; lineRefund: number }>;
  remainingLines: OrderLine[];
  cancelledSubtotal: number;
  /** Share of the order discount attributable to cancelled lines. */
  discountClawback: number;
  /** Delivery fee refunded only when the whole order is cancelled. */
  deliveryRefund: number;
  refundTotal: number;
  remainingSubtotal: number;
  remainingTotal: number;
  fullyCancelled: boolean;
}

/**
 * Calculate a partial cancellation. Discount is clawed back in proportion
 * to the cancelled share of the subtotal; the delivery fee is refunded
 * only on a full cancellation (the parcel still travelled otherwise).
 * Throws on unknown lines / quantities beyond what was ordered.
 */
export function calculatePartialCancel(
  order: { items: OrderLine[]; subtotal?: number; discount?: number; deliveryFee?: number; total?: number },
  cancellations: Array<{ productId: string; variantId?: string; quantity: number }>,
): PartialCancelResult {
  const items = order.items || [];
  if (!items.length) throw new Error('Order has no items');
  const subtotal = round2(order.subtotal ??
    items.reduce((s, i) => s + Number(i.price) * Number(i.quantity), 0));
  const discount = round2(order.discount || 0);
  const deliveryFee = round2(order.deliveryFee || 0);

  const cancelQty = new Map<string, number>();
  for (const c of cancellations || []) {
    const qty = Math.floor(Number(c.quantity));
    if (!c.productId || !Number.isFinite(qty) || qty < 1)
      throw new Error('Invalid cancellation line');
    const key = `${c.productId}|${c.variantId || ''}`;
    cancelQty.set(key, (cancelQty.get(key) || 0) + qty);
  }
  if (!cancelQty.size) throw new Error('Nothing to cancel');

  const cancelledLines: PartialCancelResult['cancelledLines'] = [];
  const remainingLines: OrderLine[] = [];
  let cancelledSubtotal = 0;
  const matched = new Set<string>();

  for (const line of items) {
    const key = `${line.productId}|${line.variantId || ''}`;
    const want = cancelQty.get(key) || 0;
    if (want > line.quantity)
      throw new Error(`Cannot cancel ${want} of ${line.productId}; only ${line.quantity} ordered`);
    if (want > 0) {
      matched.add(key);
      const lineRefund = round2(Number(line.price) * want);
      cancelledSubtotal = round2(cancelledSubtotal + lineRefund);
      cancelledLines.push({ ...line, cancelledQuantity: want, lineRefund });
    }
    const remainingQty = line.quantity - want;
    if (remainingQty > 0) remainingLines.push({ ...line, quantity: remainingQty });
  }
  for (const key of cancelQty.keys())
    if (!matched.has(key)) throw new Error(`Cancellation line not in order: ${key}`);

  const fullyCancelled = remainingLines.length === 0;
  const discountClawback = subtotal > 0
    ? round2(discount * (cancelledSubtotal / subtotal)) : 0;
  const deliveryRefund = fullyCancelled ? deliveryFee : 0;
  const refundTotal = round2(cancelledSubtotal - discountClawback + deliveryRefund);
  const remainingSubtotal = round2(subtotal - cancelledSubtotal);
  const remainingTotal = round2(
    remainingSubtotal - (discount - discountClawback) +
    (fullyCancelled ? 0 : deliveryFee),
  );
  return {
    cancelledLines, remainingLines, cancelledSubtotal, discountClawback,
    deliveryRefund, refundTotal, remainingSubtotal, remainingTotal, fullyCancelled,
  };
}

// --- Invoice -------------------------------------------------------------------

/** e.g. buildInvoiceNumber({prefix:'INV', date, sequence:7}) -> INV-20261230-0007 */
export function buildInvoiceNumber(input: {
  prefix?: string;
  date?: Date | string;
  sequence: number;
  pad?: number;
}): string {
  const seq = Math.floor(Number(input.sequence));
  if (!Number.isFinite(seq) || seq < 1) throw new Error('Invoice sequence must be >= 1');
  const d = input.date instanceof Date ? input.date
    : input.date ? new Date(input.date) : new Date();
  if (Number.isNaN(d.getTime())) throw new Error('Invalid invoice date');
  const ymd = [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, '0'),
    String(d.getUTCDate()).padStart(2, '0'),
  ].join('');
  const prefix = String(input.prefix || 'INV').replace(/[^A-Za-z0-9-]/g, '').toUpperCase() || 'INV';
  return `${prefix}-${ymd}-${String(seq).padStart(input.pad ?? 4, '0')}`;
}

export interface InvoiceData {
  invoiceNumber: string;
  issuedAt: string;
  orderId: string;
  seller: { name: string; pan?: string; address?: string };
  buyer: { name: string; phone?: string; email?: string; address?: string };
  lines: Array<{ name: string; quantity: number; unitPrice: number; lineTotal: number }>;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  /** VAT portion already included in prices when vatRate > 0 (Nepal 13%). */
  vatRate: number;
  vatAmount: number;
  taxableAmount: number;
  total: number;
  paymentMethod: string;
  paymentStatus: string;
  currency: string;
}

/**
 * Invoice data builder. NOTE: this is a formatted record only — it is not
 * IRD/CBMS approved e-billing; PAN/VAT registration details come from shop
 * settings supplied by the caller.
 */
export function buildInvoiceData(input: {
  order: Record<string, any>;
  invoiceNumber: string;
  seller: { name: string; pan?: string; address?: string };
  vatRate?: number; // e.g. 0.13; prices treated as VAT-inclusive
  issuedAt?: Date | string;
}): InvoiceData {
  const order = input.order || {};
  const lines = (order.items || []).map((i: any) => ({
    name: String(i.name || i.productId || 'Item'),
    quantity: Math.floor(Number(i.quantity) || 0),
    unitPrice: round2(Number(i.price) || 0),
    lineTotal: round2((Number(i.price) || 0) * (Number(i.quantity) || 0)),
  }));
  const subtotal = round2(order.subtotal ?? lines.reduce((s: number, l: any) => s + l.lineTotal, 0));
  const discount = round2(order.discount || 0);
  const deliveryFee = round2(order.deliveryFee || 0);
  const total = round2(order.total ?? order.totalAmount ?? (subtotal - discount + deliveryFee));
  const vatRate = Number(input.vatRate) || 0;
  const vatAmount = vatRate > 0 ? round2(total - total / (1 + vatRate)) : 0;
  const issuedAt = input.issuedAt instanceof Date
    ? input.issuedAt.toISOString() : input.issuedAt || new Date().toISOString();
  const customer = order.customerInfo || {};
  return {
    invoiceNumber: input.invoiceNumber,
    issuedAt,
    orderId: String(order.id || order.orderId || ''),
    seller: {
      name: String(input.seller?.name || ''),
      ...(input.seller?.pan ? { pan: String(input.seller.pan) } : {}),
      ...(input.seller?.address ? { address: String(input.seller.address) } : {}),
    },
    buyer: {
      name: String(customer.name || ''),
      ...(customer.phone || order.customerPhone
        ? { phone: String(customer.phone || order.customerPhone) } : {}),
      ...(customer.email || order.customerEmail
        ? { email: String(customer.email || order.customerEmail) } : {}),
      ...(customer.address ? { address: String(customer.address) } : {}),
    },
    lines, subtotal, discount, deliveryFee,
    vatRate, vatAmount, taxableAmount: round2(total - vatAmount),
    total,
    paymentMethod: String(order.paymentMethod || ''),
    paymentStatus: String(order.paymentStatus || ''),
    currency: String(order.currency || 'NPR'),
  };
}

// --- Supplier / purchase ---------------------------------------------------------

export interface PurchaseLine {
  productId: string;
  variantId?: string;
  quantity: number;
  unitCost: number;
}

export function purchaseOrderTotals(input: {
  lines: PurchaseLine[];
  shippingCost?: number;
  otherCost?: number;
  taxRate?: number; // applied to goods subtotal
  discount?: number;
}): {
  subtotal: number; taxAmount: number; shippingCost: number;
  otherCost: number; discount: number; total: number; totalUnits: number;
  /** Landed cost per unit (total spread over units), for valuation. */
  landedUnitCost: number;
} {
  const lines = input.lines || [];
  if (!lines.length) throw new Error('Purchase needs at least one line');
  let subtotal = 0;
  let totalUnits = 0;
  for (const l of lines) {
    const qty = Math.floor(Number(l.quantity));
    const cost = Number(l.unitCost);
    if (!l.productId || !Number.isFinite(qty) || qty < 1 || !Number.isFinite(cost) || cost < 0)
      throw new Error('Invalid purchase line');
    subtotal = round2(subtotal + qty * cost);
    totalUnits += qty;
  }
  const taxAmount = round2(subtotal * (Number(input.taxRate) || 0));
  const shippingCost = round2(input.shippingCost || 0);
  const otherCost = round2(input.otherCost || 0);
  const discount = round2(input.discount || 0);
  const total = round2(subtotal + taxAmount + shippingCost + otherCost - discount);
  return {
    subtotal, taxAmount, shippingCost, otherCost, discount, total, totalUnits,
    landedUnitCost: totalUnits ? round2(total / totalUnits) : 0,
  };
}

/** Goods-receipt variance: ordered vs received per line. */
export function receivePurchase(
  ordered: PurchaseLine[],
  received: Array<{ productId: string; variantId?: string; quantity: number }>,
): {
  lines: Array<PurchaseLine & { receivedQuantity: number; variance: number; receivedValue: number }>;
  totalOrdered: number; totalReceived: number; totalVariance: number;
  receivedValue: number; complete: boolean;
} {
  const recv = new Map<string, number>();
  for (const r of received || []) {
    const qty = Math.floor(Number(r.quantity));
    if (!r.productId || !Number.isFinite(qty) || qty < 0)
      throw new Error('Invalid received line');
    const key = `${r.productId}|${r.variantId || ''}`;
    recv.set(key, (recv.get(key) || 0) + qty);
  }
  let totalOrdered = 0, totalReceived = 0, receivedValue = 0;
  const lines = (ordered || []).map((l) => {
    const receivedQuantity = recv.get(`${l.productId}|${l.variantId || ''}`) || 0;
    totalOrdered += l.quantity;
    totalReceived += receivedQuantity;
    const value = round2(receivedQuantity * Number(l.unitCost));
    receivedValue = round2(receivedValue + value);
    return {
      ...l, receivedQuantity,
      variance: receivedQuantity - l.quantity,
      receivedValue: value,
    };
  });
  return {
    lines, totalOrdered, totalReceived,
    totalVariance: totalReceived - totalOrdered,
    receivedValue,
    complete: lines.every((l) => l.variance >= 0),
  };
}

// --- Damage / counting / valuation ------------------------------------------------

export function damagedStockValue(lines: Array<{
  productId: string; quantity: number; unitCost: number;
}>): { totalUnits: number; totalValue: number; lines: Array<{ productId: string; quantity: number; value: number }> } {
  let totalUnits = 0, totalValue = 0;
  const out = (lines || []).map((l) => {
    const quantity = Math.floor(Number(l.quantity));
    if (!l.productId || !Number.isFinite(quantity) || quantity < 1 || Number(l.unitCost) < 0)
      throw new Error('Invalid damaged-stock line');
    const value = round2(quantity * Number(l.unitCost));
    totalUnits += quantity;
    totalValue = round2(totalValue + value);
    return { productId: l.productId, quantity, value };
  });
  return { totalUnits, totalValue, lines: out };
}

/** Physical count vs system stock: variance qty + value at unit cost. */
export function stockCountVariance(lines: Array<{
  productId: string; variantId?: string;
  expected: number; counted: number; unitCost?: number;
}>): {
  lines: Array<{ productId: string; variantId?: string; expected: number; counted: number; variance: number; varianceValue: number }>;
  totalVariance: number; totalVarianceValue: number; accurate: boolean;
} {
  let totalVariance = 0, totalVarianceValue = 0;
  const out = (lines || []).map((l) => {
    const expected = Math.floor(Number(l.expected));
    const counted = Math.floor(Number(l.counted));
    if (!l.productId || !Number.isFinite(expected) || !Number.isFinite(counted) || counted < 0)
      throw new Error('Invalid stock-count line');
    const variance = counted - expected;
    const varianceValue = round2(variance * (Number(l.unitCost) || 0));
    totalVariance += variance;
    totalVarianceValue = round2(totalVarianceValue + varianceValue);
    return {
      productId: l.productId,
      ...(l.variantId ? { variantId: l.variantId } : {}),
      expected, counted, variance, varianceValue,
    };
  });
  return { lines: out, totalVariance, totalVarianceValue, accurate: totalVariance === 0 };
}

/**
 * Inventory valuation. Supports weighted-average cost from cost layers and
 * FIFO layer consumption value for a given on-hand quantity.
 */
export function inventoryValuation(items: Array<{
  productId: string;
  quantity: number;
  unitCost?: number;
  layers?: Array<{ quantity: number; unitCost: number }>; // oldest first
}>): {
  totalValue: number; totalUnits: number;
  lines: Array<{ productId: string; quantity: number; unitCost: number; value: number }>;
} {
  let totalValue = 0, totalUnits = 0;
  const lines = (items || []).map((item) => {
    const quantity = Math.floor(Number(item.quantity));
    if (!item.productId || !Number.isFinite(quantity) || quantity < 0)
      throw new Error('Invalid valuation item');
    let value: number;
    let unitCost: number;
    if (item.layers?.length) {
      // FIFO: value on-hand from the newest layers still in stock.
      let remaining = quantity;
      value = 0;
      for (let i = item.layers.length - 1; i >= 0 && remaining > 0; i--) {
        const take = Math.min(remaining, Math.floor(Number(item.layers[i].quantity) || 0));
        value = round2(value + take * Number(item.layers[i].unitCost));
        remaining -= take;
      }
      unitCost = quantity ? round2(value / quantity) : 0;
    } else {
      unitCost = round2(Number(item.unitCost) || 0);
      value = round2(quantity * unitCost);
    }
    totalValue = round2(totalValue + value);
    totalUnits += quantity;
    return { productId: item.productId, quantity, unitCost, value };
  });
  return { totalValue, totalUnits, lines };
}

/** Weighted-average unit cost after receiving new stock. */
export function weightedAverageCost(
  existing: { quantity: number; unitCost: number },
  received: { quantity: number; unitCost: number },
): number {
  const totalQty = Number(existing.quantity) + Number(received.quantity);
  if (totalQty <= 0) return 0;
  return round2(
    (Number(existing.quantity) * Number(existing.unitCost) +
     Number(received.quantity) * Number(received.unitCost)) / totalQty,
  );
}

/** Reorder point = demand during lead time + safety stock. */
export function reorderPoint(input: {
  avgDailySales: number; leadTimeDays: number; safetyStock?: number;
}): number {
  const demand = Number(input.avgDailySales) * Number(input.leadTimeDays);
  if (!Number.isFinite(demand) || demand < 0) throw new Error('Invalid reorder inputs');
  return Math.ceil(demand + (Number(input.safetyStock) || 0));
}
