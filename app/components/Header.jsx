'use client';

import { Badge, Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger } from '@heroui/react';
import { Heart, LogOut, Menu, MessageCircle, Package, Search, Shield, ShoppingCart, User } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useProductSearch } from '@/lib/firestore/products/read';
import { useCartStore } from '@/lib/store/cartStore';
import { useWishlistStore } from '@/lib/store/wishlistStore';
import {
  LOGO_IMAGE,
  PLACEHOLDER_IMAGE,
  effectivePrice,
  formatRs,
  productImage,
  useShopSettings,
  whatsappLink,
} from '@/lib/storefront';
import ThemeToggle from './ThemeToggle';
import LanguageToggle from './LanguageToggle';
import { useTranslation } from '@/lib/hooks/useTranslation';

// Known CMS menu labels translated via the existing i18n dictionary;
// custom labels pass through unchanged.
const MENU_LABEL_KEYS = {
  Shop: 'navShop', 'New Arrivals': 'navNewArrivals', Sale: 'navSale',
  Wishlist: 'navWishlist', 'Track Order': 'navTrackOrder',
  About: 'navAbout', Contact: 'navContact', Cart: 'navCart',
  Compare: 'navCompare',
};
import { MenuLinkItem } from './StorefrontFooter.jsx';
import { useMenus, useModules } from '@/lib/cms/useStorefrontCms';

function UserAvatar({ user }) {
  return (
    <span className="flex items-center gap-2">
      <span className="w-8 h-8 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center overflow-hidden">
        {user.photoURL ? (
          <img src={user.photoURL} alt="" className="w-full h-full object-cover" />
        ) : (
          <User size={16} className="text-gray-500 dark:text-gray-400" />
        )}
      </span>
      <span className="hidden md:block text-sm font-medium text-gray-900 dark:text-gray-100">
        {user.displayName || 'User'}
      </span>
    </span>
  );
}

