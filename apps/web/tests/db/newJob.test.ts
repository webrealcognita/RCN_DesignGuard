import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/lib/db";
import { seed } from "../../prisma/seed";

const mockSession = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => mockSession.current }));

import { POST } from "@/app/api/jobs/route";

const REF = "Z9-0001-26";
const body = { jobRef: REF, title: "New house", customer: "Brand New Customer", address: "5 Test Rd", suburb: "Testville", state: "QLD", postcode: "4000", lot: "7" };
const post = (b: unknown) => POST(new Request("http://web.test/api/jobs", { method: "POST", body: JSON.stringify(b) }));

async function sessionFor(email: string) {
  const u = await db.user.findUniqueOrThrow({ where: { email }, include: { role: { include: { permissions: true } } } });
  mockSession.current = {
    userId: u.id, name: u.name, email: u.email, roleName: u.role.name,
    permissions: u.role.permissions.map((p) => p.permissionKey),
  };
}

beforeAll(async () => { await seed(db, "test-password-123"); });
/** Leave the shared test database as the seed made it (other files count customers and jobs). */
async function cleanUp() {
  await db.job.deleteMany({ where: { jobRef: REF } });
  await db.auditLog.deleteMany({ where: { jobRef: REF } });
  await db.customer.deleteMany({ where: { name: body.customer } });
}
afterAll(async () => { await cleanUp(); await db.$disconnect(); });
beforeEach(async () => {
  await cleanUp();
  await sessionFor("reviewer@rcn.test");
});

test("creates a job with a new customer, no client, and records activity", async () => {
  const res = await post(body);
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ jobRef: REF });
  const job = await db.job.findUniqueOrThrow({ where: { jobRef: REF }, include: { customer: true } });
  expect(job).toMatchObject({ title: "New house", state: "QLD", postcode: "4000", lot: "7", clientId: null });
  expect(job.customer.name).toBe("Brand New Customer");
  expect(await db.auditLog.count({ where: { action: "job.create", jobRef: REF } })).toBe(1);
});

test("reuses an existing customer by exact name", async () => {
  const before = await db.customer.count();
  expect((await post({ ...body, customer: "Sample Builder One (training)" })).status).toBe(201);
  expect(await db.customer.count()).toBe(before);
});

test("a taken job number is a 409 with a clear message", async () => {
  expect((await post(body)).status).toBe(201);
  const res = await post(body);
  expect(res.status).toBe(409);
  expect((await res.json()).error).toBe(`Job number ${REF} is already in use.`);
});

test("without a job number the next free one of the year is given", async () => {
  const yy = String(new Date().getFullYear() % 100).padStart(2, "0");
  const res = await post({ ...body, jobRef: "" });
  expect(res.status).toBe(201);
  const { jobRef } = await res.json();
  expect(jobRef).toMatch(new RegExp(`^A1-\\d{4}-${yy}$`));
  const again = await post({ ...body, jobRef: undefined });
  const next = (await again.json()).jobRef;
  expect(Number(next.slice(3, 7))).toBe(Number(jobRef.slice(3, 7)) + 1);
  await db.auditLog.deleteMany({ where: { jobRef: { in: [jobRef, next] } } });
  await db.job.deleteMany({ where: { jobRef: { in: [jobRef, next] } } });
});

test("invalid input is a 400", async () => {
  expect((await post({ ...body, postcode: "12" })).status).toBe(400);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(0);
});

test("drafter can create; estimator gets 403; no session gets 401", async () => {
  await sessionFor("drafter@rcn.test");
  expect((await post(body)).status).toBe(201);
  await db.job.deleteMany({ where: { jobRef: REF } });
  await sessionFor("estimator@rcn.test");
  expect((await post(body)).status).toBe(403);
  expect(await db.job.count({ where: { jobRef: REF } })).toBe(0);
  mockSession.current = null;
  expect((await post(body)).status).toBe(401);
});
