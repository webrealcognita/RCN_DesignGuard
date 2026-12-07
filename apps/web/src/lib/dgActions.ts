import { ACTION_STAGES, type ActionStage, type DgAction } from "@/lib/dgTypes";

/** Stages a user may move an action to: Closed needs the sign-off permission. */
export function stagesFor(canSignoff: boolean): ActionStage[] {
  return ACTION_STAGES.filter((s) => canSignoff || s !== "Closed");
}

/** Open = not Closed; Sign-off = waiting for a reviewer. */
export function actionCounts(actions: Pick<DgAction, "status">[]): { open: number; signoff: number; closed: number } {
  let open = 0, signoff = 0, closed = 0;
  for (const a of actions) {
    if (a.status === "Closed") closed += 1;
    else open += 1;
    if (a.status === "Sign-off") signoff += 1;
  }
  return { open, signoff, closed };
}

/** Rules with an action still in play. Finding numbers (F-001...) shift between runs, so match by rule. */
export function trackedRules(actions: Pick<DgAction, "rule_id" | "status">[]): Set<string> {
  return new Set(actions.filter((a) => a.status !== "Closed").map((a) => a.rule_id));
}
