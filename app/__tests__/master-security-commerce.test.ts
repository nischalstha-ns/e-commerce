// Phase 2 security + Phase 3 core commerce backend — pure-logic tests.
// Live Firebase/Stripe are NOT exercised here (see report: NOT TESTED live).
import {
  assertPermission, can, canAccessAdminPanel, hasPermission,
  hasUserPermission, normalizeRole, PermissionError,
} from '@/lib/auth/permissions';
import {
  MemoryRateLimitStore, UpstashRateLimitStore, FirestoreRateLimitStore,
  rateLimit, setRateLimitStore, rateLimitAsync,
} from '@/lib/security/rateLimit';
import {
  detectImageType, sanitizeFileName, validateImageUpload,
} from '@/lib/security/uploadValidation';
import { actorFromClaims, bearerToken } from '@/lib/security/actor';
import {
  allowedNextStatuses, buildInvoiceData, buildInvoiceNumber,
  buildLedgerEntry, buildStockMovement, calculatePartialCancel,
  canPaymentTransition, canTransition, createReservation,
  damagedStockValue, decideWebhookEvent, deriveIdempotencyKey,
  expireReservation, inventoryValuation, isReservationExpired,
  purchaseOrderTotals, receivePurchase, reconcileLedger,
  releaseReservation, reorderPoint, reservedQuantity, saleMovements,
  sanitizeIdempotencyKey, stockCountVariance, transitionOrder,
  verifyPaymentAgainstOrder, weightedAverageCost, availableToPromise,
} from '@/lib/commerce';

describe('RBAC matrix', () => {
  test('legacy roles map to canonical roles', () => {
    expect(normalizeRole('admin')).toBe('super_admin');
    expect(normalizeRole('shop')).toBe('shop_admin');
    expect(normalizeRole('nonsense')).toBe('customer');
    expect(normalizeRole(null)).toBe('customer');
  });

  test('super_admin wildcard, shop_admin cannot assign roles', () => {
    expect(hasPermission('super_admin', 'users:assign_role')).toBe(true);
    expect(hasPermission('admin', 'finance:export')).toBe(true);
    expect(hasPermission('shop_admin', 'settings:update')).toBe(true);
    expect(hasPermission('shop', 'orders:cancel')).toBe(true);
    expect(hasPermission('shop_admin', 'users:assign_role')).toBe(false);
  });

  test('staff separation of duties', () => {
    // inventory: stock yes, orders/finance/settings no
    expect(can('inventory_staff', 'inventory:adjust')).toBe(true);
    expect(can('inventory_staff', 'media:create')).toBe(true);
    expect(can('inventory_staff', 'orders:update')).toBe(false);
    expect(can('inventory_staff', 'finance:read')).toBe(false);
    expect(can('inventory_staff', 'products:delete')).toBe(false);
    // order staff: fulfilment yes, finance/refund/settings no
    expect(can('order_staff', 'orders:update')).toBe(true);
    expect(can('order_staff', 'payments:refund')).toBe(false);
    expect(can('order_staff', 'settings:update')).toBe(false);
    // finance: ledger/refund yes, order/product writes no
    expect(can('finance_staff', 'finance:export')).toBe(true);
    expect(can('finance_staff', 'payments:refund')).toBe(true);
    expect(can('finance_staff', 'orders:read')).toBe(true);
    expect(can('finance_staff', 'orders:update')).toBe(false);
    expect(can('finance_staff', 'products:update')).toBe(false);
    // manager: operations yes, settings write / refund no
    expect(can('manager', 'orders:cancel')).toBe(true);
    expect(can('manager', 'settings:read')).toBe(true);
    expect(can('manager', 'settings:update')).toBe(false);
    expect(can('manager', 'payments:refund')).toBe(false);
    // customer + unknown fail closed
    expect(can('customer', 'orders:create')).toBe(true);
    expect(can('customer', 'orders:update')).toBe(false);
    expect(can(null, 'products:read')).toBe(false);
    expect(can('manager', 'bogus')).toBe(false);
  });

  test('legacy helpers keep working', () => {
    expect(hasUserPermission('admin', 'products', 'create')).toBe(true);
    expect(hasUserPermission('customer', 'products', 'delete')).toBe(false);
    expect(canAccessAdminPanel('inventory_staff')).toBe(true);
    expect(canAccessAdminPanel('customer')).toBe(false);
    expect(() => assertPermission('customer', 'finance:read'))
      .toThrow(PermissionError);
  });

  test('actorFromClaims prefers doc role, falls back to claim', () => {
    expect(actorFromClaims({ uid: 'u1', role: 'customer', exp: 123 }, 'manager')?.role)
      .toBe('manager');
    expect(actorFromClaims({ uid: 'u1', role: 'finance_staff' })?.role)
      .toBe('finance_staff');
    expect(actorFromClaims({})).toBeNull();
  });

  test('bearerToken reads header then session cookie', () => {
    const req = (headers: Record<string, string>) =>
      ({ headers: new Headers(headers) }) as unknown as Request;
    expect(bearerToken(req({ authorization: 'Bearer abc' }))).toBe('abc');
    expect(bearerToken(req({ cookie: 'a=1; firebase-auth-token=xyz; b=2' }))).toBe('xyz');
    expect(bearerToken(req({}))).toBeNull();
  });
});

