// Cloudinary uploads go through the authenticated server route
// (/api/upload: RBAC + magic-byte validation + rate limit; the Cloudinary
// secret stays server-side). The old unsigned-preset direct upload was
// removed: a public preset name let anyone upload to the cloud account
// bypassing auth and file validation. Do not re-add it.
import { auth } from "../firestore/firebase";

async function uploadViaServer(file, folder, purpose) {
  const token = auth?.currentUser
    ? await auth.currentUser.getIdToken().catch(() => null)
    : null;
  if (!token) throw new Error("Please sign in to upload");
  const safeFolder = String(folder || "uploads").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 64) || "uploads";
  const form = new FormData();
  form.append("file", file);
  form.append("folder", safeFolder);
  if (purpose) form.append("purpose", purpose);
  const res = await fetch("/api/upload", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.url) throw new Error(body.error || `Upload failed (${res.status})`);
  return { url: body.url, secure_url: body.url, format: body.format, width: body.width, height: body.height };
}

export const uploadToCloudinary = async (file, options = {}) =>
  uploadViaServer(file, options.folder || "uploads", options.purpose);

export const uploadProfilePhoto = async (file) =>
  uploadViaServer(file, "profiles", "profile");

export const uploadProductImage = async (file, folder = "products") =>
  uploadViaServer(file, folder);

export const uploadCategoryImage = async (file) =>
  uploadViaServer(file, "categories");

// Generate Cloudinary URLs with transformations (read-only URL building).
export const generateImageUrl = (publicId, transformation = '') => {
    const baseUrl = `https://res.cloudinary.com/${process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME}/image/upload`;
    return transformation ? `${baseUrl}/${transformation}/${publicId}` : `${baseUrl}/${publicId}`;
};

export const getImageVariants = (publicId) => {
    const baseUrl = `https://res.cloudinary.com/${process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME}/image/upload`;
    return {
        thumbnail: `${baseUrl}/c_fill,w_150,h_150,q_auto:good,f_auto/${publicId}`,
        small: `${baseUrl}/c_fill,w_400,h_400,q_auto:good,f_auto/${publicId}`,
        medium: `${baseUrl}/c_limit,w_800,h_800,q_auto:good,f_auto/${publicId}`,
        large: `${baseUrl}/c_limit,w_1200,h_1200,q_auto:best,f_auto/${publicId}`,
        original: `${baseUrl}/${publicId}`
    };
};
