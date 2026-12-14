import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/token";

// Edge runtime: token check only. Permissions and the one-session rule are checked in session.ts.
export async function middleware(req: NextRequest) {
  if (await verifySession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  // Sign-out must work with an expired or tampered cookie: the route clears it and redirects to /signin.
  if (pathname === "/api/auth/signout") return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  // From req.url, not nextUrl: nextUrl turns 127.0.0.1 into localhost, another origin without the session cookie.
  // req.url keeps the browser's host because of skipMiddlewareUrlNormalize in next.config.mjs.
  const url = new URL("/signin", req.url);
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

// client/approve: the public client approval page and its API (token links, no sign-in).
// api/events/: the RDMS events feed (server-to-server, its own bearer token; see lib/events.ts).
export const config = { matcher: ["/((?!_next/|brand/|favicon\\.ico|icon\\.png|apple-icon\\.png|signin|client/approve/|api/client/approve/|api/events/).*)"] };
