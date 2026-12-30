"use client";

import { db, auth } from "../firebase";
import {
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";
import { validateGuestReview } from "@/lib/cms/storefront";

const VALID_STATUSES = ["pending", "approved", "rejected"];

/**
 * Guest or signed-in review submission via POST /api/reviews
 * (rate-limited, module-gated, always starts "pending" for admin
 * moderation; direct client Firestore creates are denied by rules).
 * Optional orderId + phone lets the server flag a verified purchase;
 * the phone itself is never stored on the review.
 */
export async function createReview({
  productId,
  userName = "",
  name = "",
  rating,
  comment = "",
  orderId = "",
  phone = "",
} = {}) {
  const checked = validateGuestReview({
    productId, name: name || userName, rating, comment, orderId, phone,
  });
  if (!checked.ok) throw new Error(checked.error);

  const token = auth?.currentUser
    ? await auth.currentUser.getIdToken().catch(() => null)
    : null;
  const response = await fetch("/api/reviews", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(checked.value),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Could not submit review");
  return { success: true, id: data.id || data.reviewId, status: data.status || "pending" };
}

export async function updateReviewStatus({ id, status, adminNote = null }) {
  if (!db) throw new Error("Database unavailable");
  if (!id) throw new Error("Review ID is required");
  if (!VALID_STATUSES.includes(status)) {
    throw new Error(`Invalid status. Must be one of: ${VALID_STATUSES.join(", ")}`);
  }

  await updateDoc(doc(db, "reviews", id), {
    status,
    ...(adminNote !== null ? { adminNote } : {}),
    updatedAt: serverTimestamp(),
  });
  return { success: true };
}

export async function deleteReview({ id }) {
  if (!db) throw new Error("Database unavailable");
  if (!id) throw new Error("Review ID is required");

  await deleteDoc(doc(db, "reviews", id));
  return { success: true };
}
