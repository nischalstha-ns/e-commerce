"use client";

import { useLanguageStore } from "@/lib/store/languageStore";

/** Nepali / English storefront toggle (persisted via languageStore). */
export default function LanguageToggle() {
  const language = useLanguageStore((s) => s.language);
  const setLanguage = useLanguageStore((s) => s.setLanguage);
  const next = language === "ne" ? "en" : "ne";
  return (
    <button
      type="button"
      onClick={() => setLanguage(next)}
      aria-label={next === "ne" ? "नेपालीमा बदल्नुहोस्" : "Switch to English"}
      title={next === "ne" ? "नेपाली" : "English"}
      className="px-2 py-1.5 text-sm font-semibold rounded-full border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
    >
      {language === "ne" ? "EN" : "ने"}
    </button>
  );
}
