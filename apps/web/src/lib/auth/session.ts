import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { SESSION_COOKIE, signSession, verifySession } from "@/lib/auth/token";

export type Session = { userId: string; name: string; email: string; roleName: string; permissions: string[] };

export const SIGN_IN_ERROR = "Email or password is incorrect." as const;

// bcrypt hash (cost 12) of a random string; compared when the email is unknown so timing matches.
const DUMMY_HASH = "$2b$12$smmkZGnUzet69/atZH6li.EpY2DCAN5VWNvWlnKubqeTN3opnPMly";

export async function signIn(
  email: string,
  password: string,
): Promise<{ ok: true; token: string } | { ok: false; error: typeof SIGN_IN_ERROR }> {
  const norm = email.trim().toLowerCase();
  const user = await db.user.findUnique({ where: { email: norm } });
  const match = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.active || !match) {
    await audit("auth.sign_in_failed", { detail: { email: norm } });
    return { ok: false, error: SIGN_IN_ERROR };
  }
  const sid = randomUUID();
  await db.user.update({ where: { id: user.id }, data: { sessionId: sid } });
  await audit("auth.sign_in", { userId: user.id });
  return { ok: true, token: await signSession({ sub: user.id, sid }) };
}

export async function getSessionFromToken(token: string | undefined): Promise<Session | null> {
  const claims = await verifySession(token);
  if (!claims) return null;
  const user = await db.user.findUnique({
    where: { id: claims.sub },
    include: { role: { include: { permissions: true } } },
  });
  if (!user || !user.active || user.sessionId !== claims.sid) return null;
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    roleName: user.role.name,
    permissions: user.role.permissions.map((p) => p.permissionKey),
  };
}

export function getSession(): Promise<Session | null> {
  return getSessionFromToken(cookies().get(SESSION_COOKIE)?.value);
}

export async function requireSession(path: string): Promise<Session> {
  const s = await getSession();
  if (!s) redirect(`/signin?next=${encodeURIComponent(path)}`);
  return s;
}

export async function signOut(s: Session): Promise<void> {
  await db.user.update({ where: { id: s.userId }, data: { sessionId: null } });
  await audit("auth.sign_out", { userId: s.userId });
}
