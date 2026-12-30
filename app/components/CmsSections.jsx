"use client";

/**
 * Renders published CMS sections (hero/text/product-grid/banner/
 * testimonial). All copy is rendered as React text (escaped — CMS HTML
 * is never injected) and CTA/image URLs are re-validated here even
 * though sanitizeSections already stripped unsafe ones.
 */
import Link from "next/link";
import ProductCard from "../shop/components/ProductCard";
import { PLACEHOLDER_IMAGE } from "@/lib/storefront";
import { useProducts } from "@/lib/firestore/products/read";
import { isExternalUrl, matchGridProducts, safeImageUrl, safeUrl, sanitizeSections } from "@/lib/cms/storefront";

function Cta({ block, className }) {
  const url = safeUrl(block.ctaUrl);
  if (!url || !block.ctaLabel) return null;
  if (isExternalUrl(url) || url.startsWith("tel:") || url.startsWith("mailto:")) {
    return (
      <a href={url} target={isExternalUrl(url) ? "_blank" : undefined} rel="noreferrer" className={className}>
        {block.ctaLabel}
      </a>
    );
  }
  return <Link href={url} className={className}>{block.ctaLabel}</Link>;
}

function Paragraphs({ body, className }) {
  return (body || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((para, i) => (
      <p key={i} className={className}>{para}</p>
    ));
}

const GRID_COLS = {
  1: "grid-cols-1", 2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
  5: "grid-cols-2 md:grid-cols-3 xl:grid-cols-5",
  6: "grid-cols-2 md:grid-cols-3 xl:grid-cols-6",
};

function ProductGrid({ block, products }) {
  const matched = matchGridProducts(products || [], block.productRefs, block.columns);
  if (!matched.length) return null; // no matches -> render nothing, never invent
  return (
    <section className="py-14 bg-white dark:bg-gray-900">
      <div className="container mx-auto px-6">
        {block.heading && (
          <h2 className="text-3xl lg:text-4xl font-bold text-gray-900 dark:text-white mb-8 text-center">
            {block.heading}
          </h2>
        )}
        {block.body && (
          <p className="text-center text-gray-600 dark:text-gray-400 mb-8 max-w-2xl mx-auto">{block.body}</p>
        )}
        <div className={`grid ${GRID_COLS[block.columns] || GRID_COLS[4]} gap-6`}>
          {matched.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
        <div className="text-center mt-8">
          <Cta block={block} className="text-blue-600 dark:text-blue-400 font-semibold hover:underline" />
        </div>
      </div>
    </section>
  );
}

function Section({ block, products }) {
  const image = safeImageUrl(block.imageUrl);
  switch (block.type) {
    case "hero":
      return (
        <section className="relative overflow-hidden bg-gradient-to-br from-blue-50 via-white to-purple-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
          {image && (
            <img src={image} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25"
              onError={(e) => { e.currentTarget.style.display = "none"; }} />
          )}
          <div className="relative container mx-auto px-6 py-20 text-center">
            {block.heading && (
              <h2 className="text-4xl lg:text-6xl font-bold text-gray-900 dark:text-white leading-tight max-w-3xl mx-auto">
                {block.heading}
              </h2>
            )}
            <div className="mt-5 max-w-2xl mx-auto space-y-3">
              <Paragraphs body={block.body} className="text-lg text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line" />
            </div>
            <div className="mt-8">
              <Cta block={block}
                className="inline-block bg-gradient-to-r from-blue-600 to-purple-600 text-white px-8 py-3.5 rounded-full text-lg font-semibold shadow-lg hover:shadow-xl transition-shadow" />
            </div>
          </div>
        </section>
      );
    case "banner":
      return (
        <section className="relative overflow-hidden bg-gray-900 text-white">
          {image && (
            <img src={image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover opacity-50"
              onError={(e) => { e.currentTarget.style.display = "none"; }} />
          )}
          <div className="relative container mx-auto px-6 py-14">
            {block.heading && <h2 className="text-3xl lg:text-4xl font-bold max-w-2xl">{block.heading}</h2>}
            <div className="mt-3 max-w-2xl space-y-2">
              <Paragraphs body={block.body} className="text-gray-100 leading-relaxed whitespace-pre-line" />
            </div>
            <div className="mt-6">
              <Cta block={block}
                className="inline-block bg-white text-gray-900 px-6 py-3 rounded-full font-semibold hover:bg-gray-100" />
            </div>
          </div>
        </section>
      );
    case "testimonial":
      return (
        <section className="py-14 bg-white dark:bg-gray-900">
          <figure className="container mx-auto px-6 max-w-3xl text-center">
            {block.heading && (
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">{block.heading}</h2>
            )}
            <blockquote className="text-xl italic text-gray-700 dark:text-gray-200 leading-relaxed whitespace-pre-line">
              “{block.body}”
            </blockquote>
            {block.author && (
              <figcaption className="mt-4 text-sm font-medium text-gray-500 dark:text-gray-400">
                — {block.author}
              </figcaption>
            )}
          </figure>
        </section>
      );
    case "product-grid":
      return <ProductGrid block={block} products={products} />;
    case "text":
    default:
      return (
        <section className="py-12 bg-white dark:bg-gray-900">
          <div className="container mx-auto px-6 max-w-3xl">
            {block.heading && (
              <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-4">{block.heading}</h2>
            )}
            {image && (
              <img src={image} alt={block.heading || ""} loading="lazy"
                className="rounded-2xl mb-6 max-h-96 w-full object-cover"
                onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = PLACEHOLDER_IMAGE; }} />
            )}
            <div className="space-y-4">
              <Paragraphs body={block.body}
                className="text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-line" />
            </div>
            <div className="mt-5">
              <Cta block={block} className="text-blue-600 dark:text-blue-400 font-semibold hover:underline" />
            </div>
          </div>
        </section>
      );
  }
}

/**
 * @param sections raw or sanitized CMS blocks (re-sanitized here)
 * @param products catalogue for product-grid blocks; fetched when omitted
 *                 and a grid block is present.
 */
function CmsSectionsWithProducts({ sections }) {
  const { data: products } = useProducts();
  return <CmsSections sections={sections} products={products || []} />;
}

export default function CmsSections({ sections, products }) {
  const clean = sanitizeSections(sections);
  if (!clean.length) return null;
  if (products === undefined && clean.some((b) => b.type === "product-grid")) {
    return <CmsSectionsWithProducts sections={clean} />;
  }
  return (
    <>
      {clean.map((block) => (
        <Section key={block.id} block={block} products={products} />
      ))}
    </>
  );
}
