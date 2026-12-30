"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Package, Tag, Layers, ShoppingCart, Users, Star, Folder,
  LogOut, BarChart3, Settings, Monitor, Home, FileText, Image as ImageIcon,
  TicketPercent, Database, ShieldCheck, History, MonitorSmartphone,
  Wallet, LayoutTemplate, Palette, Menu as MenuIcon, Blocks, Warehouse, Megaphone,
  Newspaper, ShoppingBasket,
} from "lucide-react";
import toast from "react-hot-toast";
import { signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firestore/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useNotifications } from "@/lib/hooks/useNotifications";

const FALLBACK_LOGO =
  "https://res.cloudinary.com/dwwypumxh/image/upload/v1762531629/NFS_Logo_PNG_z5qisi.png";

/**
 * WordPress-like admin menu with LIVE badges (pending orders, pending
 * reviews, low stock) from Firestore — no hardcoded counts.
 */
export default function Sidebar() {
  const { userRole } = useAuth();
  const { counts } = useNotifications();
  const [shop, setShop] = useState(null);

  useEffect(() => {
    if (!db) return;
    getDoc(doc(db, "settings", "shop"))
      .then(async (snap) => {
        if (snap.exists()) return setShop(snap.data());
        const legacy = await getDoc(doc(db, "settings", "store")).catch(() => null);
        if (legacy?.exists()) setShop(legacy.data());
      })
      .catch(() => {});
  }, []);

  const adminSections = [
    {
      title: "Main",
      items: [{ name: "Dashboard", link: "/admin", icon: LayoutDashboard }],
    },
    {
      title: "Store",
      items: [
        { name: "Products", link: "/admin/products", icon: Package, badge: counts.lowStock + counts.outOfStock, badgeTitle: "Low / out of stock" },
        { name: "Categories", link: "/admin/categories", icon: Tag },
        { name: "Brands", link: "/admin/brands", icon: Layers },
        { name: "Collections", link: "/admin/collections", icon: Folder },
        { name: "Orders", link: "/admin/orders", icon: ShoppingCart, badge: counts.pendingOrders, badgeTitle: "Pending orders" },
        { name: "Abandoned Carts", link: "/admin/abandoned-carts", icon: ShoppingBasket },
        { name: "Customers", link: "/admin/customers", icon: Users },
        { name: "Coupons", link: "/admin/coupons", icon: TicketPercent },
        { name: "Branches", link: "/admin/branches", icon: Warehouse },
        { name: "Campaigns", link: "/admin/campaigns", icon: Megaphone },
        { name: "POS", link: "/admin/pos", icon: MonitorSmartphone },
        { name: "Reviews", link: "/admin/reviews", icon: Star, badge: counts.pendingReviews, badgeTitle: "Pending reviews" },
      ],
    },
    {
      title: "Content",
      items: [
        { name: "Pages", link: "/admin/pages", icon: FileText },
        { name: "Blog", link: "/admin/blog", icon: Newspaper },
        { name: "Media", link: "/admin/media", icon: ImageIcon },
        { name: "Homepage", link: "/admin/homepage", icon: Home },
        { name: "Page Builder", link: "/admin/cms/page-builder", icon: LayoutTemplate },
        { name: "Appearance", link: "/admin/appearance", icon: Palette },
        { name: "Menus", link: "/admin/appearance/menus", icon: MenuIcon },
        { name: "Modules", link: "/admin/appearance/modules", icon: Blocks },
        { name: "Theme", link: "/admin/theme", icon: Monitor },
      ],
    },
    {
      title: "Reports",
      items: [
        { name: "Analytics / Reports", link: "/admin/analytics", icon: BarChart3 },
        { name: "Finance", link: "/admin/finance", icon: Wallet },
        { name: "Shop Dashboard", link: "/admin/shop-dashboard", icon: StoreIcon },
        { name: "History", link: "/admin/history", icon: History },
      ],
    },
    {
      title: "System",
      items: [
        { name: "Users & Roles", link: "/admin/roles", icon: ShieldCheck },
        { name: "Settings", link: "/admin/settings", icon: Settings },
        { name: "Database", link: "/admin/database", icon: Database },
      ],
    },
  ];

  const shopSections = [
    {
      title: "Shop",
      items: [
        { name: "Products", link: "/admin/products", icon: Package, badge: counts.lowStock + counts.outOfStock, badgeTitle: "Low / out of stock" },
        { name: "Orders", link: "/admin/orders", icon: ShoppingCart, badge: counts.pendingOrders, badgeTitle: "Pending orders" },
        { name: "Customers", link: "/admin/customers", icon: Users },
        { name: "Coupons", link: "/admin/coupons", icon: TicketPercent },
        { name: "Branches", link: "/admin/branches", icon: Warehouse },
        { name: "Campaigns", link: "/admin/campaigns", icon: Megaphone },
        { name: "POS", link: "/admin/pos", icon: MonitorSmartphone },
        { name: "Abandoned Carts", link: "/admin/abandoned-carts", icon: ShoppingBasket },
        { name: "Media", link: "/admin/media", icon: ImageIcon },
        { name: "Pages", link: "/admin/pages", icon: FileText },
        { name: "Blog", link: "/admin/blog", icon: Newspaper },
      ],
    },
  ];

  const sections = userRole === "shop" ? shopSections : adminSections;

  return (
    <section className="flex flex-col gap-3 bg-white dark:bg-[#1a1a1a] border-r border-gray-200 dark:border-[#2e2e2e] px-5 py-3 h-screen overflow-hidden w-[260px] admin-sidebar theme-transition shadow-sm dark:shadow-none">
      <div className="flex flex-col items-center gap-1 py-2">
        <Link href={userRole === "shop" ? "/admin/products" : "/"} className="hover:opacity-80 transition-opacity">
          <Image
            className="w-14 h-12 object-contain dark:bg-white dark:rounded-lg dark:p-2"
            src={shop?.logoURL || FALLBACK_LOGO}
            alt={shop?.shopName || "Shop logo"}
            width={56}
            height={48}
            unoptimized={Boolean(shop?.logoURL)}
          />
        </Link>
        {shop?.shopName && (
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 text-center line-clamp-1">{shop.shopName}</p>
        )}
      </div>

      <nav className="flex-1 h-full overflow-y-auto flex flex-col gap-4" aria-label="Admin">
        {sections.map((section) => (
          <div key={section.title}>
            <div className="border-b border-gray-200 dark:border-[#2e2e2e] pb-2 mb-2">
              <p className="text-xs text-gray-500 dark:text-[#9ca3af] uppercase tracking-wide font-medium">{section.title}</p>
            </div>
            <ul className="flex flex-col gap-1">
              {section.items.map((item) => (
                <Tab key={item.link} item={item} />
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-gray-200 dark:border-[#2e2e2e] pt-3">
        <button
          onClick={async () => {
            try {
              await toast.promise(signOut(auth), {
                loading: "Signing out...",
                success: "Successfully logged out",
                error: "Failed to sign out",
              });
            } catch (error) {
              toast.error(error?.message);
            }
          }}
          className="flex gap-3 items-center px-3 py-2 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400 rounded-xl w-full transition-all text-gray-600 dark:text-[#9ca3af] font-medium"
        >
          <LogOut className="w-5 h-5" />
          <span>Logout</span>
        </button>
      </div>
    </section>
  );
}

function StoreIcon(props) {
  return <Home {...props} />;
}

function Tab({ item }) {
  const pathname = usePathname();
  const isSelected =
    item.link === "/admin" ? pathname === "/admin" : pathname?.startsWith(item.link);
  const Icon = item.icon;
  return (
    <li className="list-none">
      <Link
        href={item.link}
        aria-current={isSelected ? "page" : undefined}
        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl font-medium transition-all duration-200 ${
          isSelected
            ? "bg-blue-600 text-white shadow-md"
            : "text-gray-700 dark:text-[#e5e7eb] hover:bg-gray-50 dark:hover:bg-[#2a2a2a] hover:text-blue-600 dark:hover:text-blue-400 border border-transparent dark:border-[#2e2e2e]"
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="w-5 h-5 shrink-0" />
          <span className="truncate">{item.name}</span>
        </span>
        {item.badge > 0 && (
          <span
            title={item.badgeTitle}
            className="shrink-0 min-w-6 text-center px-1.5 py-0.5 text-xs font-bold rounded-full bg-red-500 text-white"
          >
            {item.badge > 99 ? "99+" : item.badge}
          </span>
        )}
      </Link>
    </li>
  );
}
