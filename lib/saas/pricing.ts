// Server-side pricing: client price/name ignored, re-read from Firestore.
export async function priceItems(db: any, items: any[]) {
  if (!Array.isArray(items) || items.length === 0) throw new Error("No items provided");
  if (items.length > 50) throw new Error("Too many items");
  const priced: any[] = [];
  for (const raw of items) {
    const productId = String(raw?.productId || raw?.id || "").trim();
    const quantity = Math.floor(Number(raw?.quantity));
    if (!productId || !Number.isFinite(quantity) || quantity < 1 || quantity > 99)
      throw new Error("Invalid item in cart");
    const snap = await db.collection("products").doc(productId).get();
    if (!snap.exists) throw new Error("A product in your cart is no longer available");
    const p = snap.data()!;
    if (p.status && p.status !== "active") throw new Error(`Product "${p.name || productId}" is not available`);
    const price = Number(p.price), sale = Number(p.salePrice);
    const unit = Number.isFinite(sale) && sale > 0 && sale < price ? sale : price;
    if (!Number.isFinite(unit) || unit <= 0) throw new Error("A product in your cart has an invalid price");
    priced.push({ productId, name: String(p.name || "Product"), price: unit, quantity,
      ...(p.imageURL || p.imageURLs?.[0] ? { imageURL: String(p.imageURL || p.imageURLs[0]) } : {}) });
  }
  const total = priced.reduce((s, i) => s + i.price * i.quantity, 0);
  return { pricedItems: priced, total: Math.round(total * 100) / 100 };
}
