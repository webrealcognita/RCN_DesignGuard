import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { listJobs } from "@/lib/jobs";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(s, "jobs.view")) return NextResponse.json({ error: "No access" }, { status: 403 });
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json([]);
  const jobs = await listJobs(q, 8);
  return NextResponse.json(jobs.map(({ jobRef, title, address, customer }) => ({ jobRef, title, address, customer })));
}
