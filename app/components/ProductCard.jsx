'use client';

// Single storefront card implementation lives in app/shop/components;
// this re-export keeps older imports working without a second, divergent
// card (the old copy had local-only wishlist, USD prices, dead add-to-cart).
export { default } from '../shop/components/ProductCard';
