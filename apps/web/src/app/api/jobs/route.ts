import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { err } from "@/lib/dgRoute";
import { jobRefPrefix, nextJobRef, validateNewJob } from "@/lib/newJob";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** The next free generated job number (PREFIX-NNNN-YY for this year). */
async function generatedRef(): Promise<string> {
  const prefix = jobRefPrefix();
  const yy = String(new Date().getFullYear() % 100).padStart(2, "0");
  const rows = await db.job.findMany({
    where: { jobRef: { startsWith: `${prefix}-`, endsWith: `-${yy}` } }, select: { jobRef: true },
  });
  return nextJobRef(prefix, new Date().getFullYear(), rows.map((r) => r.jobRef));
}

/**
 * Create a job (until jobs come from RDMS). Without a job number the next free one is given (two people saving at
 * once: the second takes the number after). Customer is found by exact name or created; client stays unset.
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "jobs.create")) return err("No access", 403);
  const v = validateNewJob(await req.json().catch(() => null));
  if (!v.ok) return err(v.error, 400);
  const j = v.value;
  const taken = (ref: string) => err(`Job number ${ref} is already in use.`, 409);
  if (j.jobRef && (await db.job.findUnique({ where: { jobRef: j.jobRef }, select: { id: true } }))) return taken(j.jobRef);
  const customer = await db.customer.upsert({ where: { name: j.customer }, update: {}, create: { name: j.customer } });
  for (let attempt = 0; ; attempt++) {
    const jobRef = j.jobRef ?? (await generatedRef());
    try {
      await db.job.create({
        data: {
          jobRef, title: j.title, customerId: customer.id, address: j.address,
          suburb: j.suburb, state: j.state, postcode: j.postcode, lot: j.lot,
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      if (j.jobRef || attempt >= 4) return taken(jobRef);
      continue;
    }
    await audit("job.create", { userId: s.userId, jobRef });
    return NextResponse.json({ jobRef }, { status: 201 });
  }
}
