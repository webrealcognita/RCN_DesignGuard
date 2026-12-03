import { expect, test } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

test("bcrypt cost 12 hash verifies only the right password", async () => {
  const hash = await hashPassword("correct-horse-123");
  expect(hash).toMatch(/^\$2[ab]\$12\$/);
  expect(await verifyPassword("correct-horse-123", hash)).toBe(true);
  expect(await verifyPassword("wrong-password-123", hash)).toBe(false);
});
