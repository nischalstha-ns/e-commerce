"use client";

/** Storefront footer: links come from settings/menus (footer) with
 * defaults when unsaved; WhatsApp contact gated by the whatsapp module. */
import Link from "next/link";
import { LOGO_IMAGE, useShopSettings, whatsappLink } from "@/lib/storefront";
import { useMenus, useModules } from "@/lib/cms/useStorefrontCms";
import { isExternalUrl } from "@/lib/cms/storefront";

export function MenuLinkItem({ link, className, onClick }) {
  if (isExternalUrl(link.url) || link.url.startsWith("tel:") || link.url.startsWith("mailto:")) {
    return (
      <a href={link.url} target={isExternalUrl(link.url) ? "_blank" : undefined}
        rel="noreferrer" className={className} onClick={onClick}>
        {link.label}
      </a>
    );
  }
  return <Link href={link.url} className={className} onClick={onClick}>{link.label}</Link>;
}

export default function StorefrontFooter() {
  const { settings } = useShopSettings();
  const { menus } = useMenus();
  const { modules } = useModules();
  const whatsapp = modules.whatsapp ? whatsappLink(settings, `Namaste ${settings.shopName}`) : null;

  return (
    <footer className="bg-gray-900 dark:bg-black text-white">
      <div className="container mx-auto px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="md:col-span-2">
            <img className="h-12 mb-6 object-contain rounded-lg" src={LOGO_IMAGE} alt={settings.shopName} />
            <p className="text-gray-400 mb-6 max-w-md">
              {settings.description || `${settings.shopName} — quality fancy items with Cash on Delivery and easy QR payment across Nepal.`}
            </p>
            {(settings.phone || settings.email || settings.address || whatsapp) && (
              <ul className="text-gray-400 space-y-2 text-sm">
                {settings.address && <li>{settings.address}</li>}
                {settings.phone && (
                  <li><a className="hover:text-white" href={`tel:${settings.phone}`}>{settings.phone}</a></li>
                )}
                {settings.email && (
                  <li><a className="hover:text-white" href={`mailto:${settings.email}`}>{settings.email}</a></li>
                )}
                {whatsapp && (
                  <li>
                    <a className="hover:text-white" href={whatsapp} target="_blank" rel="noreferrer">
                      Chat on WhatsApp
                    </a>
                  </li>
                )}
              </ul>
            )}
          </div>
          {menus.footer.length > 0 && (
            <nav aria-label="Footer">
              <h3 className="font-bold text-white mb-4">Quick Links</h3>
              <ul className="space-y-3 text-gray-400">
                {menus.footer.map((link) => (
                  <li key={link.id}>
                    <MenuLinkItem link={link} className="hover:text-white transition-colors" />
                  </li>
                ))}
                {!menus.footer.some((link) => link.url === "/blog") && (
                  <li>
                    <Link href="/blog" className="hover:text-white transition-colors">Blog</Link>
                  </li>
                )}
              </ul>
            </nav>
          )}
        </div>
        <div className="border-t border-gray-800 mt-12 pt-8 text-center text-gray-400 text-sm">
          <p>&copy; {new Date().getFullYear()} {settings.shopName}. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
