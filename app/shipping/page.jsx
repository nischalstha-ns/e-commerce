"use client";

import Link from "next/link";
import StorefrontInfoPage, { InfoSection } from "../components/StorefrontInfoPage.jsx";
import { formatRs, useShopSettings } from "@/lib/storefront";

export default function ShippingPage() {
  const { settings } = useShopSettings();
  return (
    <StorefrontInfoPage
      cmsSlug="shipping"
      title="Shipping & Delivery"
      intro="We deliver to the district, city/area and landmark you give at checkout, and confirm every order by phone before dispatch."
    >
      <InfoSection title="Delivery charge">
        <p>
          {settings.deliveryFee > 0 ? (
            <>
              Standard delivery is <strong>{formatRs(settings.deliveryFee)}</strong>
              {settings.freeDeliveryThreshold > 0 && (
                <>
                  {" "}— <strong>free</strong> on orders above{" "}
                  <strong>{formatRs(settings.freeDeliveryThreshold)}</strong>
                </>
              )}
              .
            </>
          ) : (
            <>Delivery is currently <strong>free</strong>.</>
          )}{" "}
          Your cart shows a progress bar toward free delivery when a threshold is set, and the
          final charge is shown before you place the order.
        </p>
      </InfoSection>
      <InfoSection title="Address that works">
        <ul className="list-disc list-inside space-y-2">
          <li>Use a Nepal mobile number you actually answer — the shop calls to confirm.</li>
          <li>Give district + city/area + a clear landmark (near a school, chowk, shop...).</li>
          <li>Add any timing note in the order note at checkout.</li>
        </ul>
      </InfoSection>
      <InfoSection title="Payment on delivery">
        <p>
          Cash on Delivery is available. You can also pay ahead with eSewa, FonePay or Khalti QR
          at checkout; the shop verifies QR payments before dispatch.
        </p>
      </InfoSection>
      <InfoSection title="Track your order">
        <p>
          Use the{" "}
          <Link className="text-blue-600 hover:underline" href="/track-order">
            Track Order
          </Link>{" "}
          page with your order number and mobile number.
        </p>
      </InfoSection>
    </StorefrontInfoPage>
  );
}
