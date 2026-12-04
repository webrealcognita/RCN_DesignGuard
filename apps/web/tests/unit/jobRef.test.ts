import { describe, expect, test } from "vitest";
import { jobRefFromParam, normaliseJobRef, parseJobRef } from "@/lib/jobRef";

describe("jobRef", () => {
  test("normalises", () => {
    expect(normaliseJobRef(" a1-0001-26 ")).toBe("A1-0001-26");
  });
  test("parses revisions", () => {
    expect(parseJobRef("A1-0001-26-AV1")).toEqual({ base: "A1-0001-26", kind: "amendment", number: 1 });
    expect(parseJobRef("A1-0001-26-C2")).toEqual({ base: "A1-0001-26", kind: "correction", number: 2 });
    expect(parseJobRef("A1-0001-26-CT1")).toEqual({ base: "A1-0001-26", kind: "continuation", number: 1 });
    expect(parseJobRef("A1-0002-26")).toEqual({ base: "A1-0002-26", kind: null, number: null });
  });
  test("rejects bad refs", () => {
    for (const bad of ["A1-1-26", "A1-0001-2026", "../x", "A1-0001-26-X1", "A1-0001-26-AV", ""]) {
      expect(normaliseJobRef(bad)).toBeNull();
    }
  });
  test("decodes route params safely", () => {
    expect(jobRefFromParam("a1-0001-26")).toBe("A1-0001-26");
    expect(jobRefFromParam("A1-0001-26%20")).toBe("A1-0001-26");
    expect(jobRefFromParam("%E0%A4%A")).toBeNull();
    expect(jobRefFromParam("..%2Fx")).toBeNull();
  });
});
