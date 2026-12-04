import { expect, test } from "vitest";
import { engineStatusLine } from "@/lib/engineStatusLine";

const ok = {
  ok: true as const,
  version: "0.1.0",
  states: { VIC: { councils: 1, estates: 2, stateRules: true }, WA: { councils: 3, estates: 0, stateRules: false } },
};

test("job state present", () =>
  expect(engineStatusLine(ok, "WA")).toBe("DesignGuard engine connected · v0.1.0 · WA: 3 council libraries, 0 estate libraries"));
test("job state absent from engine shows zeros", () =>
  expect(engineStatusLine(ok, "QLD")).toBe("DesignGuard engine connected · v0.1.0 · QLD: 0 council libraries, 0 estate libraries"));
test("no state lists all states", () =>
  expect(engineStatusLine(ok)).toBe(
    "DesignGuard engine connected · v0.1.0 · VIC: 1 council libraries, 2 estate libraries · WA: 3 council libraries, 0 estate libraries",
  ));
