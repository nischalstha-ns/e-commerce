import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";

// Admin-only provider check. Returns configured/reachable BOOLEANS only —
// never keys, emails, project ids, or any secret value.
export async function GET(request: NextRequest) {
  const uid = await verifyRequestToken(request).catch(() => null);
  if (!uid) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  let role = "customer";
  let firestoreReachable = false;
  try {
    const db = await getAdminDb();
    const snap = await db.collection("users").doc(uid).get();
    role = String(snap.data()?.role || "customer");
    if (["admin", "super_admin"].includes(role)) {
      await db.collection("products").limit(1).get();
      firestoreReachable = true;
    }
  } catch { /* reported via booleans below */ }
  if (!["admin", "super_admin"].includes(role))
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });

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
        uploadPresetConfigured: configured("NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET"),
      },
    },
  });
}
