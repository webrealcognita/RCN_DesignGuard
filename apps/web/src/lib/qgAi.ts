import type { AiOpinionResult, AiRun, AiStatus, ConsentScope, PlanRisk, PlanTask, QgCheck, RoundAi, RoundDetail, RoundStatus } from "@/lib/qgTypes";

export type AiNoticeTone = "off" | "local" | "claude";

/** The three states of the AI status notice: not connected, local model, Claude. */
export function aiNotice(status: AiStatus | null): { tone: AiNoticeTone; title: string; body: string } {
  if (!status || !status.ready) {
    return {
      tone: "off",
      title: "AI assist: not connected",
      body: status?.reason || "Waiting on the approved AI provider. Scans and checks run on fixed rules.",
    };
  }
  if (status.location === "EXTERNAL") {
    const spend = (status.month_spend_usd ?? 0).toFixed(2);
    return {
      tone: "claude",
      title: `AI assist: Claude (${status.model ?? "model not named"})`,
      body: status.cap_usd == null
        ? `$${spend} used this month (no cap set).`
        : `$${spend} of $${status.cap_usd.toFixed(2)} used this month.`,
    };
  }
  return {
    tone: "local",
    title: "AI assist: local model on this machine",
    body: "Free; slower (about 1–3 minutes a page). Drawings never leave this machine.",
  };
}

const SCOPE: Record<ConsentScope, string> = {
  NONE: "No AI",
  LOCAL: "AI on our machines only",
  EXTERNAL: "AI on our machines or Claude",
};
export const scopeLabel = (scope: ConsentScope): string => SCOPE[scope] ?? SCOPE.NONE;

/** Anything but the two AI scopes is NONE. */
export const consentScope = (v: string): ConsentScope => (v === "LOCAL" || v === "EXTERNAL" ? v : "NONE");

const OPINION: Record<AiOpinionResult, string> = {
  PASS: "AI opinion: looks done",
  FAIL: "AI opinion: looks missed",
  REVIEW: "AI opinion: unsure",
  SKIPPED: "AI opinion: not checked",
};
export const opinionLabel = (r: AiOpinionResult): string => OPINION[r];

/** "AI reading page 3 of 12": the step being worked on, never past the total. Plan and handover are one step. */
export function runProgress(run: AiRun): string {
  if (run.kind === "PLAN") return "AI is drafting the task plan";
  if (run.kind === "HANDOVER") return "AI is writing the handover";
  const n = Math.min(run.done + 1, Math.max(run.total, 1));
  return run.kind === "READ_REDLINES" ? `AI reading page ${n} of ${run.total}` : `AI checking change ${n} of ${run.total}`;
}

/**
 * One change check's line while an AI check run goes: "AI checking change 2 of 3" on the one being checked,
 * "Waiting for AI: change 3 of 3" on later ones, null on earlier ones. The run takes change checks in round order.
 */
export function checkProgress(run: AiRun, checks: Pick<QgCheck, "id" | "kind">[], checkId: string): string | null {
  const i = checks.filter((c) => c.kind === "redline_verification").findIndex((c) => c.id === checkId);
  if (i < 0 || i < run.done) return null;
  const total = Math.max(run.total, i + 1);
  return i === run.done ? `AI checking change ${i + 1} of ${total}` : `Waiting for AI: change ${i + 1} of ${total}`;
}

export const isRunning = (run: AiRun | null | undefined): boolean => run?.status === "RUNNING";

/** Markup pages a read run leaves out (its page limit), as one sentence asking a person to check them; null when none. */
export function notReadText(run: AiRun | null | undefined): string | null {
  const gaps = run?.kind === "READ_REDLINES" ? run.not_read ?? [] : [];
  if (!run || gaps.length === 0) return null;
  const part = (g: { file: string; first: number; last: number }) =>
    g.first === g.last ? `${g.file} page ${g.first}` : `${g.file} pages ${g.first}–${g.last}`;
  return `AI reads at most ${run.total} pages a run and did not read ${gaps.map(part).join(" and ")}. Check those sheets yourself.`;
}

/** The run's own reason, shortened for one line: no trailing full stop, at most 200 characters. */
function shortReason(error: string | null): string {
  const why = (error ?? "").replace(/\s+/g, " ").trim().replace(/[\s.]+$/, "");
  if (!why) return "no reason given";
  return why.length > 200 ? `${why.slice(0, 199).trimEnd()}…` : why;
}

/** In place of the check progress lines once an AI check run ended FAILED; null for any other run. */
export function checkFailure(run: AiRun | null | undefined): string | null {
  if (run?.status !== "FAILED") return null;
  return `The AI check did not finish: ${shortReason(run.error)}. Nothing was decided.`;
}

/** Statuses at which a person may ask for AI opinions on the change checks again (the engine's ai/check). */
export const CHECK_STATUSES: RoundStatus[] = ["READY_FOR_LEAD", "READY_FOR_QA"];

/**
 * "Check again with AI" after a failed AI check: the permissions the engine's ai/check requires (qg.draft or
 * qg.lead), at Team Leader or QA/QC review, with change checks to compare and AI able to run.
 */
