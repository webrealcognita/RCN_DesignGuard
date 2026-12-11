import { expect, test } from "vitest";
import { guideLocks, guideNext } from "@/lib/dgGuides";
import type { DgGuide, DgGuideRow } from "@/lib/dgTypes";

const row = (decided: boolean): DgGuideRow =>
  ({
    id: "r1", item: "Street Setbacks", sub: "Primary", key: "primary_street_setback_m", values: { R20: "6m" },
    results: { R20: { status: "match" } }, review: decided ? { R20: { decision: "accept" } } : {},
  }) as unknown as DgGuideRow;

const guide = (over: Partial<DgGuide> = {}) =>
  ({ rows: [row(false)], rows_confirmed_by: null, published_on: null, changed_cells: [], edition: 1, ...over }) as DgGuide;

test("guide tabs open in order: rows, then results, then publish once a figure is decided", () => {
  expect(guideLocks(guide())).toEqual({ rows: null, results: "Confirm the rows first", publish: "Confirm the rows first" });
  expect(guideLocks(guide({ rows_confirmed_by: "Row Checker" }))).toEqual({ rows: null, results: null, publish: "Decide at least one figure first" });
  expect(guideLocks(guide({ rows_confirmed_by: "Row Checker", rows: [row(true)] })).publish).toBeNull();
});

test("the guide's next step: confirm, verify the reference, decide, publish, then done", () => {
  expect(guideNext(guide(), true).tab).toBe("rows");
  expect(guideNext(guide({ rows_confirmed_by: "x" }), false).title).toBe("Step 2 of 3: verify the reference, then decide");
  expect(guideNext(guide({ rows_confirmed_by: "x" }), true).title).toBe("Step 2 of 3: decide each figure (1 left)");
  expect(guideNext(guide({ rows_confirmed_by: "x", rows: [row(true)] }), true).tab).toBe("publish");
  const done = guideNext(guide({ rows_confirmed_by: "x", rows: [row(true)], published_on: "2026-12-11", edition: 2 }), true);
  expect([done.tab, done.text]).toEqual([null, "Edition 2 is in use on drawings. To correct the guide, upload a new edition."]);
  expect(guideNext(guide({ rows_confirmed_by: "x", rows: [row(true)], published_on: "2026-12-11", changed_cells: [["r1", "R20"]] }), true).tab)
    .toBe("publish");
});
