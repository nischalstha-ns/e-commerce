"use client";

import Link from "next/link";
import StorefrontInfoPage, { InfoSection } from "../components/StorefrontInfoPage.jsx";
import { formatRs, useShopSettings, whatsappLink } from "@/lib/storefront";
import { useModules } from "@/lib/cms/useStorefrontCms";

export default function AboutPage() {
  const { settings } = useShopSettings();
  const { modules } = useModules();
  const whatsapp = modules.whatsapp ? whatsappLink(settings, `Namaste ${settings.shopName}`) : null;
  return (
    <StorefrontInfoPage
      cmsSlug="about"
      title={`About ${settings.shopName}`}
      intro={
        settings.description ||
        `${settings.shopName} is a fancy store serving customers in Nepal with home delivery, Cash on Delivery, and easy eSewa / FonePay / Khalti QR payment.`
      }
    >
      <InfoSection title="Shopping with us">
        <p>
          Browse the <Link className="text-blue-600 hover:underline" href="/shop">shop</Link>,
          choose your size and colour, and check out as a guest — no account needed. We confirm
          every order by phone before dispatch, so please give a mobile number you actually use.
        </p>
        <p>
          Delivery is{" "}
          {settings.deliveryFee > 0 ? formatRs(settings.deliveryFee) : "free"}
          {settings.freeDeliveryThreshold > 0 &&
            `, and free on orders above ${formatRs(settings.freeDeliveryThreshold)}`}
          . See <Link className="text-blue-600 hover:underline" href="/shipping">shipping</Link>{" "}
          and{" "}
          <Link className="text-blue-600 hover:underline" href="/returns">
            returns &amp; exchange
          </Link>
          .
        </p>
      </InfoSection>
      {(settings.address || settings.phone || settings.email) && (
        <InfoSection title="Visit / contact">
          {settings.address && <p>{settings.address}</p>}
          {settings.phone && (
            <p>
              Phone:{" "}
              <a className="text-blue-600 hover:underline" href={`tel:${settings.phone}`}>
                {settings.phone}
              </a>
            </p>
          )}
          {settings.email && (
            <p>
              Email:{" "}
              <a className="text-blue-600 hover:underline" href={`mailto:${settings.email}`}>
                {settings.email}
              </a>
            </p>
          )}
          {whatsapp && (
            <p>
              <a className="text-blue-600 hover:underline" href={whatsapp} target="_blank" rel="noreferrer">
                Chat with us on WhatsApp
              </a>
            </p>
          )}
        </InfoSection>
      )}
    </StorefrontInfoPage>
  );
}
