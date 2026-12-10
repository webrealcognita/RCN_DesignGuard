import { afterAll, beforeAll, expect, test } from "vitest";
import { db } from "@/lib/db";
import { normaliseJobRef } from "@/lib/jobRef";
import { assertSeedPassword, seed } from "../../prisma/seed";

const PW = "test-password-123";
beforeAll(async () => { await seed(db, PW); });
afterAll(async () => { await db.$disconnect(); });

test("seed is idempotent", async () => {
  await seed(db, PW);
  await seed(db, PW);
  expect(await db.job.count()).toBe(10);
  expect(await db.user.count()).toBe(3);
  expect(await db.permission.count()).toBe(12);
});

test("every seeded name is labelled training", async () => {
  const names = [
    ...(await db.customer.findMany()).map((c) => c.name),
    ...(await db.client.findMany()).map((c) => c.name),
    ...(await db.user.findMany()).map((u) => u.name),
    ...(await db.job.findMany()).map((j) => j.title),
  ];
  expect(names.length).toBeGreaterThan(0);
  for (const n of names) expect(n).toMatch(/\(training\)$/);
});

test("job refs are RDMS format and revisions link", async () => {
  const jobs = await db.job.findMany({ include: { revisionOf: true } });
  for (const j of jobs) expect(normaliseJobRef(j.jobRef)).toBe(j.jobRef);
  const av1 = jobs.find((j) => j.jobRef === "A1-0001-26-AV1")!;
  expect(av1.revisionOf?.jobRef).toBe("A1-0001-26");
  expect(av1.revisionKind).toBe("amendment");
});

test("role permissions match the brief", async () => {
  const roles = await db.role.findMany({ include: { permissions: true } });
  const by = Object.fromEntries(roles.map((r) => [r.key, r.permissions.map((p) => p.permissionKey).sort()]));
  expect(by.reviewer).toHaveLength(12);
  expect(by.drafter).toEqual(["designguard.assess", "designguard.rules.edit", "designguard.view", "jobs.create", "jobs.view", "qg.view"]);
  expect(by.estimator).toEqual(["jobs.view"]);
});

test("tables live in the core schema", async () => {
  const rows = await db.$queryRaw<{ table_name: string }[]>`select table_name from information_schema.tables where table_schema = 'core'`;
  expect(rows.map((r) => r.table_name)).toEqual(
    expect.arrayContaining(["users", "roles", "permissions", "role_permissions", "customers", "clients", "jobs", "files", "audit_log", "events"]),
  );
});

test("short seed password refused", () => {
  expect(() => assertSeedPassword("short")).toThrow("at least 12");
});
