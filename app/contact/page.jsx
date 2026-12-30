"use client";

import { useState } from "react";
import { Button, Input, Textarea } from "@heroui/react";
import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import toast from "react-hot-toast";
import StorefrontInfoPage, { InfoSection } from "../components/StorefrontInfoPage.jsx";
import { isValidNepalPhone, useShopSettings, whatsappLink } from "@/lib/storefront";
import { useModules } from "@/lib/cms/useStorefrontCms";

export default function ContactPage() {
  const { settings } = useShopSettings();
  const [form, setForm] = useState({ name: "", phone: "", message: "" });
  const { modules } = useModules();
  const whatsapp = modules.whatsapp ? whatsappLink(settings) : null;

  const submit = (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.message.trim()) {
      toast.error("Please enter your name and message");
      return;
    }
    if (form.phone && !isValidNepalPhone(form.phone)) {
      toast.error("Enter a valid Nepal mobile number or leave it blank");
      return;
    }
    const text = [
      `Namaste ${settings.shopName}, I am ${form.name.trim()}.`,
      form.phone ? `My mobile: ${form.phone.trim()}` : "",
      form.message.trim(),
    ]
      .filter(Boolean)
      .join("\n");
    const link = modules.whatsapp ? whatsappLink(settings, text) : null;
    if (link) {
      window.open(link, "_blank", "noreferrer");
      return;
    }
    if (settings.email) {
      window.location.href = `mailto:${settings.email}?subject=${encodeURIComponent(
        `Message from ${form.name.trim()}`
      )}&body=${encodeURIComponent(text)}`;
      return;
    }
    toast.error("Shop contact details are not set yet. Please try again later.");
  };

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  return (
    <StorefrontInfoPage
      cmsSlug="contact"
      title="Contact Us"
      intro={`Questions about a product, size, delivery or your order? Message ${settings.shopName} — WhatsApp is usually fastest.`}
    >
      {(settings.phone || settings.email || settings.address || whatsapp) && (
        <InfoSection title="Shop details">
          <ul className="space-y-3">
            {settings.address && (
              <li className="flex gap-2">
                <MapPin className="w-5 h-5 shrink-0" /> {settings.address}
              </li>
            )}
            {settings.phone && (
              <li className="flex gap-2">
                <Phone className="w-5 h-5 shrink-0" />
                <a className="text-blue-600 hover:underline" href={`tel:${settings.phone}`}>
                  {settings.phone}
                </a>
              </li>
            )}
            {settings.email && (
              <li className="flex gap-2">
                <Mail className="w-5 h-5 shrink-0" />
                <a className="text-blue-600 hover:underline" href={`mailto:${settings.email}`}>
                  {settings.email}
                </a>
              </li>
            )}
            {whatsapp && (
              <li className="flex gap-2">
                <MessageCircle className="w-5 h-5 shrink-0 text-green-600" />
                <a
                  className="text-blue-600 hover:underline"
                  href={whatsappLink(settings, `Namaste ${settings.shopName}`)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Chat on WhatsApp
                </a>
              </li>
            )}
          </ul>
        </InfoSection>
      )}

      <InfoSection title="Send a message">
        <form onSubmit={submit} className="space-y-4 max-w-lg" noValidate>
          <Input label="Your Name *" value={form.name} onChange={set("name")} autoComplete="name" />
          <Input
            label="Mobile Number (optional)"
            placeholder="98XXXXXXXX"
            inputMode="tel"
            value={form.phone}
            onChange={set("phone")}
            autoComplete="tel"
          />
          <Textarea
            label="Message *"
            placeholder="Product name / order number and your question..."
            value={form.message}
            onChange={set("message")}
            minRows={4}
          />
          <Button
            type="submit"
            color="primary"
            size="lg"
            startContent={<MessageCircle size={18} />}
          >
            {whatsapp ? "Send via WhatsApp" : "Send Message"}
          </Button>
          <p className="text-sm text-gray-500">
            This opens WhatsApp (or your email app) with the message ready — nothing is sent
            until you press send there.
          </p>
        </form>
      </InfoSection>
    </StorefrontInfoPage>
  );
}