describe('rate limit stores', () => {
  test('sync API unchanged semantics', () => {
    const k = 'sync-' + Math.random();
    expect(rateLimit(k, 2, 60000, 1000)).toBe(true);
    expect(rateLimit(k, 2, 60000, 1000)).toBe(true);
    expect(rateLimit(k, 2, 60000, 1000)).toBe(false);
    expect(rateLimit(k, 2, 60000, 1000 + 60001)).toBe(true); // window reset
  });

  test('memory store detailed result', async () => {
    const store = new MemoryRateLimitStore();
    const r1 = await store.hit('k', 1, 60000, 0);
    expect(r1).toMatchObject({ allowed: true, count: 1, remaining: 0, resetAt: 60000 });
    const r2 = await store.hit('k', 1, 60000, 1);
    expect(r2.allowed).toBe(false);
  });

  test('upstash store uses REST pipeline', async () => {
    const calls: any[] = [];
    const fakeFetch = async (url: string, init: any) => {
      calls.push({ url, init });
      return {
        ok: true,
        json: async () => [{ result: 3 }, { result: 1 }, { result: 45000 }],
      };
    };
    const store = new UpstashRateLimitStore('https://redis.example', 'tok', fakeFetch as any);
    const r = await store.hit('orders:1.2.3.4', 10, 60000, 100000);
    expect(r).toMatchObject({ allowed: true, count: 3, resetAt: 145000, store: 'upstash' });
    expect(calls[0].url).toBe('https://redis.example/pipeline');
    expect(JSON.parse(calls[0].init.body)[0]).toEqual(['INCR', 'rl:orders:1.2.3.4']);
  });

  test('firestore store increments transactionally', async () => {
    const docs = new Map<string, any>();
    const fakeDb = {
      collection: () => ({
        doc: (id: string) => ({ id }),
      }),
      runTransaction: async (fn: any) => {
        // single-doc fake: ref id captured via closure below
        await fn({
          get: async (ref: any) => ({
            exists: docs.has(ref.id),
            data: () => docs.get(ref.id),
          }),
          set: (ref: any, data: any) => docs.set(ref.id, data),
          update: (ref: any, data: any) =>
            docs.set(ref.id, { ...docs.get(ref.id), ...data }),
        });
      },
    };
    const store = new FirestoreRateLimitStore(async () => fakeDb);
    expect((await store.hit('k', 1, 60000, 0)).allowed).toBe(true);
    expect((await store.hit('k', 1, 60000, 1)).allowed).toBe(false);
    expect((await store.hit('k', 1, 60000, 60001)).allowed).toBe(true);
  });

  test('rateLimitAsync falls back to memory when store errors', async () => {
    setRateLimitStore({
      name: 'broken',
      hit: async () => { throw new Error('down'); },
    });
    try {
      const k = 'fallback-' + Math.random();
      expect(await rateLimitAsync(k, 1)).toBe(true);
      expect(await rateLimitAsync(k, 1)).toBe(false);
    } finally {
      setRateLimitStore(null);
    }
  });
});

// Minimal image headers with real magic bytes + dimensions.
function pngBytes(width = 2, height = 3): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(b.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return b;
}
function jpegBytes(width = 4, height = 5): Uint8Array {
  // SOI + SOF0 segment
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
  ]);
}

