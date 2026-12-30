import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { getShopSettings, DEFAULT_SHOP_SETTINGS } from "@/lib/shop/settings";

// Public shop settings for checkout: delivery fee/threshold, QR images,
// wallet numbers, enabled payment methods. No secrets in this doc.
export async function GET() {
  try {
    const settings = await getShopSettings(await getAdminDb());
    return NextResponse.json({ success: true, settings });
  } catch {
    return NextResponse.json({ success: true, settings: DEFAULT_SHOP_SETTINGS });
  }
}
