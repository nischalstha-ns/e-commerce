import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/backup/admin-auth";

// Admin-only provider check. Returns configured/reachable BOOLEANS only —
// never keys, emails, project ids, or any secret value.
export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;
  let firestoreReachable = false;
  try {
    await auth.db.collection("products").limit(1).get();
    firestoreReachable = true;
  } catch { /* reported via booleans below */ }

  const configured = (...names: string[]) => names.every((n) => Boolean(process.env[n]));
  return NextResponse.json({
    success: true,
    timestamp: new Date().toISOString(),
    providers: {
      firestore: {
        configured: configured("FIREBASE_ADMIN_PRIVATE_KEY", "FIREBASE_ADMIN_CLIENT_EMAIL", "NEXT_PUBLIC_FIREBASE_PROJECT_ID"),
        reachable: firestoreReachable,
      },
      firebaseClient: {
        configured: configured("NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "NEXT_PUBLIC_FIREBASE_PROJECT_ID"),
      },
      stripe: {
        configured: configured("STRIPE_SECRET_KEY"),
        webhookConfigured: configured("STRIPE_WEBHOOK_SECRET"),
        publishableConfigured: configured("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"),
      },
      cloudinary: {
        configured: configured("NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME"),
        serverUploadConfigured: configured("CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"),
      },
    },
  });
}