describe('upload validation (magic bytes)', () => {
  test('detects real types, rejects scripts/svg/text', () => {
    expect(detectImageType(pngBytes())).toBe('png');
    expect(detectImageType(jpegBytes())).toBe('jpeg');
    expect(detectImageType(new Uint8Array(Buffer.from('<svg onload=alert(1)>      ')))).toBeNull();
    expect(detectImageType(new Uint8Array(Buffer.from('<?php system($_GET[1]); ?>')))).toBeNull();
    const webp = new Uint8Array(30);
    webp.set(new Uint8Array(Buffer.from('RIFF')), 0);
    webp.set(new Uint8Array(Buffer.from('WEBP')), 8);
    expect(detectImageType(webp)).toBe('webp');
    const avif = new Uint8Array(32);
    avif.set(new Uint8Array(Buffer.from('ftyp')), 4);
    avif.set(new Uint8Array(Buffer.from('avif')), 8);
    expect(detectImageType(avif)).toBe('avif');
  });

  test('declared-type spoofing is rejected, dimensions parsed', () => {
    const ok = validateImageUpload({
      bytes: pngBytes(640, 480), declaredType: 'image/png', fileName: 'My Photo!.PNG',
    });
    expect(ok).toMatchObject({ ok: true, kind: 'png', width: 640, height: 480, safeName: 'my-photo.png' });

    const spoof = validateImageUpload({
      bytes: pngBytes(), declaredType: 'image/jpeg', fileName: 'x.jpg',
    });
    expect(spoof.ok).toBe(false);

    const huge = validateImageUpload({ bytes: pngBytes(9000, 10), declaredType: 'image/png' });
    expect(huge.ok).toBe(false);

    const bomb = validateImageUpload({
      bytes: jpegBytes(7000, 7000), declaredType: 'image/jpeg',
    });
    expect(bomb.ok).toBe(false); // pixel cap

    const oversize = validateImageUpload({
      bytes: pngBytes(), declaredType: 'image/png', maxBytes: 10,
    });
    expect(oversize.ok).toBe(false);
  });

  test('file name sanitisation strips paths and junk', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('a/b\\c d@e#.jpg')).toBe('c-d-e');
    expect(sanitizeFileName('')).toBe('image');
    expect(sanitizeFileName('...')).toBe('image');
  });
});

describe('order state machine', () => {
  test('legal and illegal transitions', () => {
    expect(canTransition('pending', 'accepted')).toBe(true);
    expect(canTransition('pending', 'delivered')).toBe(false);
    expect(canTransition('shipped', 'cancelled')).toBe(false);
    expect(canTransition('cancelled', 'pending')).toBe(false);
    expect(canTransition('pending', 'pending')).toBe(true); // idempotent no-op
    expect(allowedNextStatuses('processing')).toEqual(['shipped', 'cancelled']);
    expect(canPaymentTransition('pending_verification', 'paid')).toBe(true);
    expect(canPaymentTransition('paid', 'pending')).toBe(false);
  });

  test('transitionOrder appends auditable history, throws on illegal', () => {
    const order = { id: 'o1', status: 'pending', statusHistory: [] as any[] };
    const next = transitionOrder(order, 'accepted', { actor: 'u9', now: '2026-12-30T00:00:00.000Z' });
    expect(next.status).toBe('accepted');
    expect(next.statusHistory).toEqual([
      { from: 'pending', to: 'accepted', at: '2026-12-30T00:00:00.000Z', actor: 'u9' },
    ]);
    expect(order.status).toBe('pending'); // original untouched
    expect(() => transitionOrder(next, 'delivered')).toThrow(/Invalid order transition/);
  });
});

describe('stock reservations + movements', () => {
  const lines = [{ productId: 'p1', quantity: 2 }, { productId: 'p2', variantId: 'v1', quantity: 1 }];

  test('create / expire / release lifecycle', () => {
    const r = createReservation({ id: 'r1', orderId: 'o1', lines, ttlMs: 60000, now: 0 });
    expect(r).toMatchObject({ status: 'active', expiresAt: new Date(60000).toISOString() });
    expect(isReservationExpired(r, 59999)).toBe(false);
    expect(isReservationExpired(r, 60000)).toBe(true);
    expect(expireReservation(r, 1000).status).toBe('active');
    expect(expireReservation(r, 60000).status).toBe('expired');
    const released = releaseReservation(r, 'cancelled', 1000);
    expect(released.status).toBe('released');
    expect(releaseReservation(released).status).toBe('released'); // idempotent
    expect(() => createReservation({ id: 'x', lines: [] })).toThrow();
    expect(() => createReservation({ id: 'x', lines: [{ productId: 'p', quantity: 0 }] })).toThrow();
  });

  test('available-to-promise subtracts active reservations only', () => {
    const active = createReservation({ id: 'r1', lines, ttlMs: 60000, now: 0 });
    const expired = createReservation({ id: 'r2', lines, ttlMs: 1000, now: 0 });
    expect(reservedQuantity([active, expired], 'p1', undefined, 2000)).toBe(2);
    expect(availableToPromise(5, [active], 'p1', undefined, 2000)).toBe(3);
    expect(availableToPromise(1, [active], 'p1', undefined, 2000)).toBe(0);
  });

  test('movement builder validates before/after, sale movements signed', () => {
    const m = buildStockMovement({
      productId: 'p1', type: 'damage', delta: -3, quantityBefore: 10,
      reason: 'water damage', actor: 'u1', now: 0,
    });
    expect(m).toMatchObject({ quantityBefore: 10, quantityAfter: 7, delta: -3 });
    expect(() => buildStockMovement({
      productId: 'p1', type: 'sale', delta: -11, quantityBefore: 10,
    })).toThrow(/negative/);
    const sales = saleMovements('o1', lines, 'system', 0);
    expect(sales.map((s) => s.delta)).toEqual([-2, -1]);
    expect(sales[0]).toMatchObject({ type: 'sale', orderId: 'o1' });
  });
});

