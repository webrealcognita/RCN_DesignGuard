import { expect, test } from "vitest";
import type { DgRuleVersion } from "@/lib/dgTypes";
import { diffChanges, wroteVersion } from "@/lib/ruleForm";

const version = (over: Partial<DgRuleVersion> = {}): DgRuleVersion => ({
  id: 1, library_id: "l", rule_id: "r", version: 1, fields: {}, before: {}, status: "reviewed", effective_from: null,
  note: "n", log: [], created_by: "Dana", created_by_id: "u-dana", created_at: "2026-12-07T00:00:00", reviewed_by: null,
  reviewed_at: null, validated_by: null, validated_by_id: null, validated_on: null, ...over,
});

test("diffChanges sends a change back to the base value", () => {
  // Form showed the open value 8.5; the person set it back to 9.
  expect(diffChanges(["value", "title"], { value: "9", title: "T" }, { value: "8.5", title: "T" })).toEqual({ changes: { value: 9 } });
});

test("diffChanges skips untouched fields and rejects a non-numeric value", () => {
  expect(diffChanges(["value"], { value: "9" }, { value: "9" })).toEqual({ changes: {} });
  expect(diffChanges(["value"], { value: "abc" }, { value: "9" })).toEqual({ error: "Value must be a number." });
  expect(diffChanges(["value"], { value: " " }, { value: "9" })).toEqual({ error: "Value must be a number." });
});

test("wroteVersion: creator id, in-place editor, name fallback, other user", () => {
  expect(wroteVersion(version(), "u-dana", "Someone")).toBe(true);
  const edited = version({ log: [{ at: "x", by: "Eve", by_id: "u-eve", action: "propose" }] });
  expect(wroteVersion(edited, "u-eve", "Eve")).toBe(true);
  // Only propose entries count; a submit by the viewer does not make them an author.
  const submitted = version({ log: [{ at: "x", by: "Sam", by_id: "u-sam", action: "submit" }] });
  expect(wroteVersion(submitted, "u-sam", "Sam")).toBe(false);
  // Ids missing: compare names, ignoring case and spaces.
  const noIds = version({ created_by: "Dana Drafter", created_by_id: null });
  expect(wroteVersion(noIds, "u-x", " dana drafter ")).toBe(true);
  expect(wroteVersion(noIds, "u-x", "Riley")).toBe(false);
  expect(wroteVersion(version(), "u-riley", "Riley")).toBe(false);
});
