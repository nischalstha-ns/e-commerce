"use client";

import { Star } from "lucide-react";
import { reviewDisplayName, reviewIsVerified } from "@/lib/cms/storefront";

/** Real reviews only — no sample reviews, no invented rating breakdown. */

export const Rating = ({ rating, ratingCount }) => {
  const value = Number(rating) || 0;
  if (value <= 0) return null;
  return (
    <span className="inline-flex items-center" aria-label={`Rated ${value.toFixed(1)} out of 5`}>
      <span className="flex items-center text-orange-400">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            className={`w-4 h-4 ${i <= Math.round(value) ? "fill-current" : "text-gray-300 dark:text-gray-600"}`}
          />
        ))}
      </span>
      <span className="text-sm text-gray-500 dark:text-gray-400 ml-1.5 font-medium">
        {value.toFixed(1)}
      </span>
      {ratingCount > 0 && (
        <span className="text-sm text-gray-400 dark:text-gray-500 ml-1">({ratingCount})</span>
      )}
    </span>
  );
};

function reviewDate(review) {
  const v = review.createdAt || review.timestampCreate || review.date;
  if (!v) return "";
  const d = v.seconds ? new Date(v.seconds * 1000) : new Date(v);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString() : "";
}

export const ReviewCard = ({ review }) => (
  <div className="bg-white dark:bg-gray-800 p-5 rounded-xl border border-gray-200/80 dark:border-gray-700 flex items-start space-x-4 h-full theme-transition">
    <div
      className="w-12 h-12 shrink-0 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold"
      aria-hidden="true"
    >
      {reviewDisplayName(review).charAt(0).toUpperCase()}
    </div>
    <div>
      <div className="flex flex-wrap items-center mb-1 gap-x-2">
        <h5 className="font-bold text-gray-900 dark:text-gray-100">
          {reviewDisplayName(review)}
        </h5>
        <Rating rating={review.rating} />
      </div>
      {reviewIsVerified(review) && (
        <p className="text-sm text-green-600 dark:text-green-400 font-semibold mb-2">
          Verified purchase
        </p>
      )}
      {review.title && (
        <p className="font-semibold text-gray-900 dark:text-gray-100">{review.title}</p>
      )}
      <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">{review.comment}</p>
      {reviewDate(review) && (
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">{reviewDate(review)}</p>
      )}
    </div>
  </div>
);

export const RatingBreakdownCard = ({ reviews = [] }) => {
  const rated = reviews.filter((r) => Number(r.rating) >= 1 && Number(r.rating) <= 5);
  if (rated.length === 0) {
    return (
      <div className="bg-white dark:bg-gray-800 p-5 rounded-xl border border-gray-200/80 dark:border-gray-700 theme-transition">
        <p className="font-semibold text-gray-900 dark:text-gray-100">No ratings yet</p>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          Ratings appear here after customers review this product.
        </p>
      </div>
    );
  }
  const average = rated.reduce((s, r) => s + Number(r.rating), 0) / rated.length;
  return (
    <div className="bg-white dark:bg-gray-800 p-5 rounded-xl border border-gray-200/80 dark:border-gray-700 theme-transition">
      <div className="flex items-center mb-2">
        <Rating rating={average} />
        <span className="ml-2 font-bold text-lg text-gray-900 dark:text-gray-100">
          {average.toFixed(1)} out of 5
        </span>
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
        {rated.length} customer {rated.length === 1 ? "rating" : "ratings"}
      </p>
      <div className="space-y-1.5">
        {[5, 4, 3, 2, 1].map((stars) => {
          const count = rated.filter((r) => Math.round(Number(r.rating)) === stars).length;
          const percent = Math.round((count / rated.length) * 100);
          return (
            <div key={stars} className="flex items-center gap-2 text-sm">
              <span className="text-gray-600 dark:text-gray-400">{stars}</span>
              <Star className="w-4 h-4 text-orange-400 fill-current" />
              <div className="w-full bg-gray-200 dark:bg-gray-600 rounded-full h-1.5">
                <div
                  className="bg-orange-400 h-1.5 rounded-full transition-all duration-300"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <span className="text-gray-600 dark:text-gray-400 w-8 text-right">{percent}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default function ProductReviews({ reviews = [] }) {
  if (!reviews.length) {
    return (
      <div className="text-center py-6">
        <p className="text-gray-600 dark:text-gray-400">No reviews yet</p>
        <p className="text-sm text-gray-500 mt-2">Be the first to review this product.</p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-1">
        <RatingBreakdownCard reviews={reviews} />
      </div>
      <div className="lg:col-span-2 space-y-4">
        {reviews.map((review) => (
          <ReviewCard key={review.id} review={review} />
        ))}
      </div>
    </div>
  );
}
