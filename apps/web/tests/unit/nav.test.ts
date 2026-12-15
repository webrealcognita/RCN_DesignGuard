import { expect, test } from "vitest";
import { navFor, railWanted, type NavGroup } from "@/lib/nav";
import { PERMISSION_KEYS } from "@/lib/permissions";

const labels = (g: NavGroup[]) => g.flatMap((x) => x.items.map((i) => i.label));
test("menu shows only permitted modules", () => {
  expect(labels(navFor(["jobs.view"]))).toEqual(["Jobs"]);
  expect(labels(navFor([...PERMISSION_KEYS]))).toEqual(["Jobs", "DesignGuard", "Quality Gate", "AI Estimating", "AI Rapid Estimate", "AI Intelligence Engine", "Land-to-Home"]);
  expect(labels(navFor(["jobs.view", "l2h.view"]))).toEqual(["Jobs", "Land-to-Home"]);
  expect(labels(navFor(["jobs.view", "est.view", "intel.view"]))).toEqual(["Jobs", "AI Estimating", "AI Rapid Estimate", "AI Intelligence Engine"]);
});

test("empty groups are dropped", () => {
  expect(navFor([]).map((g) => g.label)).toEqual([]);
  expect(navFor(["jobs.view"]).map((g) => g.label)).toEqual(["Workspace"]);
  expect(navFor(["intel.view"]).map((g) => g.label)).toEqual(["Modules"]);
});

test("icon rail: laptops by default, remembered choice on any desktop, never on tablets and phones", () => {
  expect(railWanted(1440, null)).toBe(false);
  expect(railWanted(1180, null)).toBe(true);
  expect(railWanted(861, null)).toBe(true);
  expect(railWanted(860, null)).toBe(false);
  expect(railWanted(1440, "rail")).toBe(true);
  expect(railWanted(1000, "open")).toBe(false);
  expect(railWanted(390, "rail")).toBe(false);
});
