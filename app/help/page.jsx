"use client";

import Link from "next/link";
import StorefrontInfoPage, { InfoSection } from "../components/StorefrontInfoPage.jsx";
import { formatRs, useShopSettings } from "@/lib/storefront";

export default function HelpPage() {
  const { settings } = useShopSettings();
  const faqs = [
    {
      q: "Do I need an account to order?",
      a: "No. Checkout works as a guest — we only need your name, Nepal mobile number, district, city/area and delivery address. An account is optional for order history and reviews.",
    },
    {
      q: "How do I pay?",
      a: "Cash on Delivery, or scan the shop QR with eSewa, FonePay or Khalti at checkout. If you pay by QR, add the transaction/reference ID so the shop can verify it faster.",
    },
    {
      q: "What is the delivery charge?",
      a:
        settings.deliveryFee > 0
          ? `Delivery is ${formatRs(settings.deliveryFee)}${settings.freeDeliveryThreshold > 0 ? `, free on orders above ${formatRs(settings.freeDeliveryThreshold)}` : ""}. The exact charge is shown in your cart and at checkout.`
          : "Delivery is currently free. The exact charge is always shown in your cart and at checkout before you place the order.",
    },
    {
      q: "How do I choose size / colour?",
      a: "Open the product page and tap your size and colour before adding to cart. You can also change them later from the cart page.",
    },
    {
      q: "How do I track my order?",
      a: "Use the Track Order page with your order number and mobile number, or ask the shop on WhatsApp.",
    },
    {
      q: "Wrong size or damaged item?",
      a: "Contact the shop as soon as possible with your order number and a photo. See the Returns & Exchange page for details.",
    },
    {
      q: "Is my coupon applied?",
      a: "Enter the coupon code in the cart or at checkout. Valid coupons are applied by the shop when confirming your order total.",
    },
  ];
  return (
    <StorefrontInfoPage
      cmsSlug="help"
      title="Help Center"
      intro="Quick answers about ordering, payment, delivery and exchange."
    >
      {faqs.map((faq) => (
        <InfoSection key={faq.q} title={faq.q}>
          <p>{faq.a}</p>
        </InfoSection>
      ))}
      <InfoSection title="Still need help?">
        <p>
          <Link className="text-blue-600 hover:underline" href="/contact">
            Contact the shop
          </Link>{" "}
          or{" "}
          <Link className="text-blue-600 hover:underline" href="/track-order">
            track your order
          </Link>
          .
        </p>
      </InfoSection>
    </StorefrontInfoPage>
  );
}
