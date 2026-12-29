import { auth } from "../firebase";

// Orders are created server-side (/api/orders): price and status are decided
// by the server from Firestore product data, so a shopper cannot set their
// own total or mark an order paid. Client-supplied total is ignored.
export async function createOrder({ items, customerInfo, paymentMethod = "cash" }) {
  if (!items || items.length === 0) throw new Error("Order must have at least one item");
  if (!customerInfo?.name) throw new Error("Customer name is required");
  if (!customerInfo?.phone) throw new Error("Customer phone is required");
  if (!customerInfo?.address) throw new Error("Delivery address is required");
  const token = auth?.currentUser ? await auth.currentUser.getIdToken() : null;
  if (!token) throw new Error("Please sign in to place an order");
  const res = await fetch("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      items: items.map((i) => ({ productId: i.productId || i.id, quantity: Math.floor(Number(i.quantity)) || 1 })),
      customerInfo, paymentMethod,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Failed to place order");
  return { success: true, id: data.id, total: data.total };
}

/**
 * Create an order from explicit cart items (used by the card checkout flow).
 * Prices are validated by the caller; for Stripe payments the charge itself
 * is created server-side in /api/checkout.
 */
/**
 * @param {{ userId: string, items: any[], shippingAddress?: any, paymentMethod?: string, tenantId?: string | null }} params
 */
export async function createOrderFromCart({ userId, items, shippingAddress, paymentMethod = "card", tenantId = null }) {
  if (!db) throw new Error("Firebase not initialized");
  if (!userId) throw new Error("User ID is required");
  if (!items || items.length === 0) throw new Error("Cart is empty");

  return createOrder({
    userId,
    items: items.map((item) => ({
      productId: item.productId || item.id,
      name: item.name,
      price: Number(item.price) || 0,
      salePrice: item.salePrice ? Number(item.salePrice) : null,
      quantity: Math.floor(Number(item.quantity)) || 1,
      imageURL: item.imageURL || null,
    })),
    total: items.reduce(
      (s, i) => s + (Number(i.price) || 0) * (Math.floor(Number(i.quantity)) || 0),
      0
    ),
    customerInfo: {
      name: `${shippingAddress?.firstName || ""} ${shippingAddress?.lastName || ""}`.trim(),
      email: shippingAddress?.email || "",
      phone: shippingAddress?.phone || "",
      address: [
        shippingAddress?.address,
        shippingAddress?.city,
        shippingAddress?.state,
        shippingAddress?.zip,
        shippingAddress?.country,
      ]
        .filter(Boolean)
        .join(", "),
    },
    paymentMethod,
  }).then((res) => ({ ...res, tenantId }));
}
