import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { err } from "@/lib/dgRoute";
import { validateDisplayName } from "@/lib/profile";

export const dynamic = "force-dynamic";

/** Change the signed-in user's display name. Records signed earlier keep the name used at the time. */
export async function PATCH(req: Request) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const v = validateDisplayName(body?.name);
  if (!v.ok) return err(v.error, 400);
  if (v.value !== s.name) {
    await db.user.update({ where: { id: s.userId }, data: { name: v.value } });
    await audit("user.rename", { userId: s.userId, detail: { from: s.name, to: v.value } });
  }
  return NextResponse.json({ name: v.value });
}
