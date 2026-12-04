import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import DesignGuardPanel from "@/components/designguard/DesignGuardPanel";
import type { DgResults } from "@/lib/dgTypes";

type Props = ComponentProps<typeof DesignGuardPanel>;
const render = (props: Partial<Props>) =>
  renderToStaticMarkup(createElement(DesignGuardPanel, { jobRef: "A1-0001-26", files: [], results: null, ...props } as Props));

const results: DgResults = {
  assessed_at: "2026-12-04T09:05:00", outcome: "REVIEW_REQUIRED",
  outcome_text: "Review required - potential issues and unverified items need professional assessment before issue.",
  summary: { FAIL: 0, REVIEW: 2, VERIFY: 1, PASS: 7 }, rules_applied: 10, rules_validated: 2, rules_draft: 8,
  not_applicable: [], findings: [], measures: {},
};

test("a load error shows an error alert, never the empty state", () => {
  const html = render({ loadError: true });
  expect(html).toContain("Could not load DesignGuard data. Try again shortly.");
  expect(html).toContain('role="alert"');
  expect(html).not.toContain("No drawings uploaded yet.");
});

test("no files and no load error shows the empty state", () => {
  const html = render({});
  expect(html).toContain("No drawings uploaded yet.");
  expect(html).not.toContain("Could not load DesignGuard data");
});

test("the engine being down never reads as 'no drawings'", () => {
  const html = render({ unavailable: true, notice: createElement("p", null, "DesignGuard engine not reachable.") });
  expect(html).toContain("DesignGuard engine not reachable.");
  expect(html).not.toContain("No drawings uploaded yet.");
});

test("the card links into the workspace and has no upload control", () => {
  const html = render({ files: [{ id: "f1", name: "plans.pdf", pages: 3 }] });
  expect(html).toContain('href="/jobs/A1-0001-26/designguard"');
  expect(html).toContain("Open DesignGuard");
  expect(html).not.toContain('type="file"');
  expect(html).toContain("3 pages");
});

test("an assessed job shows the outcome and every status count, never 'compliant'", () => {
  const html = render({ files: [{ id: "f1", name: "plans.pdf", pages: 3 }], results });
  expect(html).toContain("Review required");
  expect(html).toContain(results.outcome_text);
  for (const s of ["FAIL", "REVIEW", "VERIFY", "PASS"]) expect(html).toContain(s);
  expect(html).not.toMatch(/\bcompliant\b/i);
});
