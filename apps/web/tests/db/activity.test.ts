import { afterAll, beforeAll, expect, test } from "vitest";
import { audit } from "@/lib/audit";
import { recentActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { seed } from "../../prisma/seed";

beforeAll(async () => { await seed(db, "test-password-123"); });
afterAll(async () => { await db.$disconnect(); });

test("newest first, labelled, with the user's name", async () => {
  const user = await db.user.findUniqueOrThrow({ where: { email: "reviewer@rcn.test" } });
  await audit("auth.sign_in_failed", { detail: { email: "nobody@rcn.test" } });
  await audit("auth.sign_out", { userId: user.id });
  await audit("auth.sign_in", { userId: user.id, jobRef: "A1-0001-26" });

  const [a, b, c] = await recentActivity();
  expect(a).toMatchObject({ action: "auth.sign_in", label: "Signed in", userName: "Riley Reviewer (training)", jobRef: "A1-0001-26" });
  expect(b).toMatchObject({ label: "Signed out", userName: "Riley Reviewer (training)", jobRef: null });
  expect(c).toMatchObject({ label: "Failed sign-in", userName: null });
  expect(a.at.getTime()).toBeGreaterThanOrEqual(b.at.getTime());
});

test("unknown actions keep their key; at most 20 by default", async () => {
  for (let i = 0; i < 21; i++) await audit("test.unlabelled");
  const items = await recentActivity();
  expect(items).toHaveLength(20);
  expect(items[0]).toMatchObject({ action: "test.unlabelled", label: "test.unlabelled" });
  expect(await recentActivity(2)).toHaveLength(2);
});
