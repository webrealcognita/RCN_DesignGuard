import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import OutcomeBanner from "@/components/designguard/OutcomeBanner";
import StatusTag from "@/components/designguard/StatusTag";
import Stepper from "@/components/designguard/Stepper";
import FileDropZone from "@/components/ui/FileDropZone";
import { stepState } from "@/lib/dgSteps";
import type { DgFile, DgProject, DgResults } from "@/lib/dgTypes";

const file = (id: string): DgFile => ({
  id, name: `${id}.pdf`, key: `jobs/A1/${id}`, type: "pdf", pages: 3, measures: {}, warnings: [], uploaded: "2026-12-04T10:00:00",
});

const results = (outcome: DgResults["outcome"]): DgResults => ({
  assessed_at: "2026-12-04T14:30:05",
  outcome,
  outcome_text: "Action required - breaches of validated rules found. Do not issue.",
  summary: { FAIL: 2, REVIEW: 1, VERIFY: 3, PASS: 9 },
  rules_applied: 15,
  rules_validated: 4,
  rules_draft: 11,
  not_applicable: [],
  findings: [],
  measures: {},
});

const project = (over: Partial<DgProject> = {}): DgProject => ({
  id: "20261204100000-abcdef", job_ref: "A1-0002-26", created: "2026-12-04T10:00:00",
  name: "Double storey home (training)", state: "VIC", suburb: "Demoville", address: "Lot 7 Training Avenue", lot: "7",
  council: "", estate: "", client: "", zone: "", overlays: [], density_code: "", drafter: "", revision: "", building_class: "", building_type: "",
  files: [], manual: {}, results: null, actions: [],
  ...over,
});

describe("stepState", () => {
  test("no project yet starts on Property & rules", () => {
    const s = stepState(null);
    expect(s.step).toBe("details");
    expect(s.sub.details).toBe("Set council, estate, client");
    expect(s.sub.drawings).toBe("Upload drawings");
    expect(s.sub.measurements).toBe("After upload");
    expect(s.sub.results).toBe("Not run yet");
    expect(s.sub.report).toBe("After assessment");
    expect(Object.values(s.done).some(Boolean)).toBe(false);
  });

  test("a project without drawings goes to Drawings", () => {
    const s = stepState(project());
    expect(s.step).toBe("drawings");
    expect(s.done.details).toBe(true);
    expect(s.sub.details).toBe("Saved");
    expect(s.done.drawings).toBe(false);
  });

  test("drawings without results go to Measurements", () => {
    const s = stepState(project({ files: [file("a"), file("b")] }));
    expect(s.step).toBe("measurements");
    expect(s.done.drawings).toBe(true);
    expect(s.sub.drawings).toBe("2 files");
    expect(s.sub.measurements).toBe("Check values");
    expect(stepState(project({ files: [file("a")] })).sub.drawings).toBe("1 file");
  });

  test("an assessed project goes to Results with the outcome label", () => {
    const s = stepState(project({ files: [file("a")], results: results("ACTION_REQUIRED") }));
    expect(s.step).toBe("results");
    expect(s.sub.results).toBe("Action required");
    expect(s.sub.report).toBe("Ready");
    expect(s.done.results).toBe(true);
    expect(stepState(project({ files: [file("a")], results: results("NO_BREACHES") })).sub.results).toBe("No breaches found");
  });

  test("the Results step carries the outcome colour, never a plain green tick, and Report is not ticked", () => {
    const tone = (o: DgResults["outcome"]) => stepState(project({ files: [file("a")], results: results(o) })).tone;
    expect(tone("ACTION_REQUIRED").results).toBe("fail");
    expect(tone("REVIEW_REQUIRED").results).toBe("verify");
    expect(tone("NO_BREACHES").results).toBe("pass");
    expect(tone("ACTION_REQUIRED").report).toBeNull();
    expect(stepState(project({ files: [file("a")] })).tone.results).toBeNull();
    expect(stepState(project({ files: [file("a")], results: results("ACTION_REQUIRED") })).done.report).toBe(false);
  });
});

