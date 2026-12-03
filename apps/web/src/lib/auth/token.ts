// Edge-safe: used by middleware. No Prisma, bcrypt or server-only imports here.
import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "rcn_session";

export type SessionClaims = { sub: string; sid: string };

function key(): Uint8Array {
  const secret = process.env.SESSION_SECRET ?? "";
  if (secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return new TextEncoder().encode(secret);
}

export async function signSession(c: SessionClaims, ttlSeconds = 28800): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid: c.sid })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(c.sub)
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(key());
}

export async function verifySession(t: string | undefined): Promise<SessionClaims | null> {
  if (!t) return null;
  try {
    const { payload } = await jwtVerify(t, key(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.sid !== "string") return null;
    return { sub: payload.sub, sid: payload.sid };
  } catch {
    return null;
  }
}
