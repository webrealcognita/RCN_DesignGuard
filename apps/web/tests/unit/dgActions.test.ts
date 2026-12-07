import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import ActionCard from "@/components/designguard/ActionCard";
import { actionCounts, stagesFor, trackedRules } from "@/lib/dgActions";
import { ACTION_STAGES, type DgAction } from "@/lib/dgTypes";

const action = (over: Partial<DgAction> = {}): DgAction => ({
  id: "ab12cd34", fid: "F-001", rule_id: "RB-2.4", title: "Front setback", finding_status: "FAIL", clause: "Estate guidelines 2.4",
  location: "plan.pdf, page 2", action: "Move the building back by 1.5 m.", status: "Open", owner: "Drafting team", due: "",
  note: "", signed_off_by: "", created: "2026-12-04T10:00:00", project_id: "20261204100000-abc123", project: "Lot 12",
  ...over,
});
const text = (html: string) => html.replace(/<style[^>]*>.*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const render = (a: DgAction, over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(ActionCard, { action: a, jobRef: "A1-0002-26", canAssess: true, canSignoff: false, onMove: async () => null, ...over }));

describe("stagesFor", () => {
  test("Closed is offered only with sign-off permission", () => {
    expect(stagesFor(false)).not.toContain("Closed");
    expect(stagesFor(false)).toEqual(ACTION_STAGES.filter((s) => s !== "Closed"));
    expect(stagesFor(true)).toEqual([...ACTION_STAGES]);
  });
});

describe("actionCounts", () => {
  test("open excludes Closed; sign-off and closed are counted separately", () => {
    const list = [action({ status: "Open" }), action({ status: "Sign-off" }), action({ status: "Closed" }), action({ status: "Re-check" })];
    expect(actionCounts(list)).toEqual({ open: 3, signoff: 1, closed: 1 });
  });
});

describe("ActionCard", () => {
  test("shows the sign-off name when closed", () => {
    const t = text(render(action({ status: "Closed", signed_off_by: "Riley Reviewer (training)" })));
    expect(t).toContain("Signed off by Riley Reviewer (training)");
  });
  test("shows rule, title, job link, corrective action and owner", () => {
    const html = render(action(), { canAssess: false });
    const t = text(html);
    for (const s of ["RB-2.4", "Front setback", "A1-0002-26", "Move the building back by 1.5 m.", "Owner: Drafting team"]) expect(t).toContain(s);
    expect(html).toContain('href="/jobs/A1-0002-26/designguard?step=results"');
    expect(t).not.toContain("Signed off by");
  });
});

describe("trackedRules", () => {
  test("matches by rule, not by finding number, and ignores Closed actions", () => {
    const set = trackedRules([
      action({ fid: "F-001", rule_id: "RB-2.4" }),
      action({ fid: "F-002", rule_id: "R-9", status: "Closed" }),
      action({ fid: "F-003", rule_id: "R-7", status: "Sign-off" }),
    ]);
    expect(set.has("RB-2.4")).toBe(true);
    expect(set.has("R-7")).toBe(true);
    expect(set.has("R-9")).toBe(false);
  });
});
