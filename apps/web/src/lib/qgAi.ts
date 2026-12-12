import type { AiOpinionResult, AiRun, AiStatus, ConsentScope, RoundAi } from "@/lib/qgTypes";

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

/** "AI reading page 3 of 12": the step being worked on, never past the total. */
export function runProgress(run: AiRun): string {
  const n = Math.min(run.done + 1, Math.max(run.total, 1));
  return run.kind === "READ_REDLINES" ? `AI reading page ${n} of ${run.total}` : `AI checking change ${n} of ${run.total}`;
}

export const isRunning = (run: AiRun | null | undefined): boolean => run?.status === "RUNNING";

export const anyRunning = (ai: RoundAi | undefined): boolean => isRunning(ai?.runs.read) || isRunning(ai?.runs.check);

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
