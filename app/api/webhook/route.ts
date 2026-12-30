import { NextRequest, NextResponse } from "next/server";
import { constructWebhookEvent } from "@/lib/saas/stripe-real";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { decrementStockForOrder } from "@/lib/saas/pricing";
import {
  buildLedgerEntry, canTransition, consumeReservation, decideWebhookEvent,
  deriveIdempotencyKey, isValidWebhookEventId, saleMovements, transitionOrder,
  verifyPaymentAgainstOrder,
} from "@/lib/commerce";

export async function POST(request: NextRequest) {
  const payload = await request.text();
  if (payload.length > 1024 * 1024)
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  let event;
  try {
    event = await constructWebhookEvent(payload, signature);
  } catch (err: any) {
    console.error("Webhook signature verification failed:", err.message);
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  }

  // NOTE: webhooks run with no signed-in user, so the client Firestore SDK
  // can never satisfy the security rules here. All writes use the Admin SDK.
  let db;
  try {
    db = await getAdminDb();
  } catch (err: any) {
    console.error("Webhook: Firebase Admin not configured:", err.message);
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 });
  }

  const now = new Date().toISOString();

  // Replay guard: claim the event id first. A redelivery of a processed
  // event is acked without reprocessing; a failed/stale claim is retried.
  const eventId = isValidWebhookEventId(event.id) ? String(event.id) : null;
  const claimRef = eventId ? db.collection("webhookEvents").doc(eventId) : null;
  if (claimRef) {
    try {
      await claimRef.create({
        eventId, type: event.type, status: "processing",
        claimedAt: now, attempts: 1,
      });
    } catch {
      const existing = await claimRef.get().then((snap: any) =>
        snap.exists ? snap.data() : null).catch(() => null);
      const decision = decideWebhookEvent(existing);
      if (decision.action === "duplicate")
        return NextResponse.json({ received: true, duplicate: true });
      if (decision.action === "in_progress")
        return NextResponse.json({ error: "Event already processing" }, { status: 409 });
      await claimRef.update({
        status: "processing", claimedAt: now,
        attempts: Number(existing?.attempts || 0) + 1,
      }).catch(() => {});
    }
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as any;
        const { userId, orderId } = session.metadata || {};

        if (orderId) {
          // Verify ownership + amount before marking paid (metadata is
          // server-set at checkout, but never trust it blindly).
          const orderRef = db.collection("orders").doc(orderId);
          const orderSnap = await orderRef.get();
          const order = orderSnap.exists ? orderSnap.data() : null;
          const expected = Number(session.metadata?.expectedAmount);
          const verification = verifyPaymentAgainstOrder({
            order: order ?? null,
            amountMinor: Number(session.amount_total),
            expectedAmountMinor: Number.isFinite(expected) && expected > 0 ? expected : null,
            providerUserId: userId || null,
            currency: session.currency || null,
          });
          if (order && session.payment_status === "paid" && verification.ok) {
            const alreadyPaid = order.paymentStatus === "paid";
            // Never resurrect a cancelled/refunded order: record the
            // payment and flag it for staff instead.
            const canAccept = canTransition(order.status, "accepted");
            const transitioned = canAccept
              ? transitionOrder(order, "accepted", { actor: "webhook:stripe", now })
              : order;
            await orderRef.update({
              paymentStatus: "paid",
              paymentIntentId: session.payment_intent,
              stripeSessionId: session.id,
              status: transitioned.status,
              statusHistory: transitioned.statusHistory || order.statusHistory || [],
              ...(order.stockReservation?.status === "active"
                ? { stockReservation: consumeReservation(order.stockReservation, now) }
                : {}),
              ...(canAccept ? {} : { needsReview: "paid after order left pending/accepted" }),
              updatedAt: now,
            });
            // Append-only payment ledger, keyed by provider reference so a
            // replayed webhook can never double-post.
            const ledgerEntry = buildLedgerEntry({
              type: "payment",
              orderId,
              amount: Number(session.amount_total) / 100,
              currency: session.currency || order.currency || "NPR",
              method: "stripe",
              providerRef: String(session.payment_intent || session.id),
              actor: "webhook:stripe",
              idempotencyKey: deriveIdempotencyKey({
                scope: "ledger",
                fallbackParts: ["stripe", session.payment_intent || session.id, orderId],
              }),
              now,
            });
            await db.collection("paymentLedger").doc(ledgerEntry.idempotencyKey)
              .create(ledgerEntry).catch(() => {}); // exists = already posted
            // Stock was only checked (not held) at checkout; decrement
            // once now that payment is verified. Idempotent on retries.
            const decremented = await decrementStockForOrder(db, orderRef, order);
            if (decremented && !alreadyPaid && !order.stockDecremented) {
              try {
                const batch = db.batch();
                for (const movement of saleMovements(orderId, order.items || [], "webhook:stripe", now))
                  batch.set(db.collection("stockMovements").doc(), movement);
                await batch.commit();
              } catch (e: any) {
                console.error("stockMovements write failed for order", orderId, e?.message || e);
              }
            }
            if (!alreadyPaid && order.couponCode && !order.couponCounted) {
              const couponRef = db.collection("coupons").doc(String(order.couponCode).toUpperCase());
              const couponSnap = await couponRef.get();
              if (couponSnap.exists) {
                await couponRef.update({
                  usedCount: Number(couponSnap.data()?.usedCount || 0) + 1,
                  updatedAt: now,
                });
                await orderRef.update({ couponCounted: true });
              }
            }
          } else {
            console.error("Webhook: order/amount verification failed",
              { orderId, reason: verification.reason || session.payment_status });
          }
        } else if (session.metadata?.tenantId) {
          // SaaS subscription checkout: activate the tenant's paid plan.
          // (Previously this fell through to creating a bogus paid order.)
          // Only when Stripe says paid and the session customer matches
          // the tenant's Stripe customer (when one is recorded).
          const tenantRef = db.collection("tenants").doc(String(session.metadata.tenantId));
          const tenantSnap = await tenantRef.get();
          const tenant = tenantSnap.exists ? tenantSnap.data() : null;
          const plan = String(session.metadata.plan || "");
          const customerOk = !tenant?.stripeCustomerId ||
            String(session.customer || "") === String(tenant.stripeCustomerId);
          if (tenant && session.payment_status === "paid" && customerOk &&
              ["basic", "pro", "enterprise"].includes(plan)) {
            await tenantRef.update({
              plan, status: "active", subscriptionStatus: "active",
              ...(session.subscription ? { stripeSubscriptionId: String(session.subscription), subscriptionId: String(session.subscription) } : {}),
              ...(session.customer ? { stripeCustomerId: String(session.customer) } : {}),
              updatedAt: now,
            });
          } else {
            console.error("Webhook: subscription checkout not activated",
              { tenantId: session.metadata.tenantId, payment: session.payment_status });
          }
        }
        // Sessions with neither orderId nor tenantId are ignored: never
        // invent a paid order from metadata alone.

        if (userId) {
          await db
            .collection("users")
            .doc(userId)
            .collection("notifications")
            .add({
              type: "order_confirmed",
              title: "Order Confirmed",
              message: "Your payment was successful. Your order is being processed.",
              read: false,
              createdAt: now,
            });
        }
        break;
      }

      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object as any;
        const orderId = paymentIntent.metadata?.orderId;
        if (orderId) {
          const ref = db.collection("orders").doc(orderId);
          const snap = await ref.get();
          if (snap.exists && snap.data()?.paymentStatus !== "paid") await ref.update({
            paymentStatus: "failed",
            updatedAt: now,
          });
        }
        break;
      }

      case "customer.subscription.updated": {
        const subscription = event.data.object as any;
        const tenantId = subscription.metadata?.tenantId;
        if (tenantId) {
          const ref = db.collection("tenants").doc(String(tenantId));
          const snap = await ref.get();
          const tenant = snap.exists ? snap.data() : null;
          const matches = tenant && (
            String(tenant.stripeCustomerId || "") === String(subscription.customer || "") ||
            String(tenant.stripeSubscriptionId || tenant.subscriptionId || "") === String(subscription.id || ""));
          if (matches) {
            const plan = String(subscription.metadata?.plan || "");
            const active = ["active", "trialing"].includes(subscription.status);
            await ref.update({
              subscriptionStatus: subscription.status,
              subscriptionId: subscription.id,
              stripeSubscriptionId: subscription.id,
              ...(active && ["basic", "pro", "enterprise"].includes(plan)
                ? { plan, status: "active" } : {}),
              ...(Number.isFinite(subscription.current_period_end) ? {
                currentPeriodEnd: new Date(subscription.current_period_end * 1000).toISOString(),
              } : {}),
              updatedAt: now,
            });
          }
        }
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as any;
        const tenantId = subscription.metadata?.tenantId;
        if (tenantId) {
          const ref = db.collection("tenants").doc(String(tenantId));
          const snap = await ref.get();
          const tenant = snap.exists ? snap.data() : null;
          const matches = tenant && (
            String(tenant.stripeCustomerId || "") === String(subscription.customer || "") ||
            String(tenant.stripeSubscriptionId || tenant.subscriptionId || "") === String(subscription.id || ""));
          if (matches) await ref.update({
            subscriptionStatus: "cancelled",
            plan: "free",
            status: "cancelled",
            updatedAt: now,
          });
        }
        break;
      }

      default:
        break;
    }
  } catch (err: any) {
    console.error(`Error handling webhook event ${event.type}:`, err.message);
    // Mark failed so Stripe's retry is reprocessed, not treated as duplicate.
    if (claimRef) await claimRef.update({ status: "failed", failedAt: now }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }

  if (claimRef)
    await claimRef.update({ status: "processed", processedAt: now }).catch(() => {});
  return NextResponse.json({ received: true });
}
