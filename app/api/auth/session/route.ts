import { NextRequest, NextResponse } from "next/server";
import { verifyRequestToken } from "@/lib/saas/firebase-admin";
// Sets an httpOnly cookie middleware can see. Token verified server-side first;
// value is the Firebase ID token (1h life), refreshed by AuthContext.
export async function POST(request: NextRequest) {
  const uid = await verifyRequestToken(request).catch(() => null);
  if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const token = request.headers.get("authorization")!.substring(7);
  const res = NextResponse.json({ ok: true });
  res.cookies.set("firebase-auth-token", token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 3600,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set("firebase-auth-token", "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  res.cookies.set("__session", "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}
