import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { createJob } from "@/lib/createJob";
import { err } from "@/lib/dgRoute";
import { validateNewJob } from "@/lib/newJob";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Create a job (until jobs come from RDMS); see `createJob`. */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "jobs.create")) return err("No access", 403);
  const v = validateNewJob(await req.json().catch(() => null));
  if (!v.ok) return err(v.error, 400);
  const made = await createJob(v.value);
  if (!made.ok) return err(`Job number ${made.taken} is already in use.`, 409);
  await audit("job.create", { userId: s.userId, jobRef: made.jobRef });
  return NextResponse.json({ jobRef: made.jobRef }, { status: 201 });
}
