import { expect, test } from "vitest";
import { decisionIn, MODULE_LABELS, namedAction } from "@/lib/moduleActions";
import { GLOBAL_RULES, JOB_RULES } from "@/lib/dgProxy";
import { QG_RULES } from "@/lib/qgProxy";

test("approvals and decisions are named; job ones publish an event", () => {
  expect(namedAction("qg", "POST", "rounds/r1/lead-decision")).toEqual(
    { action: "qg.lead.decision", label: "Team Leader decision", event: true });
  expect(namedAction("dgJob", "POST", "issue")).toMatchObject({ action: "designguard.issue", event: true });
  expect(namedAction("dgGlobal", "POST", "rules/VIC/VIC-1/versions/3/validate"))
    .toMatchObject({ action: "designguard.rule.validate", event: false });
  expect(namedAction("qg", "POST", "rounds/r1/ai/handover")).toMatchObject({ action: "qg.ai.request" });
});

test("reads, routine edits and wrong methods are not audited", () => {
  expect(namedAction("qg", "GET", "rounds/r1")).toBeNull();
  expect(namedAction("qg", "POST", "rounds/r1/tasks/t1/clock/start")).toBeNull();
  expect(namedAction("qg", "PATCH", "rounds/r1/tasks/t1")).toBeNull();
  expect(namedAction("dgGlobal", "GET", "guides/g1/publish")).toBeNull();
  expect(namedAction("dgGlobal", "POST", "rules/VIC/VIC-1/versions/3/validate/x")).toBeNull();
});

const U = "0b6c2a8e1f2d4c3b9a8e7d6c5b4a3f21";

test("every named action is a path the proxy allows", () => {
  const samples: [Parameters<typeof namedAction>[0], string, string, typeof QG_RULES][] = [
    ["qg", "POST", `rounds/${U}/qa-decision`, QG_RULES],
    ["qg", "POST", `rounds/${U}/notifications/${U}/sent`, QG_RULES],
    ["qg", "PUT", "measures/targets/silent_misses", QG_RULES],
    ["dgJob", "PUT", "measurements", JOB_RULES],
    ["dgGlobal", "POST", "sources/vic-vpp/watch/reviewed", GLOBAL_RULES],
    ["dgGlobal", "POST", "guides/g1/publish", GLOBAL_RULES],
  ];
  for (const [table, method, path, rules] of samples) {
    expect(namedAction(table, method, path), path).not.toBeNull();
    expect(rules.some((r) => r.method === method && r.pattern.test(path)), path).toBe(true);
  }
});

test("decision comes from approved or a decision string", () => {
  expect(decisionIn({ approved: true, note: "ok" })).toBe("approved");
  expect(decisionIn({ approved: false })).toBe("sent back");
  expect(decisionIn({ decision: "APPROVE" })).toBe("APPROVE");
  expect(decisionIn({ note: "x" })).toBeUndefined();
  expect(decisionIn(null)).toBeUndefined();
});

test("every action has a label", () => {
  expect(MODULE_LABELS["designguard.check"]).toBe("Ran a DesignGuard check");
  expect(Object.values(MODULE_LABELS).every((l) => l.length > 3)).toBe(true);
});
