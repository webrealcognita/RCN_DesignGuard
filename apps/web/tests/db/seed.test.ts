import { afterAll, beforeAll, expect, test } from "vitest";
import { db } from "@/lib/db";
import { normaliseJobRef } from "@/lib/jobRef";
import { assertSeedPassword, seed } from "../../prisma/seed";

const PW = "test-password-123";
beforeAll(async () => { await seed(db, PW); }, 30_000);
afterAll(async () => { await db.$disconnect(); });

test("seed is idempotent", async () => {
  await seed(db, PW);
  await seed(db, PW);
  expect(await db.job.count()).toBe(10);
  expect(await db.user.count()).toBe(8);
  expect(await db.permission.count()).toBe(29);
}, 30_000);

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
  expect(by.reviewer).toHaveLength(29);
  expect(by.drafter).toEqual(["designguard.assess", "designguard.library.view", "designguard.rules.edit", "designguard.view", "intel.view", "jobs.create", "jobs.view",
    "l2h.edit", "l2h.view", "qg.draft", "qg.view"]);
  // Team roles: each does its part of the flow only.
  expect(by["drafting-team"]).toEqual(["designguard.assess", "designguard.view", "intel.view", "jobs.view", "l2h.view", "qg.draft", "qg.view"]);
  expect(by["design-manager"]).toEqual(["audit.view", "designguard.assess", "designguard.guide.verify", "designguard.library.view",
    "designguard.rules.edit", "designguard.view", "est.view", "intel.sync", "intel.view", "jobs.create", "jobs.view", "l2h.edit", "l2h.review", "l2h.view",
    "qg.intake", "qg.kb.edit", "qg.lead", "qg.view"]);
  // AI Estimating: estimators prepare and approve estimates, read DesignGuard's drawing figures and see markup rounds.
  expect(by["estimator"]).toEqual(["designguard.view", "est.edit", "est.review", "est.view", "intel.view", "jobs.view", "l2h.edit", "l2h.view", "qg.view"]);
  expect(by["qa-reviewer"]).toEqual(["audit.view", "designguard.accuracy.run", "designguard.action.signoff", "designguard.assess", "designguard.guide.publish",
    "designguard.guide.verify", "designguard.library.view", "designguard.rules.validate", "designguard.view", "intel.sync", "intel.view", "jobs.view", "l2h.review",
    "l2h.view", "qg.accuracy.run", "qg.kb.edit", "qg.kb.review", "qg.signoff", "qg.view"]);
  // Only the QA Reviewer (and the administrator) runs the Quality Gate AI accuracy check and reviews knowledge entries.
  for (const k of ["drafter", "estimator", "drafting-team", "design-manager", "intake-coordinator"]) {
    expect(by[k]).not.toContain("qg.accuracy.run");
    expect(by[k]).not.toContain("qg.kb.review");
  }
  // Knowledge entries are written by the Design Manager and the QA Reviewer only.
  for (const k of ["drafter", "estimator", "drafting-team", "intake-coordinator"]) expect(by[k]).not.toContain("qg.kb.edit");
  // Quality Gate intake: logs client redlines and gets client approval; nothing else.
  expect(by["intake-coordinator"]).toEqual(["intel.view", "jobs.view", "qg.intake", "qg.view"]);
  // AI Intelligence Engine: everyone searches it; only the Design Manager and QA Reviewer refresh it.
  for (const k of ["drafter", "estimator", "drafting-team", "intake-coordinator"]) expect(by[k]).not.toContain("intel.sync");
  for (const k of ["drafting-team", "design-manager"]) {
    expect(by[k]).not.toContain("designguard.action.signoff");
    expect(by[k]).not.toContain("designguard.guide.publish");
    expect(by[k]).not.toContain("designguard.rules.validate");
    expect(by[k]).not.toContain("designguard.accuracy.run");
  }
  // Land-to-Home: sales consultants assess lots and create the job; product ranges are reviewed by the Design Manager
  // or QA Reviewer only (a second person); nobody else reviews them.
  expect(by["sales-consultant"]).toEqual(["est.view", "intel.view", "jobs.create", "jobs.view", "l2h.edit", "l2h.view"]);
  for (const k of ["drafter", "estimator", "drafting-team", "intake-coordinator", "sales-consultant"]) expect(by[k]).not.toContain("l2h.review");
  // The drafting team works jobs only: no rule library, sources or accuracy.
  expect(by["drafting-team"]).not.toContain("designguard.library.view");
});

test("a name changed on the profile page survives a re-seed", async () => {
  await db.user.update({ where: { email: "qa@rcn.test" }, data: { name: "Quinn Q (training)" } });
  await seed(db, PW);
  expect((await db.user.findUniqueOrThrow({ where: { email: "qa@rcn.test" } })).name).toBe("Quinn Q (training)");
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
