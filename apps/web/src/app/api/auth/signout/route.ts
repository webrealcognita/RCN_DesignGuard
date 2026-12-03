import { NextResponse } from "next/server";
import { getSession, signOut } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth/token";

export async function POST(req: Request) {
  const s = await getSession();
  if (s) await signOut(s);
  const res = NextResponse.redirect(new URL("/signin", req.url), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
