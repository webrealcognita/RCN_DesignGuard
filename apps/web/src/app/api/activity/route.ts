import { NextResponse } from "next/server";
import { recentActivity } from "@/lib/activity";
import { getSession } from "@/lib/auth/session";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(s, "audit.view")) return NextResponse.json({ error: "No access" }, { status: 403 });
  return NextResponse.json(await recentActivity(20));
}
