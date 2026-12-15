import "server-only";
import { db } from "@/lib/db";
import { jobRefPrefix, nextJobRef, type NewJobInput } from "@/lib/newJob";

/** The next free generated job number (PREFIX-NNNN-YY for this year). */
async function generatedRef(): Promise<string> {
  const prefix = jobRefPrefix();
  const yy = String(new Date().getFullYear() % 100).padStart(2, "0");
  const rows = await db.job.findMany({
    where: { jobRef: { startsWith: `${prefix}-`, endsWith: `-${yy}` } }, select: { jobRef: true },
  });
  return nextJobRef(prefix, new Date().getFullYear(), rows.map((r) => r.jobRef));
}

export type CreatedJob = { ok: true; jobRef: string } | { ok: false; taken: string };

/**
 * Create a job (until jobs come from RDMS). Without a job number the next free one is given (two people saving at
 * once: the second takes the number after). Customer is found by exact name or created; client stays unset.
 */
export async function createJob(j: NewJobInput): Promise<CreatedJob> {
  if (j.jobRef && (await db.job.findUnique({ where: { jobRef: j.jobRef }, select: { id: true } }))) {
    return { ok: false, taken: j.jobRef };
  }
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
      return { ok: true, jobRef };
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      if (j.jobRef || attempt >= 4) return { ok: false, taken: jobRef };
    }
  }
}
