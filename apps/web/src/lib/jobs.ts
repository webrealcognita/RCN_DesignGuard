import type { RevisionKind } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export type JobRow = {
  jobRef: string;
  title: string;
  address: string;
  suburb: string;
  state: string;
  customer: string;
  client: string | null;
  revisionKind: RevisionKind | null;
  updatedAt: Date;
};

export type JobDetail = JobRow & {
  postcode: string;
  lot: string | null;
  status: string;
  revisionOf: string | null;
  revisions: { jobRef: string; revisionKind: RevisionKind }[];
};

const include = { customer: true, client: true } as const;

function toRow(j: {
  jobRef: string; title: string; address: string; suburb: string; state: string;
  customer: { name: string }; client: { name: string } | null;
  revisionKind: RevisionKind | null; updatedAt: Date;
}): JobRow {
  return {
    jobRef: j.jobRef, title: j.title, address: j.address, suburb: j.suburb, state: j.state,
    customer: j.customer.name, client: j.client?.name ?? null,
    revisionKind: j.revisionKind, updatedAt: j.updatedAt,
  };
}

export async function listJobs(q?: string, take = 50): Promise<JobRow[]> {
  const term = q?.trim();
  const contains = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = term
    ? {
        OR: [
          { jobRef: contains(term) },
          { title: contains(term) },
          { address: contains(term) },
          { suburb: contains(term) },
          { customer: { name: contains(term) } },
          { client: { name: contains(term) } },
        ],
      }
    : {};
  const jobs = await db.job.findMany({ where, include, orderBy: { jobRef: "asc" }, take });
  return jobs.map(toRow);
}

function findOne(ref: string) {
  return db.job.findUnique({
    where: { jobRef: ref },
    include: {
      ...include,
      revisionOf: { select: { jobRef: true } },
      revisions: { select: { jobRef: true, revisionKind: true }, orderBy: { jobRef: "asc" } },
    },
  });
}

export async function getJob(ref: string): Promise<JobDetail | null> {
  const j = await findOne(ref);
  if (!j) return null;
  return {
    ...toRow(j),
    postcode: j.postcode,
    lot: j.lot,
    status: j.status,
    revisionOf: j.revisionOf?.jobRef ?? null,
    revisions: j.revisions.flatMap((r) => (r.revisionKind ? [{ jobRef: r.jobRef, revisionKind: r.revisionKind }] : [])),
  };
}
