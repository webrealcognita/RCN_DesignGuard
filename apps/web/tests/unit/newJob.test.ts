import { describe, expect, test } from "vitest";
import { validateNewJob } from "@/lib/newJob";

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
    expect(err({ jobRef: "" })).toMatch(/Job number/);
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
