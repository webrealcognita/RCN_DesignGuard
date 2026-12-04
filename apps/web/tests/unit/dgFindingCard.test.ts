import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import FindingCard, { filterFindings } from "@/components/designguard/FindingCard";
import { fmtValue } from "@/lib/dgFormat";
import type { DgFinding, Status } from "@/lib/dgTypes";

const finding = (over: Partial<DgFinding> = {}): DgFinding => ({
  fid: "F-001", rule_id: "RB-2.4", id: "RB-2.4", title: "Front setback", layer: "estate", library: "Riverbend Estate (fictional)",
  library_status: "training", clause: "Estate guidelines 2.4", severity: "high", validated: true, measure: "front_setback_m",
  type: "min", status: "FAIL", requirement: "At least 6.0 m", actual: "4.5 m", evidence: [{ source: "plan.pdf", page: 2, text: "FRONT SETBACK 4.5 m", value: 4.5 }],
  location: "plan.pdf, page 2", explanation: "The design is closer to the street than the estate allows.", corrective_action: "Move the building back by 1.5 m.",
  ...over,
});

const text = (html: string) => html.replace(/<style[^>]*>.*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const render = (f: DgFinding, over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(FindingCard, { finding: f, tracked: false, canAssess: true, onTrack: async () => null, ...over }));

describe("FindingCard", () => {
  test("shows requirement, design value, clause, explanation and corrective action", () => {
    const t = text(render(finding()));
    for (const s of ["At least 6.0 m", "4.5 m", "Estate guidelines 2.4", "closer to the street than the estate allows", "Move the building back by 1.5 m."]) {
      expect(t).toContain(s);
    }
    expect(t).toContain("F-001 Front setback");
    expect(t).toContain("estate · RB-2.4");
    expect(t).toContain("Why it was flagged");
    expect(t).toContain("Corrective action");
    expect(t).toContain("plan.pdf, page 2");
  });

  test("an empty location reads Not located", () => {
    expect(text(render(finding({ location: "" })))).toContain("Not located");
  });

  test("a draft rule is tagged, a validated rule is not", () => {
    expect(text(render(finding({ validated: false, status: "REVIEW" })))).toContain("Draft rule");
    expect(text(render(finding()))).not.toContain("Draft rule");
  });

  test("PASS findings offer no tracked action; breaches do (with the permission)", () => {
    expect(text(render(finding({ status: "PASS" })))).not.toContain("Create tracked action");
    expect(text(render(finding()))).toContain("Create tracked action");
    expect(text(render(finding(), { canAssess: false }))).not.toContain("Create tracked action");
  });

  test("a tracked finding says so and offers no second action", () => {
    const t = text(render(finding(), { tracked: true }));
    expect(t).toContain("Tracked on Actions board");
    expect(t).not.toContain("Create tracked action");
  });

  test("never says compliant", () => {
    for (const status of ["FAIL", "REVIEW", "VERIFY", "PASS"] as Status[]) {
      expect(render(finding({ status }), { tracked: status === "VERIFY" })).not.toMatch(/\bcompliant\b/i);
    }
  });
});

describe("filterFindings", () => {
  const all = (["FAIL", "REVIEW", "VERIFY", "PASS", "PASS"] as Status[]).map((status, i) => finding({ fid: `F-00${i + 1}`, status }));

  test("attention excludes PASS", () => {
    expect(filterFindings(all, "attention").map((f) => f.status)).toEqual(["FAIL", "REVIEW", "VERIFY"]);
  });

  test("a status keeps only that status and all keeps everything", () => {
    expect(filterFindings(all, "PASS")).toHaveLength(2);
    expect(filterFindings(all, "FAIL")).toHaveLength(1);
    expect(filterFindings(all, "all")).toHaveLength(5);
  });
});

describe("fmtValue", () => {
  test("trims trailing zeros and joins the unit", () => {
    expect(fmtValue(4.5, "m")).toBe("4.5 m");
    expect(fmtValue(448, "m²")).toBe("448 m²");
    expect(fmtValue(33.333333, "%")).toBe("33.33%");
    expect(fmtValue(null, "m")).toBe("Not set");
  });
});
