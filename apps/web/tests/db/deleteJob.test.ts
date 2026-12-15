import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/lib/db";
import { seed } from "../../prisma/seed";

const mockSession = vi.hoisted(() => ({ current: null as unknown }));
const engine = vi.hoisted(() => ({
  project: null as { id: string } | null, fail: false, deleted: [] as string[], qgFail: false, qgDeleted: [] as string[],
  estFail: false, estDeleted: [] as string[], l2hFail: false, l2hDeleted: [] as string[],
}));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => mockSession.current }));
vi.mock("@/lib/designguard", () => ({
  getJobProject: async () => {
    if (engine.fail) throw new Error("engine down");
    return engine.project;
  },
  deleteProject: async (id: string) => { engine.deleted.push(id); },
}));
vi.mock("@/lib/qg", () => ({
  deleteJobRounds: async (ref: string) => {
    if (engine.qgFail) throw new Error("quality gate down");
    engine.qgDeleted.push(ref);
    return [];
  },
}));
vi.mock("@/lib/est", () => ({
  deleteJobEstimates: async (ref: string) => {
    if (engine.estFail) throw new Error("estimating down");
    engine.estDeleted.push(ref);
  },
}));
vi.mock("@/lib/l2h", () => ({
  deleteJobAssessments: async (ref: string) => {
    if (engine.l2hFail) throw new Error("land-to-home down");
    engine.l2hDeleted.push(ref);
  },
}));

import { DELETE } from "@/app/api/jobs/[ref]/route";

const REF = "Z9-0002-26";
const CHILD = "Z9-0003-26";
const del = (ref = REF) => DELETE(new Request(`http://web.test/api/jobs/${ref}`, { method: "DELETE" }), { params: { ref } });

async function sessionFor(email: string) {
  const u = await db.user.findUniqueOrThrow({ where: { email }, include: { role: { include: { permissions: true } } } });
  mockSession.current = {
    userId: u.id, name: u.name, email: u.email, roleName: u.role.name,
    permissions: u.role.permissions.map((p) => p.permissionKey),
  };
}

async function cleanUp() {
  await db.job.updateMany({ where: { jobRef: { in: [REF, CHILD] } }, data: { revisionOfId: null } });
  const jobs = await db.job.findMany({ where: { jobRef: { in: [REF, CHILD] } }, select: { id: true } });
  await db.file.deleteMany({ where: { jobId: { in: jobs.map((j) => j.id) } } });
  await db.job.deleteMany({ where: { jobRef: { in: [REF, CHILD] } } });
  await db.auditLog.deleteMany({ where: { jobRef: { in: [REF, CHILD] } } });
}

async function makeJob(jobRef = REF, revisionOfId?: string) {
  const customer = await db.customer.findFirstOrThrow();
  return db.job.create({
    data: { jobRef, title: "Delete me", customerId: customer.id, address: "1 Test St", suburb: "Testville", state: "QLD", postcode: "4000", revisionOfId },
  });
}

beforeAll(async () => { await seed(db, "test-password-123"); });
afterAll(async () => { await cleanUp(); await db.$disconnect(); });
beforeEach(async () => {
  await cleanUp();
  Object.assign(engine, { project: null, fail: false, deleted: [], qgFail: false, qgDeleted: [], estFail: false, estDeleted: [], l2hFail: false, l2hDeleted: [] });
  await sessionFor("reviewer@rcn.test");
});

test("reviewer deletes the job, its files, its DesignGuard project, Quality Gate rounds, estimates and lot assessments, and the deletion is recorded", async () => {
  const job = await makeJob();
  const reviewer = await db.user.findUniqueOrThrow({ where: { email: "reviewer@rcn.test" } });
  await db.file.create({ data: { jobId: job.id, key: `jobs/${REF}/f1`, name: "a.pdf", contentType: "application/pdf", size: 1, uploadedById: reviewer.id } });
  engine.project = { id: "p-1" };
  const res = await del();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ deleted: REF });
  expect(engine.deleted).toEqual(["p-1"]);
  expect(engine.qgDeleted).toEqual([REF]);
  expect(engine.estDeleted).toEqual([REF]);
  expect(engine.l2hDeleted).toEqual([REF]);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(0);
  expect(await db.file.count({ where: { jobId: job.id } })).toBe(0);
  expect(await db.auditLog.count({ where: { action: "job.delete", jobRef: REF } })).toBe(1);
});

test("a job with revisions is refused", async () => {
  const parent = await makeJob();
  await makeJob(CHILD, parent.id);
  const res = await del();
  expect(res.status).toBe(409);
  expect((await res.json()).error).toContain(CHILD);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(1);
});

test("engine unreachable: nothing is deleted", async () => {
  await makeJob();
  engine.fail = true;
  expect((await del()).status).toBe(502);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(1);
});

test("Quality Gate unreachable: the job and its files stay", async () => {
  await makeJob();
  engine.qgFail = true;
  const res = await del();
  expect(res.status).toBe(502);
  expect((await res.json()).error).toMatch(/Quality Gate/);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(1);
});

test("AI Estimating unreachable: the job stays", async () => {
  await makeJob();
  engine.estFail = true;
  const res = await del();
  expect(res.status).toBe(502);
  expect((await res.json()).error).toMatch(/AI Estimating/);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(1);
});

test("Land-to-Home unreachable: the job stays", async () => {
  await makeJob();
  engine.l2hFail = true;
  const res = await del();
  expect(res.status).toBe(502);
  expect((await res.json()).error).toMatch(/Land-to-Home/);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(1);
});

test("drafter has no delete permission; unknown job is 404; no session is 401", async () => {
  await makeJob();
  await sessionFor("drafter@rcn.test");
  expect((await del()).status).toBe(403);
  await sessionFor("reviewer@rcn.test");
  expect((await del("Z9-0999-26")).status).toBe(404);
  mockSession.current = null;
  expect((await del()).status).toBe(401);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(1);
});
