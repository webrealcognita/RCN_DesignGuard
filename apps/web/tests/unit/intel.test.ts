import { expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { searchQuery } = await import("@/lib/intel");
const { namedAction } = await import("@/lib/moduleActions");

test("only known filters reach the AI Intelligence Engine", () => {
  const q = new URLSearchParams(searchQuery({ q: "  front setback ", client: "Acme Homes", category: "client", kind: "RULE", status: "REVIEWED" }).slice(1));
  expect(Object.fromEntries(q)).toEqual({ limit: "50", q: "front setback", client: "Acme Homes", category: "client", kind: "RULE", status: "REVIEWED" });
  const bad = new URLSearchParams(searchQuery({ category: "secret", kind: "x", status: "PASS", q: "" }).slice(1));
  expect(Object.fromEntries(bad)).toEqual({ limit: "50" });
  expect(new URLSearchParams(searchQuery({ q: "x".repeat(500) }).slice(1)).get("q")).toHaveLength(200);
});

test("refreshing the Engine is audited", () => {
  expect(namedAction("intel", "POST", "sync")).toMatchObject({ action: "intel.sync", event: false });
});