export const canCheckAgain = (r: Pick<RoundDetail, "status" | "checks" | "ai">, perms: string[]): boolean =>
  (perms.includes("qg.draft") || perms.includes("qg.lead")) && CHECK_STATUSES.includes(r.status) && r.ai.available
  && r.checks.some((c) => c.kind === "redline_verification") && checkFailure(r.ai.runs.check) !== null;

/** Any AI run going on for the round: the screen polls while this is true. */
export const anyRunning = (ai: RoundAi | undefined): boolean =>
  !!ai && Object.values(ai.runs).some((r) => isRunning(r));

const RISK: Record<PlanRisk, { label: string; color: string }> = {
  LOW: { label: "Low risk", color: "var(--pass)" },
  MEDIUM: { label: "Medium risk", color: "var(--verify)" },
  HIGH: { label: "High risk", color: "var(--fail)" },
};
export const riskChip = (r: PlanRisk): { label: string; color: string } => RISK[r] ?? RISK.MEDIUM;

export type AiNoteKind = "plan" | "handover";

/** The badge on a note whose inputs changed after it was made (the engine's `status: "STALE"`). */
export const staleText = (kind: AiNoteKind): string =>
  kind === "plan" ? "Out of date: the change list changed. Regenerate." : "Out of date: the checks changed. Regenerate.";

/** "#1, #2": a planned change's dependencies by the plan's own change numbers; "—" for none, "#?" for an unknown id. */
export function dependsOn(deps: string[], tasks: PlanTask[]): string {
  if (deps.length === 0) return "—";
  const seq = new Map(tasks.map((t) => [t.task_id, t.seq]));
  return deps
    .map((d) => seq.get(d))
    .sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
    .map((n) => (n == null ? "#?" : `#${n}`))
    .join(", ");
}

/** Statuses at which the AI task plan can be made (intake to drafting). */
export const PLAN_STATUSES: RoundStatus[] = ["INTAKE_REVIEW", "AWAITING_CLIENT_APPROVAL", "APPROVED_FOR_DRAFTING", "IN_PROGRESS"];

/** generate: Generate / Regenerate; stop: Stop the running run; offNotice: AI is off or not allowed, for someone who could otherwise generate. */
export type NoteControls = { generate: boolean; stop: boolean; offNotice: boolean };

type NoteRound = Pick<RoundDetail, "status" | "tasks" | "checks" | "ai">;

function controls(allowed: boolean, atStatus: boolean, inputs: boolean, ai: RoundAi, run: AiRun | null): NoteControls {
  const running = isRunning(run);
  return {
    generate: allowed && atStatus && inputs && ai.available && !running,
    stop: allowed && running,
    offNotice: allowed && atStatus && !ai.available,
  };
}

/** AI task plan: intake or the Team Leader, from intake to drafting, with changes in the register. Drafters only read it. */
export const planControls = (r: NoteRound, perms: string[]): NoteControls =>
  controls(perms.includes("qg.intake") || perms.includes("qg.lead"), PLAN_STATUSES.includes(r.status),
    r.tasks.length > 0, r.ai, r.ai.runs.plan);

/** AI Team Leader handover: the Team Leader, at Team Leader review, once the quality check has run. */
export const handoverControls = (r: NoteRound, perms: string[]): NoteControls =>
  controls(perms.includes("qg.lead"), r.status === "READY_FOR_LEAD", r.checks.length > 0, r.ai, r.ai.runs.handover);

/** The plan panel shows from intake to drafting, and later whenever a plan or a plan run exists. */
export const showPlan = (r: Pick<NoteRound, "status" | "ai">): boolean =>
  PLAN_STATUSES.includes(r.status) || !!r.ai.notes.plan || !!r.ai.runs.plan;

/** The AI task plan's instruction for a change (current or out of date), or undefined when it has none. */
export const aiInstruction = (r: Pick<NoteRound, "ai">, taskId: string): PlanTask | undefined =>
  r.ai.notes.plan?.payload.tasks.find((t) => t.task_id === taskId);

/** The handover panel shows at Team Leader review, and later whenever a handover or a handover run exists. */
export const showHandover = (r: Pick<NoteRound, "status" | "ai">): boolean =>
  r.status === "READY_FOR_LEAD" || !!r.ai.notes.handover || !!r.ai.runs.handover;

export const confidenceLabel = (c: number | null): string => (c != null && c >= 0.8 ? "High" : c != null && c >= 0.5 ? "Medium" : "Low");

/** What sending the change list to the client does to AI work, or null when nothing is affected. */
export function sendWarning(undecided: number, reading: boolean): string | null {
  const parts: string[] = [];
  if (reading) parts.push("AI is still reading the markups. Sending now stops it.");
  if (undecided > 0) {
    parts.push(
      `${undecided === 1 ? "1 AI suggestion is" : `${undecided} AI suggestions are`} still undecided. Sending now closes ${undecided === 1 ? "it" : "them"}.`,
    );
  }
  return parts.length ? parts.join(" ") : null;
}