describe("step locks and the next step", () => {
  test("each step opens only once the one before it is done", () => {
    expect(stepState(null).locked).toEqual({
      details: null, drawings: "Save the property details first", measurements: "Save the property details first",
      results: "Save the property details first", report: "Save the property details first",
    });
    expect(stepState(project()).locked).toMatchObject({ drawings: null, measurements: "Upload drawings first", report: "Upload drawings first" });
    expect(stepState(project({ files: [file("a")] })).locked).toMatchObject({ measurements: null, results: null, report: "Run the check first" });
    expect(Object.values(stepState(project({ files: [file("a")], results: results("ACTION_REQUIRED") })).locked).every((v) => v === null)).toBe(true);
  });

  test("the next step follows the flow up to the ready-for-issue sign-off", () => {
    expect(stepState(null).next.step).toBe("details");
    expect(stepState(project()).next.step).toBe("drawings");
    expect(stepState(project({ files: [file("a")] })).next.step).toBe("measurements");
    const breach = stepState(project({ files: [file("a")], results: results("ACTION_REQUIRED") })).next;
    expect([breach.step, breach.title]).toEqual(["results", "Step 4 of 5: work through the findings"]);
    const action = { status: "Open" } as DgProject["actions"][number];
    expect(stepState(project({ files: [file("a")], results: results("NO_BREACHES"), actions: [action] })).next.title)
      .toBe("Step 4 of 5: close the tracked actions");
    const clear = stepState(project({ files: [file("a")], results: results("NO_BREACHES") })).next;
    expect([clear.step, clear.title]).toEqual(["report", "Step 5 of 5: sign off for issue"]);
    expect(clear.text).not.toMatch(/\bcompliant\b/i);
  });
});

describe("Stepper", () => {
  test("an Action required outcome marks Results with the fail colour, not the done gradient", () => {
    const state = stepState(project({ files: [file("a")], results: results("ACTION_REQUIRED") }));
    const html = renderToStaticMarkup(createElement(Stepper, { state, current: "drawings", onSelect: () => undefined }));
    const results_ = [...html.matchAll(/<li [^>]*>.*?<\/li>/g)].map((m) => m[0])[3];
    expect(results_).toContain('data-tone="fail"');
    expect(results_).not.toContain('d="m5 12 5 5 9-10"');
    expect(html.match(/data-tone="/g)).toHaveLength(1);
  });

  test("five step links in order, the current one marked, labels with sub-labels", () => {
    const state = stepState(project({ files: [file("a")] }));
    const html = renderToStaticMarkup(createElement(Stepper, { state, current: "drawings", onSelect: () => undefined }));
    const hrefs = [...html.matchAll(/href="\?step=(\w+)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(["details", "drawings", "measurements", "results"]); // Report is locked until the check runs
    expect(html).toContain('aria-label="Report: locked. Run the check first"');
    expect(html).toContain('aria-disabled="true"');
    const current = [...html.matchAll(/<a [^>]*>/g)].map((m) => m[0]).filter((a) => a.includes('aria-current="step"'));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="?step=drawings"');
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Drawings: 1 file"');
    expect(html).toContain("Property &amp; rules");
    // Phone summary line (shown by a container query): which step, of how many.
    expect(html.replace(/<style[^>]*>.*?<\/style>/g, "").replace(/<[^>]+>/g, "")).toContain("Step 2 of 5Drawings1 file");
  });
});

describe("FileDropZone", () => {
  test("is a labelled file input inside the styled zone, with the drop text", () => {
    const html = renderToStaticMarkup(
      createElement(FileDropZone, { accept: ".pdf,.dxf", multiple: true, onFiles: () => undefined, inputLabel: "Upload drawings (PDF or DXF)" }),
    );
    expect(html).toMatch(/<label[^>]*>.*<input[^>]*type="file"/);
    expect(html).toContain('aria-label="Upload drawings (PDF or DXF)"');
    expect(html).toContain('accept=".pdf,.dxf"');
    expect(html).toContain("multiple");
    const text = html.replace(/<style[^>]*>.*?<\/style>/g, "").replace(/<[^>]+>/g, "");
    expect(text).toContain("Drop PDF or DXF here, or browse");
  });
});

describe("StatusTag", () => {
  test("FAIL uses the fail colour variables and shows the count", () => {
    const html = renderToStaticMarkup(createElement(StatusTag, { status: "FAIL", count: 2 }));
    expect(html).toContain("var(--fail)");
    expect(html).toContain("var(--fail-bg)");
    expect(html).toMatch(/FAIL/);
    expect(html).toMatch(/>2</);
  });

  test("PASS without a count shows the status only", () => {
    const html = renderToStaticMarkup(createElement(StatusTag, { status: "PASS" }));
    expect(html).toContain("var(--pass)");
    expect(html).not.toMatch(/>\d+</);
  });
});

describe("OutcomeBanner", () => {
  test("shows the engine outcome text, rule counts, local stamp and every status count, never 'compliant'", () => {
    const html = renderToStaticMarkup(createElement(OutcomeBanner, { results: results("ACTION_REQUIRED") }));
    expect(html).toContain("Action required - breaches of validated rules found. Do not issue.");
    expect(html).toContain("15 rules checked (4 validated, 11 draft)");
    expect(html).toContain("4 Dec 2026, 14:30");
    for (const s of ["FAIL", "REVIEW", "VERIFY", "PASS"]) expect(html).toContain(s);
    expect(html).not.toMatch(/\bcompliant\b/i);
  });
});
