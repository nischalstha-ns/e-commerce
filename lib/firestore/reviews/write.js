"use client";

import { db } from "../firebase";
import {
  addDoc,
  collection,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";

const VALID_STATUSES = ["pending", "approved", "rejected"];

/**
 * Customer review submission. Firestore rules require a signed-in user
 * whose uid matches userId; new reviews start "pending" for admin
 * moderation and are never auto-approved or marked verified.
 */
export async function createReview({
  productId,
  productName = "",
  userId,
  userName = "",
  userEmail = "",
  rating,
  title = "",
  comment = "",
}) {
  if (!db) throw new Error("Database unavailable");
  if (!productId) throw new Error("Product is required");
  if (!userId) throw new Error("Please sign in to write a review");
  const cleanRating = Math.round(Number(rating));
  if (!Number.isFinite(cleanRating) || cleanRating < 1 || cleanRating > 5) {
    throw new Error("Please choose a rating from 1 to 5 stars");
  }
  const cleanComment = String(comment || "").trim().slice(0, 2000);
  if (cleanComment.length < 3) throw new Error("Please write a short review");

  const ref = await addDoc(collection(db, "reviews"), {
    productId: String(productId),
    productName: String(productName || "").slice(0, 200),
    userId: String(userId),
    userName: String(userName || "Customer").trim().slice(0, 120) || "Customer",
    userEmail: String(userEmail || "").slice(0, 160),
    rating: cleanRating,
    title: String(title || "").trim().slice(0, 160),
    comment: cleanComment,
    status: "pending",
    verified: false,
    createdAt: serverTimestamp(),
    timestampCreate: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return { success: true, id: ref.id };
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
