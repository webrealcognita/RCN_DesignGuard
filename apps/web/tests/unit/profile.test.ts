import { expect, test } from "vitest";
import { initials, validateDisplayName } from "@/lib/profile";

test("a display name is trimmed and its spaces collapsed", () => {
  expect(validateDisplayName("  Paul   Joshua  Carreon ")).toEqual({ ok: true, value: "Paul Joshua Carreon" });
});

test("too short, too long, markup and non-text names are refused", () => {
  expect(validateDisplayName(" P ").ok).toBe(false);
  expect(validateDisplayName("x".repeat(81)).ok).toBe(false);
  expect(validateDisplayName("<script>").ok).toBe(false);
  expect(validateDisplayName("Tab\u0007bell").ok).toBe(false);
  expect(validateDisplayName(42).ok).toBe(false);
  expect(validateDisplayName("x".repeat(80)).ok).toBe(true);
});

test("initials come from the first two words that start with a letter", () => {
  expect(initials("Riley Reviewer (training)")).toBe("RR");
  expect(initials("Élodie Ng")).toBe("ÉN");
  expect(initials("(x)")).toBe("");
});
