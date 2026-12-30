"use client";

import { useState } from "react";
import { Sparkles, Check, X } from "lucide-react";
import toast from "react-hot-toast";
import { auth } from "@/lib/firestore/firebase";
import { postAi, aiSourceLabel } from "@/lib/ai/client";

/**
 * "Generate description" for the product form. Calls the admin-only
 * /api/ai/description route and shows the result as a SUGGESTION with
 * its honest source (AI provider vs rule-based fallback). Nothing is
 * written into the form until the admin clicks Apply, and nothing is
 * saved until the admin saves the product as usual.
 */
export default function AiDescriptionButton({ form, categoryName, brandName, onApply }) {
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState(null); // {description, source, reason, model}

  const generate = async () => {
    if (!form.name?.trim()) return toast.error("Enter the product name first");
    setLoading(true);
    try {
      const result = await postAi(
        "/api/ai/description",
        {
          name: form.name.trim(),
          category: categoryName || undefined,
          brand: brandName || undefined,
          price: Number(form.price) > 0 ? Number(form.price) : undefined,
          salePrice: Number(form.salePrice) > 0 ? Number(form.salePrice) : undefined,
          sizes: form.sizes?.length ? form.sizes : undefined,
          colors: form.colors?.length ? form.colors : undefined,
          tags: form.tags || undefined,
        },
        () => auth?.currentUser?.getIdToken()
      );
      setSuggestion(result);
    } catch (err) {
      toast.error(err.message || "Could not generate a description");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={generate}
        disabled={loading}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-200 text-sm font-medium disabled:opacity-60"
      >
        <Sparkles className="w-4 h-4" />
        {loading ? "Generating…" : "Generate description (AI)"}
      </button>

      {suggestion && (
        <div className="mt-2 rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-900/10 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-200 dark:bg-purple-800 text-purple-900 dark:text-purple-100">
              {aiSourceLabel(suggestion.source, suggestion.reason, suggestion.model)}
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              Suggestion only — review before applying
            </span>
          </div>
          <p className="mt-2 text-sm text-gray-800 dark:text-gray-100 whitespace-pre-wrap">
            {suggestion.description}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 text-white text-sm font-medium"
              onClick={() => {
                onApply(suggestion.description);
                setSuggestion(null);
                toast.success("Description applied — check it, then save the product");
              }}
            >
              <Check className="w-4 h-4" /> Apply to description
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 text-sm font-medium"
              onClick={() => setSuggestion(null)}
            >
              <X className="w-4 h-4" /> Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
