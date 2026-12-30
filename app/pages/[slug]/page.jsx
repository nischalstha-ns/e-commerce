"use client";

/** CMS page at /pages/[slug] — published pages only. Draft, missing or
 * empty pages show a not-found state (never draft content). */
import Link from "next/link";
import { useParams } from "next/navigation";
import Header from "../../components/Header.jsx";
import CmsSections from "../../components/CmsSections.jsx";
import StorefrontFooter from "../../components/StorefrontFooter.jsx";
import LoadingSpinner from "../../components/LoadingSpinner";
import { useCmsPage } from "@/lib/cms/useStorefrontCms";

export default function CmsPage() {
  const { slug } = useParams();
  const { page, sections, isLoading } = useCmsPage(String(slug || ""));

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900">
        <Header />
        <div className="flex justify-center items-center min-h-[50vh]">
          <LoadingSpinner size="lg" label="Loading page..." />
        </div>
      </div>
    );
  }

  if (!page || sections.length === 0) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900 flex flex-col">
        <Header />
        <main className="flex-1 container mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
            Page Not Found
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            This page does not exist or has not been published yet.
          </p>
          <Link href="/shop" className="text-blue-600 dark:text-blue-400 font-semibold hover:underline">
            Browse Products
          </Link>
        </main>
        <StorefrontFooter />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900 flex flex-col">
      <Header />
      <main className="flex-1 w-full">
        <div className="container mx-auto px-4 pt-10 max-w-3xl">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">
            {page.title || page.slug}
          </h1>
          {page.seoDescription && (
            <p className="text-gray-600 dark:text-gray-400 mt-3">{page.seoDescription}</p>
          )}
        </div>
        <CmsSections sections={sections} />
      </main>
      <StorefrontFooter />
    </div>
  );
}
