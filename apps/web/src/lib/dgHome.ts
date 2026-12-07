import { actionCounts } from "@/lib/dgActions";
import type { DgAction, DgProjectRow } from "@/lib/dgTypes";

export type HomeTotals = { assessed: number; notAssessed: number; fail: number; verify: number; review: number; openActions: number };

/** Totals for the overview tiles: the engine's per-project summaries added up, never re-graded. */
export function homeTotals(projects: DgProjectRow[], actions: Pick<DgAction, "status">[]): HomeTotals {
  const t: HomeTotals = { assessed: 0, notAssessed: 0, fail: 0, verify: 0, review: 0, openActions: actionCounts(actions).open };
  for (const p of projects) {
    if (p.outcome == null) {
      t.notAssessed += 1;
      continue;
    }
    t.assessed += 1;
    t.fail += p.summary?.FAIL ?? 0;
    t.verify += p.summary?.VERIFY ?? 0;
    t.review += p.summary?.REVIEW ?? 0;
  }
  return t;
}
