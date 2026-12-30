import { auth } from "../firebase";

// Orders are created server-side (/api/orders): price, delivery fee,
// discount, stock and status are decided by the server from Firestore,
// so a shopper cannot set their own total or mark an order paid.
// Guest checkout is allowed (COD / eSewa / FonePay / Khalti QR);
// a signed-in user's token is attached when present.
export async function createOrder({
  items, customerInfo, paymentMethod = "cod", couponCode, paymentReference,
}) {
  if (!items || items.length === 0) throw new Error("Order must have at least one item");
  if (!customerInfo?.name) throw new Error("Customer name is required");
  if (!customerInfo?.phone) throw new Error("Customer phone is required");
  if (!customerInfo?.address) throw new Error("Delivery address is required");
  const token = auth?.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
  const res = await fetch("/api/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      items: items.map((i) => ({
        productId: i.productId || i.id,
        quantity: Math.floor(Number(i.quantity)) || 1,
        ...((i.variantId || i.variantSku) ? { variantId: i.variantId || i.variantSku } : {}),
        ...(i.size ? { size: i.size } : {}),
        ...((i.color || i.colour) ? { color: i.color || i.colour } : {}),
      })),
      customerInfo, paymentMethod,
      ...(couponCode ? { couponCode } : {}),
      ...(paymentReference ? { paymentReference } : {}),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to place order");
  // { success, id, orderId, subtotal, discount, deliveryFee, total,
  //   paymentMethod, paymentStatus, status, trackUrl }
  return data;
}

/** Track a guest/signed-in order by order id + checkout phone. */
export async function trackOrder({ orderId, phone }) {
  const res = await fetch("/api/orders/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId, phone }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Order not found");
  return data.order;
}

/**
 * Create an order from explicit cart items (card checkout flow helper).
 * Prices are re-validated server-side; client totals are ignored.
 * @param {{ userId?: string, items: any[], shippingAddress?: any,
 *   paymentMethod?: string, tenantId?: string | null, couponCode?: string }} params
 */
export async function createOrderFromCart({ userId, items, shippingAddress, paymentMethod = "cod", tenantId = null, couponCode }) {
  if (!items || items.length === 0) throw new Error("Cart is empty");
  const res = await createOrder({
    items,
    couponCode,
    customerInfo: {
      name: `${shippingAddress?.firstName || ""} ${shippingAddress?.lastName || ""}`.trim() || shippingAddress?.name || "",
      email: shippingAddress?.email || "",
      phone: shippingAddress?.phone || "",
      address: [
        shippingAddress?.address, shippingAddress?.city,
        shippingAddress?.district || shippingAddress?.state, shippingAddress?.landmark,
      ].filter(Boolean).join(", "),
      district: shippingAddress?.district || shippingAddress?.state || "",
      city: shippingAddress?.city || "",
      landmark: shippingAddress?.landmark || "",
    },
    paymentMethod,
  });
  return { ...res, tenantId, userId: userId || null };
}
