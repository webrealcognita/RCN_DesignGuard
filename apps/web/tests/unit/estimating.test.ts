import { expect, test } from "vitest";
import { matchRule } from "@/lib/dgProxy";
import { money, moneyDelta, parseNum, stateText } from "@/lib/estFormat";
import { DG_TO_RAPID, designguardSuggestions, roundsAfterApproval } from "@/lib/estLinks";
import { estQuery, EST_RULES } from "@/lib/estProxy";
import { namedAction } from "@/lib/moduleActions";

const ID = "0123456789abcdef0123456789abcdef";
const C = "fedcba9876543210fedcba9876543210";

test("proxy allow-list: permission per path; AI reads and DesignGuard figures have their own routes", () => {
  const rows: [string, string, string][] = [
    ["GET", "estimates", "est.view"],
    ["POST", "estimates", "est.edit"],
    ["PUT", `estimates/${ID}`, "est.edit"],
    ["POST", `estimates/${ID}/approve`, "est.review"],
    ["POST", `estimates/${ID}/candidates/${C}/apply`, "est.edit"],
    ["GET", `estimates/${ID}/boq.csv`, "est.view"],
    ["POST", `rate-libraries/${ID}/review`, "est.review"],
    ["PUT", `rapid/${ID}`, "est.edit"],
    ["POST", `rapid/${ID}/handover`, "est.edit"],
  ];
  for (const [method, path, perm] of rows) {
    const r = matchRule(EST_RULES, method, path.split("/"));
    expect(typeof r === "object" && r.perm, `${method} ${path}`).toBe(perm);
  }
  expect(matchRule(EST_RULES, "POST", ["estimates", ID, "ai", "read"])).toBe("not_found");
  expect(matchRule(EST_RULES, "POST", ["estimates", ID, "candidates"])).toBe("not_found");
  expect(matchRule(EST_RULES, "POST", ["rapid", ID, "designguard"])).toBe("not_found");
  expect(matchRule(EST_RULES, "DELETE", ["jobs", "A1-0001-26", "estimating"])).toBe("not_found");
  expect(matchRule(EST_RULES, "PATCH", ["estimates", ID])).toBe("method_not_allowed");
});

test("only a valid job_ref reaches the engine, and only on the list paths", () => {
  expect(estQuery("/api/estimates", "http://x/api/estimating/estimates?job_ref=A1-0001-26&x=1")).toBe("?job_ref=A1-0001-26");
  expect(estQuery("/api/estimates", "http://x/?job_ref=../../etc")).toBe("");
  expect(estQuery(`/api/estimates/${ID}`, "http://x/?job_ref=A1-0001-26")).toBe("");
});

test("approvals, forks and exports are audited events; edits are not", () => {
  expect(namedAction("est", "POST", `estimates/${ID}/approve`)).toMatchObject({ action: "est.approve", event: true });
  expect(namedAction("est", "GET", `estimates/${ID}/boq.csv`)).toMatchObject({ action: "est.export", event: true });
  expect(namedAction("est", "POST", `estimates/${ID}/ai/read`)).toMatchObject({ action: "est.ai.request" });
  expect(namedAction("est", "POST", `rapid/${ID}/handover`)).toMatchObject({ action: "est.rapid.handover", event: true });
  expect(namedAction("est", "POST", `rapid/${ID}/designguard`)).toMatchObject({ action: "est.rapid.designguard", event: false });
  expect(namedAction("est", "PUT", `estimates/${ID}`)).toBeNull();
  expect(namedAction("est", "PUT", `rapid/${ID}`)).toBeNull();
});

test("DesignGuard figures for a concept estimate: floor area and wall height only", () => {
  const items = designguardSuggestions({
    gross_floor_area_m2: { label: "GFA", unit: "m²", value: 212, source: "drawing" },
    wall_height_m: { label: "Wall height", unit: "m", value: 2.7, source: "drawing" },
    building_footprint_m2: { label: "Footprint", unit: "m²", value: 182.5, source: "drawing" },
  }, DG_TO_RAPID);
  expect(items.map((i) => [i.field, i.value])).toEqual([["ground", 212], ["groundHeight", 2.7]]);
  expect(items[0].reason).toMatch(/garage/);
});

test("DesignGuard figures become checked-later suggestions with their source", () => {
  const items = designguardSuggestions({
    building_footprint_m2: { label: "Footprint", unit: "m²", value: 182.5, source: "drawing", evidence: [{ source: "A101.pdf", page: 2 }] },
    site_area_m2: { label: "Site area", unit: "m²", value: 450, source: "drawing" },
  });
  expect(items.map((i) => i.field)).toEqual(["slab"]);
  expect(items[0].value).toBe(182.5);
  expect(items[0].source).toContain("A101.pdf");
});

test("conflicting figures are skipped; unconfirmed ones say so", () => {
  const items = designguardSuggestions({
    building_footprint_m2: { label: "Footprint", unit: "m²", value: 182.5, source: "drawing", conflict: true },
    ceiling_height_m: { label: "Ceiling", unit: "m", value: 2.55, source: "drawing", unconfirmed: true },
  });
  expect(items.map((i) => i.field)).toEqual(["height"]);
  expect(items[0].source).toContain("not confirmed");
});

test("markup rounds closed after approval mean the estimate needs revising", () => {
  const rounds = [{ round_no: 1, closed_at: "2026-12-01T00:00:00Z" }, { round_no: 3, closed_at: "2026-12-10T00:00:00Z" },
    { round_no: 2, closed_at: null }];
  expect(roundsAfterApproval("2026-12-05T00:00:00Z", rounds)).toEqual([3]);
  expect(roundsAfterApproval(null, rounds)).toEqual([]);
});

test("money, numbers people type, and state wording", () => {
  expect(money(260556.5)).toBe("$260,557");
  expect(money(null)).toBe("—");
  expect(moneyDelta(-2400)).toBe("−$2,400");
  expect(parseNum(" 1,250.5 ")).toBe(1250.5);
  expect(parseNum("")).toBeNull();
  expect(parseNum("abc")).toBeUndefined();
  expect(stateText({ status: "IN_PROGRESS", blocking: 0, training: true, approved_by: null })).toMatch(/cannot be approved/);
  expect(stateText({ status: "IN_PROGRESS", blocking: 1, training: false, approved_by: null })).toBe("1 item to resolve");
});
