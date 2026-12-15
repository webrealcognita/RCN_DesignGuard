import { describe, expect, test } from "vitest";
import { jobRefPrefix, nextJobRef, validateNewJob } from "@/lib/newJob";

const ok = { jobRef: " a1-0123-26 ", title: "House", customer: " Acme ", address: "1 Main St", suburb: "Town", state: "vic", postcode: "3000", lot: "" };
const err = (o: object) => {
  const r = validateNewJob({ ...ok, ...o });
  return r.ok ? null : r.error;
};

describe("validateNewJob", () => {
  test("normalises a good job", () => {
    expect(validateNewJob(ok)).toEqual({
      ok: true,
      value: { jobRef: "A1-0123-26", title: "House", customer: "Acme", address: "1 Main St", suburb: "Town", state: "VIC", postcode: "3000", lot: null },
    });
  });
  test("job number: format, no revision suffix", () => {
    expect(err({ jobRef: "123" })).toMatch(/Job number/);
    expect(err({ jobRef: "A1-0123-26-AV1" })).toMatch(/Job number/);
  });
  test("a blank job number is left for the server to generate", () => {
    const r = validateNewJob({ ...ok, jobRef: "" });
    expect(r.ok && r.value.jobRef).toBeNull();
    const r2 = validateNewJob({ ...ok, jobRef: undefined });
    expect(r2.ok && r2.value.jobRef).toBeNull();
  });
  test("state and postcode", () => {
    expect(err({ state: "XX" })).toMatch(/State/);
    expect(err({ postcode: "300" })).toMatch(/Postcode/);
    expect(err({ postcode: "30a0" })).toMatch(/Postcode/);
  });
  test("required fields and lengths", () => {
    expect(err({ title: "  " })).toBe("Title is required.");
    expect(err({ customer: "" })).toBe("Customer name is required.");
    expect(err({ address: "x".repeat(121) })).toMatch(/Address/);
    expect(err({ lot: "x".repeat(41) })).toMatch(/Lot/);
    expect(validateNewJob(null).ok).toBe(false);
  });
});

describe("generated job numbers", () => {
  test("one past the highest base number of the year; other years, prefixes and revisions ignored", () => {
    expect(nextJobRef("A1", 2026, [])).toBe("A1-0001-26");
    expect(nextJobRef("A1", 2026, ["A1-0007-26", "A1-0012-26-AV1", "A1-0099-25", "B2-0500-26", "A1-0003-26"])).toBe("A1-0008-26");
    expect(nextJobRef("A1", 2027, ["A1-0007-26"])).toBe("A1-0001-27");
  });
  test("prefix from JOB_REF_PREFIX: a letter and a digit, else A1", () => {
    expect(jobRefPrefix("b3")).toBe("B3");
    expect(jobRefPrefix("")).toBe("A1");
    expect(jobRefPrefix("AB")).toBe("A1");
    expect(jobRefPrefix(undefined)).toBe("A1");
  });
});
