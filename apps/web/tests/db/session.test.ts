import { afterAll, beforeAll, expect, test } from "vitest";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getSessionFromToken, signIn } from "@/lib/auth/session";
import { seed } from "../../prisma/seed";

const PW = "test-password-123";
const BAD = { ok: false, error: "Email or password is incorrect." };
beforeAll(async () => { await seed(db, PW); });
afterAll(async () => { await db.$disconnect(); });

async function login(email: string) {
  const r = await signIn(email, PW);
  if (!r.ok) throw new Error("sign-in failed");
  return r.token;
}

test("email is normalised", async () => expect((await signIn("  Reviewer@RCN.test ", PW)).ok).toBe(true));

test("wrong password and unknown email give the same error", async () => {
  expect(await signIn("reviewer@rcn.test", "nope")).toEqual(BAD);
  expect(await signIn("nobody@rcn.test", PW)).toEqual(BAD);
});

test("second sign-in ends the first session", async () => {
  const a = await signIn("drafter@rcn.test", PW);
  const b = await signIn("drafter@rcn.test", PW);
  expect(await getSessionFromToken(a.ok ? a.token : "")).toBeNull();
  expect(await getSessionFromToken(b.ok ? b.token : "")).not.toBeNull();
});

test("permissions are read live", async () => {
  const token = await login("drafter@rcn.test");
  expect((await getSessionFromToken(token))!.permissions).toContain("designguard.view");
  const user = await db.user.findUniqueOrThrow({ where: { email: "drafter@rcn.test" } });
  const where = { roleId_permissionKey: { roleId: user.roleId, permissionKey: "designguard.view" } };
  await db.rolePermission.delete({ where });
  try {
    expect((await getSessionFromToken(token))!.permissions).not.toContain("designguard.view");
  } finally {
    await db.rolePermission.create({ data: { roleId: user.roleId, permissionKey: "designguard.view" } });
  }
  expect((await getSessionFromToken(token))!.permissions).toContain("designguard.view");
});

test("deactivated user is signed out", async () => {
  const token = await login("estimator@rcn.test");
  await db.user.update({ where: { email: "estimator@rcn.test" }, data: { active: false } });
  try {
    expect(await getSessionFromToken(token)).toBeNull();
    expect(await signIn("estimator@rcn.test", PW)).toEqual(BAD);
  } finally {
    await db.user.update({ where: { email: "estimator@rcn.test" }, data: { active: true } });
  }
});

test("estimator permissions", async () => {
  const s = await getSessionFromToken(await login("estimator@rcn.test"));
  expect(can(s, "jobs.view")).toBe(true);
  expect(can(s, "designguard.view")).toBe(true);
  expect(can(s, "est.review")).toBe(true);
  expect(can(s, "designguard.assess")).toBe(false);
  expect(can(null, "jobs.view")).toBe(false);
});

test("sign-in attempts are audited", async () => {
  await login("reviewer@rcn.test");
  await signIn("audit-probe@rcn.test", "nope");
  const user = await db.user.findUniqueOrThrow({ where: { email: "reviewer@rcn.test" } });
  expect(await db.auditLog.count({ where: { action: "auth.sign_in", userId: user.id } })).toBeGreaterThan(0);
  const failed = await db.auditLog.findFirst({ where: { action: "auth.sign_in_failed" }, orderBy: { id: "desc" } });
  expect(failed?.detail).toEqual({ email: "audit-probe@rcn.test" });
});