describe('payment ledger + idempotency + webhook replay', () => {
  test('ledger entries signed, reconcile detects duplicates', () => {
    const pay = buildLedgerEntry({
      type: 'payment', orderId: 'o1', amount: 1500.5, method: 'stripe',
      providerRef: 'pi_1', now: '2026-12-30T00:00:00.000Z',
    });
    expect(pay).toMatchObject({ amountMinor: 150050, amount: 1500.5, currency: 'NPR' });
    const refund = buildLedgerEntry({
      type: 'partial_refund', orderId: 'o1', amount: 500, method: 'stripe',
      providerRef: 're_1',
    });
    expect(refund.amountMinor).toBe(-50000);
    const rec = reconcileLedger([pay, refund, pay]);
    expect(rec.balance).toBe(2501); // 1500.5 - 500 + 1500.5 (duplicate counted, flagged)
    expect(rec.duplicateKeys).toEqual([pay.idempotencyKey]);
    expect(() => buildLedgerEntry({ type: 'payment', amount: 0, method: 'stripe' })).toThrow();
  });

  test('idempotency keys deterministic, scoped, sanitised', () => {
    const a = deriveIdempotencyKey({ scope: 'order', actor: 'u1', clientKey: 'abc-123' });
    const b = deriveIdempotencyKey({ scope: 'order', actor: 'u1', clientKey: 'abc-123' });
    const c = deriveIdempotencyKey({ scope: 'order', actor: 'u2', clientKey: 'abc-123' });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(sanitizeIdempotencyKey('ok_key-1.2:3')).toBe('ok_key-1.2:3');
    expect(sanitizeIdempotencyKey('bad key!')).toBeNull();
    expect(sanitizeIdempotencyKey('x'.repeat(201))).toBeNull();
  });

  test('verifyPaymentAgainstOrder amount/owner/currency', () => {
    const order = { total: 1000, userId: 'u1', currency: 'NPR' };
    expect(verifyPaymentAgainstOrder({
      order, amountMinor: 100000, providerUserId: 'u1', currency: 'npr',
    }).ok).toBe(true);
    expect(verifyPaymentAgainstOrder({ order, amountMinor: 99900 }).ok).toBe(false);
    expect(verifyPaymentAgainstOrder({
      order, amountMinor: 100000, providerUserId: 'u2',
    }).reason).toBe('owner mismatch');
    expect(verifyPaymentAgainstOrder({
      order, amountMinor: 50000, expectedAmountMinor: 50000,
    }).ok).toBe(true);
    expect(verifyPaymentAgainstOrder({ order: null, amountMinor: 1 }).ok).toBe(false);
  });

  test('webhook replay decisions', () => {
    const base = { eventId: 'evt_1', type: 'checkout.session.completed', attempts: 1 };
    expect(decideWebhookEvent(null).action).toBe('process');
    expect(decideWebhookEvent({
      ...base, status: 'processed', claimedAt: new Date(0).toISOString(),
    }).action).toBe('duplicate');
    expect(decideWebhookEvent({
      ...base, status: 'failed', claimedAt: new Date(0).toISOString(),
    }).action).toBe('process');
    expect(decideWebhookEvent({
      ...base, status: 'processing', claimedAt: new Date(100000).toISOString(),
    }, { now: 100000 + 60000 }).action).toBe('in_progress');
    expect(decideWebhookEvent({
      ...base, status: 'processing', claimedAt: new Date(0).toISOString(),
    }, { now: 11 * 60 * 1000 }).action).toBe('process'); // stale reclaim
  });
});

