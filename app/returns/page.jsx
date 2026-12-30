"use client";

import Link from "next/link";
import StorefrontInfoPage, { InfoSection } from "../components/StorefrontInfoPage.jsx";
import { useShopSettings, whatsappLink } from "@/lib/storefront";
import { useModules } from "@/lib/cms/useStorefrontCms";

export default function ReturnsPage() {
  const { settings } = useShopSettings();
  const { modules } = useModules();
  const whatsapp = modules.whatsapp
    ? whatsappLink(settings, `Namaste ${settings.shopName}, I need help with an exchange/return. My order number is: `)
    : null;
  return (
    <StorefrontInfoPage
      cmsSlug="returns"
      title="Returns & Exchange"
      intro="Wrong size, wrong colour, or a damaged item? Talk to the shop first — most issues are solved with a quick exchange."
    >
      <InfoSection title="How to request an exchange / return">
        <ol className="list-decimal list-inside space-y-2">
          <li>
            Contact the shop as soon as possible after delivery
            {whatsapp ? (
              <>
                {" "}on{" "}
                <a className="text-blue-600 hover:underline" href={whatsapp} target="_blank" rel="noreferrer">
                  WhatsApp
                </a>
              </>
            ) : (
              <>
                {" "}through the{" "}
                <Link className="text-blue-600 hover:underline" href="/contact">
                  contact page
                </Link>
              </>
            )}
            .
          </li>
          <li>Share your order number, mobile number, and a photo of the item.</li>
          <li>The shop will confirm the exchange/return and how to send the item back.</li>
        </ol>
      </InfoSection>
      <InfoSection title="Please keep in mind">
        <ul className="list-disc list-inside space-y-2">
          <li>Keep the item unused, unwashed, and with its tags/packaging where possible.</li>
          <li>For damaged or wrong items, a clear photo helps us fix it fast.</li>
          <li>
            The shop confirms the final exchange/return decision and any delivery charge for
            sending the item back before you dispatch it — please do not send items without
            confirmation.
          </li>
          <li>
            If you paid by eSewa / FonePay / Khalti QR, keep your transaction reference for any
            refund discussion.
          </li>
        </ul>
      </InfoSection>
      <InfoSection title="Size help">
        <p>
          Not sure about size before ordering? Ask the shop on{" "}
          <Link className="text-blue-600 hover:underline" href="/contact">
            contact
          </Link>{" "}
          — choosing the right size first is easier than exchanging later.
        </p>
      </InfoSection>
    </StorefrontInfoPage>
  );
}