function SearchBox({ autoFocus = false, onNavigate }) {
  const t = useTranslation();
  const router = useRouter();
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const { data: suggestions = [] } = useProductSearch(debounced.length >= 2 ? debounced : '');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => {
    const onClick = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const submit = (e) => {
    e.preventDefault();
    const q = term.trim();
    if (!q) return;
    setOpen(false);
    setTerm('');
    onNavigate?.();
    router.push(`/shop?search=${encodeURIComponent(q)}`);
  };

  return (
    <div ref={boxRef} className="relative w-full">
      <form onSubmit={submit}>
        <Search
          className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          size={18}
        />
        <input
          type="search"
          value={term}
          autoFocus={autoFocus}
          onChange={(e) => {
            setTerm(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={t.searchPlaceholder || "Search products..."}
          aria-label="Search products"
          className="w-full pl-10 pr-4 py-2 border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </form>
      {open && debounced.length >= 2 && suggestions.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl z-50 overflow-hidden">
          {suggestions.slice(0, 6).map((product) => (
            <Link
              key={product.id}
              href={`/product/${product.id}`}
              onClick={() => {
                setOpen(false);
                setTerm('');
                onNavigate?.();
              }}
              className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              <img
                src={productImage(product)}
                alt=""
                className="w-10 h-10 object-cover rounded"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = PLACEHOLDER_IMAGE;
                }}
              />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium truncate text-gray-900 dark:text-gray-100">
                  {product.name}
                </span>
                <span className="block text-xs text-gray-500">
                  {formatRs(effectivePrice(product))}
                </span>
              </span>
            </Link>
          ))}
          <button
            type="button"
            onClick={submit}
            className="w-full text-left px-3 py-2 text-sm font-medium text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20"
          >
            See all results for “{debounced}”
          </button>
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const t = useTranslation();
  const translateMenu = (item) => ({
    ...item,
    label: t[MENU_LABEL_KEYS[item.label]] || item.label,
  });
  const { user, userRole, signOut, isLoading } = useAuth();
  const { settings } = useShopSettings();
  const { menus } = useMenus();
  const { modules } = useModules();
  const cartCount = useCartStore((s) => s.getTotalItems());
  const wishlistCount = useWishlistStore((s) => s.getTotalItems());
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const router = useRouter();
  const whatsapp = modules.whatsapp
    ? whatsappLink(settings, `Namaste ${settings.shopName}, I have a question.`)
    : null;

  const handleLogout = useCallback(async () => {
    try {
      await signOut();
      toast.success('Logged out successfully');
      router.push('/');
    } catch {
      toast.error('Error logging out');
    }
  }, [signOut, router]);

  if (!isLoading && userRole === 'shop') return null;

  const accountLinks = user
    ? [
        { name: 'Dashboard', link: '/dashboard' },
        { name: 'My Orders', link: '/orders' },
        { name: 'Profile', link: '/profile' },
        ...(userRole === 'admin' ? [{ name: 'Admin Panel', link: '/admin' }] : []),
      ]
    : [
        { name: 'Sign In', link: '/login' },
        { name: 'Sign Up', link: '/sign-up' },
      ];

  return (
    <nav className="sticky top-0 z-50 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 shadow-sm">
      <div className="container mx-auto px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" aria-label="Go to homepage" className="shrink-0">
            <img
              className="h-12 w-auto object-contain rounded-lg"
              src={LOGO_IMAGE}
              alt={settings.shopName}
            />
          </Link>

          <div className="hidden xl:flex items-center space-x-6">
            {menus.header.map((item) => (
              <MenuLinkItem
                key={item.id}
                link={translateMenu(item)}
                className="text-gray-700 dark:text-gray-300 hover:text-black dark:hover:text-white font-medium whitespace-nowrap"
              />
            ))}
          </div>

          <div className="hidden md:flex flex-1 max-w-md mx-4">
            <SearchBox />
          </div>

          <div className="flex items-center space-x-1 sm:space-x-2">
            <LanguageToggle />
            <ThemeToggle />
            {whatsapp && (
              <Button
                as="a"
                href={whatsapp}
                target="_blank"
                rel="noreferrer"
                variant="light"
                isIconOnly
                aria-label="Chat on WhatsApp"
                className="text-green-600"
              >
                <MessageCircle size={20} />
              </Button>
            )}
            {modules.wishlist && (
              <Button
                as={Link}
                href="/wishlist"
                variant="light"
                isIconOnly
                aria-label={`${t.navWishlist || 'Wishlist'} (${wishlistCount})`}
              >
                <Badge content={wishlistCount} color="danger" size="sm" isInvisible={wishlistCount === 0}>
                  <Heart size={20} className="text-gray-700 dark:text-gray-300" />
                </Badge>
              </Button>
            )}
            <Button
              as={Link}
              href="/cart"
              variant="light"
              isIconOnly
              aria-label={`${t.navCart || 'Cart'} (${cartCount})`}
            >
              <Badge content={cartCount} color="danger" size="sm" isInvisible={cartCount === 0}>
                <ShoppingCart size={20} className="text-gray-700 dark:text-gray-300" />
              </Badge>
            </Button>

            {user ? (
              <Dropdown placement="bottom-end">
                <DropdownTrigger>
                  <Button variant="light" className="p-0 min-w-0" aria-label="User menu">
                    <UserAvatar user={user} />
                  </Button>
                </DropdownTrigger>
                <DropdownMenu aria-label="User menu">
                  <DropdownItem key="dashboard" as={Link} href="/dashboard">
                    Dashboard
                  </DropdownItem>
                  <DropdownItem key="orders" as={Link} href="/orders">
                    My Orders
                  </DropdownItem>
                  {modules.wishlist ? (
                    <DropdownItem key="wishlist" as={Link} href="/wishlist">
                      Wishlist
                    </DropdownItem>
                  ) : null}
                  <DropdownItem key="profile" as={Link} href="/profile">
                    Profile
                  </DropdownItem>
                  {userRole === 'admin' ? (
                    <DropdownItem
                      key="admin"
                      as={Link}
                      href="/admin"
                      startContent={<Shield size={16} />}
                      className="text-blue-600"
                    >
                      Admin Panel
                    </DropdownItem>
                  ) : null}
                  {userRole === 'shop' ? (
                    <DropdownItem
                      key="shop"
                      as={Link}
                      href="/admin/products"
                      startContent={<Package size={16} />}
                    >
                      Shop Manager
                    </DropdownItem>
                  ) : null}
                  <DropdownItem
                    key="logout"
                    color="danger"
                    onClick={handleLogout}
                    startContent={<LogOut size={16} />}
                  >
                    {t.signOut || 'Sign Out'}
                  </DropdownItem>
                </DropdownMenu>
              </Dropdown>
            ) : (
              <div className="hidden md:flex items-center space-x-2">
                <Button as={Link} href="/login" variant="light" size="sm">
                  {t.signIn || 'Sign In'}
                </Button>
                <Button as={Link} href="/sign-up" color="primary" size="sm">
                  {t.signUp || 'Sign Up'}
                </Button>
              </div>
            )}

            <button
              type="button"
              className="xl:hidden p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full"
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              aria-label="Toggle menu"
              aria-expanded={isMobileMenuOpen}
            >
              <Menu size={20} className="text-gray-700 dark:text-gray-300" />
            </button>
          </div>
        </div>
      </div>

      {isMobileMenuOpen && (
        <div className="xl:hidden border-t border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900">
          <div className="container mx-auto px-4 py-4 space-y-4">
            <div className="md:hidden">
              <SearchBox onNavigate={() => setIsMobileMenuOpen(false)} />
            </div>
            <div className="space-y-1">
              {menus.header.map((item) => (
                <MenuLinkItem
                  key={item.id}
                  link={translateMenu(item)}
                  className="block py-2 text-gray-700 dark:text-gray-300 font-medium"
                  onClick={() => setIsMobileMenuOpen(false)}
                />
              ))}
            </div>
            <div className="border-t border-gray-200 dark:border-gray-700 pt-3 space-y-1">
              {accountLinks.map((item) => (
                <Link
                  key={item.link}
                  href={item.link}
                  className="block py-2 text-gray-700 dark:text-gray-300"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  {item.name}
                </Link>
              ))}
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    handleLogout();
                    setIsMobileMenuOpen(false);
                  }}
                  className="block w-full text-left py-2 text-red-600"
                >
                  {t.signOut || 'Sign Out'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
