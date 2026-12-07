import { afterAll, beforeAll, expect, test } from "vitest";
import { db } from "@/lib/db";
import { getJob, listJobs, type JobRow } from "@/lib/jobs";
import { seed } from "../../prisma/seed";

beforeAll(async () => { await seed(db, "test-password-123"); });
afterAll(async () => { await db.$disconnect(); });

const refs = (rows: JobRow[]) => rows.map((r) => r.jobRef);

test("lists and searches jobs", async () => {
  expect(refs(await listJobs())).toEqual([
    "A1-0001-26", "A1-0001-26-AV1", "A1-0002-26",
    "A1-0101-26", "A1-0102-26", "A1-0103-26", "A1-0104-26", "A1-0105-26", "A1-0106-26", "A1-0107-26",
  ]);
  expect(refs(await listJobs("sampleton"))).toEqual(["A1-0001-26", "A1-0001-26-AV1"]);
  expect(refs(await listJobs("builder two"))).toEqual(["A1-0002-26"]);
  expect(refs(await listJobs("jordan"))).toEqual(["A1-0002-26"]);
  expect(await listJobs("   ")).toHaveLength(10);
  expect(await listJobs("A1", 2)).toHaveLength(2);
});

test("gets a job with revisions", async () => {
  const j = await getJob("A1-0001-26");
  expect(j?.customer).toBe("Sample Builder One (training)");
  expect(j?.revisions).toEqual([{ jobRef: "A1-0001-26-AV1", revisionKind: "amendment" }]);
  expect((await getJob("A1-0001-26-AV1"))?.revisionOf).toBe("A1-0001-26");
  expect(await getJob("A1-9999-26")).toBeNull();
});
