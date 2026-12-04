import { NextResponse } from "next/server";
import { getSession, signOut } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth/token";

export async function POST() {
  const s = await getSession();
  if (s) await signOut(s);
  // Relative Location: Next rewrites 127.0.0.1 to localhost in req.url, which would send the browser to another origin.
  const res = new NextResponse(null, { status: 303, headers: { Location: "/signin" } });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
