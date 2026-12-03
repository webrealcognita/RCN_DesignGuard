import { expect, test } from "vitest";
import { safeNext } from "@/lib/auth/safeNext";

test("keeps a local path", () => expect(safeNext("/jobs/A1-0001-26?q=x")).toBe("/jobs/A1-0001-26?q=x"));

test("rejects unsafe or sign-in targets", () => {
  for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "jobs", "", null, undefined, "/signin?next=/x", "/\t/evil.test", "/\n/evil.test", "/\r/evil.test", ["/a", "/b"]]) {
    expect(safeNext(bad)).toBe("/jobs");
  }
});