describe('commerce calculators', () => {
  const order = {
    items: [
      { productId: 'p1', name: 'Shoes', price: 1000, quantity: 2 },
      { productId: 'p2', name: 'Cap', price: 500, quantity: 1 },
    ],
    subtotal: 2500, discount: 250, deliveryFee: 100, total: 2350,
  };

  test('partial cancel prorates discount, keeps delivery fee', () => {
    const r = calculatePartialCancel(order, [{ productId: 'p1', quantity: 1 }]);
    expect(r.cancelledSubtotal).toBe(1000);
    expect(r.discountClawback).toBe(100); // 250 * 1000/2500
    expect(r.deliveryRefund).toBe(0);
    expect(r.refundTotal).toBe(900);
    expect(r.remainingTotal).toBe(1450);
    expect(r.fullyCancelled).toBe(false);
    expect(r.remainingLines).toHaveLength(2);
  });

  test('full cancel refunds delivery too; over-cancel throws', () => {
    const r = calculatePartialCancel(order, [
      { productId: 'p1', quantity: 2 }, { productId: 'p2', quantity: 1 },
    ]);
    expect(r.fullyCancelled).toBe(true);
    expect(r.refundTotal).toBe(2350);
    expect(r.remainingTotal).toBe(0);
    expect(() => calculatePartialCancel(order, [{ productId: 'p1', quantity: 3 }])).toThrow();
    expect(() => calculatePartialCancel(order, [{ productId: 'nope', quantity: 1 }])).toThrow();
  });

  test('invoice number + data with VAT-inclusive split', () => {
    expect(buildInvoiceNumber({
      prefix: 'inv', date: '2026-12-30T00:00:00Z', sequence: 7,
    })).toBe('INV-20261230-0007');
    const inv = buildInvoiceData({
      order: { ...order, id: 'o1', paymentMethod: 'cod', paymentStatus: 'paid',
        customerInfo: { name: 'A', phone: '98XXXXXXXX' } },
      invoiceNumber: 'INV-20261230-0007',
      seller: { name: 'Shop', pan: '123456789' },
      vatRate: 0.13,
      issuedAt: '2026-12-30T00:00:00.000Z',
    });
    expect(inv.total).toBe(2350);
    expect(inv.vatAmount).toBe(270.35);
    expect(inv.taxableAmount).toBe(2079.65);
    expect(inv.lines[0]).toMatchObject({ name: 'Shoes', lineTotal: 2000 });
    expect(inv.seller.pan).toBe('123456789');
  });

  test('purchase totals, receiving variance, landed cost', () => {
    const totals = purchaseOrderTotals({
      lines: [
        { productId: 'p1', quantity: 10, unitCost: 800 },
        { productId: 'p2', quantity: 5, unitCost: 400 },
      ],
      shippingCost: 500, taxRate: 0.13, discount: 300,
    });
    expect(totals.subtotal).toBe(10000);
    expect(totals.taxAmount).toBe(1300);
    expect(totals.total).toBe(11500);
    expect(totals.totalUnits).toBe(15);

    const received = receivePurchase(
      [{ productId: 'p1', quantity: 10, unitCost: 800 },
       { productId: 'p2', quantity: 5, unitCost: 400 }],
      [{ productId: 'p1', quantity: 9 }, { productId: 'p2', quantity: 5 }],
    );
    expect(received.totalVariance).toBe(-1);
    expect(received.complete).toBe(false);
    expect(received.receivedValue).toBe(9200);
  });

  test('damage, counting, valuation, weighted average, reorder', () => {
    expect(damagedStockValue([
      { productId: 'p1', quantity: 2, unitCost: 800 },
    ])).toMatchObject({ totalUnits: 2, totalValue: 1600 });

    const count = stockCountVariance([
      { productId: 'p1', expected: 10, counted: 8, unitCost: 800 },
      { productId: 'p2', expected: 5, counted: 5, unitCost: 400 },
    ]);
    expect(count.totalVariance).toBe(-2);
    expect(count.totalVarianceValue).toBe(-1600);
    expect(count.accurate).toBe(false);

    const valuation = inventoryValuation([
      { productId: 'p1', quantity: 10, unitCost: 800 },
      // FIFO layers oldest-first: 6 on hand = 5 @ 500 (newest) + 1 @ 400
      { productId: 'p2', quantity: 6, layers: [
        { quantity: 4, unitCost: 400 }, { quantity: 5, unitCost: 500 },
      ] },
    ]);
    expect(valuation.totalValue).toBe(8000 + 2900);
    expect(valuation.totalUnits).toBe(16);

    expect(weightedAverageCost(
      { quantity: 10, unitCost: 800 }, { quantity: 10, unitCost: 1000 },
    )).toBe(900);
    expect(reorderPoint({ avgDailySales: 3, leadTimeDays: 4, safetyStock: 5 })).toBe(17);
  });
});
