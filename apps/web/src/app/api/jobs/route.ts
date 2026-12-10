import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { err } from "@/lib/dgRoute";
import { validateNewJob } from "@/lib/newJob";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Create a job (until jobs come from RDMS). Customer is found by exact name or created; client stays unset. */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "jobs.create")) return err("No access", 403);
  const v = validateNewJob(await req.json().catch(() => null));
  if (!v.ok) return err(v.error, 400);
  const j = v.value;
  const taken = () => err(`Job number ${j.jobRef} is already in use.`, 409);
  if (await db.job.findUnique({ where: { jobRef: j.jobRef }, select: { id: true } })) return taken();
  try {
    const customer = await db.customer.upsert({ where: { name: j.customer }, update: {}, create: { name: j.customer } });
    await db.job.create({
      data: {
        jobRef: j.jobRef, title: j.title, customerId: customer.id, address: j.address,
        suburb: j.suburb, state: j.state, postcode: j.postcode, lot: j.lot,
      },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return taken();
    throw e;
  }
  await audit("job.create", { userId: s.userId, jobRef: j.jobRef });
  return NextResponse.json({ jobRef: j.jobRef }, { status: 201 });
}
