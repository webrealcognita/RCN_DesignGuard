import { OUTCOME_TONE, type TagTone } from "@/lib/dgFormat";
import { OUTCOME_LABEL, type DgProject } from "@/lib/dgTypes";

export type StepKey = "details" | "drawings" | "measurements" | "results" | "report";

export const STEPS: { key: StepKey; label: string }[] = [
  { key: "details", label: "Property & rules" },
  { key: "drawings", label: "Drawings" },
  { key: "measurements", label: "Measurements" },
  { key: "results", label: "Results" },
  { key: "report", label: "Report" },
];

export const isStepKey = (v: unknown): v is StepKey => STEPS.some((s) => s.key === v);

export type StepState = {
  step: StepKey;
  done: Record<StepKey, boolean>;
  sub: Record<StepKey, string>;
  /** Outcome colour of a step that is finished but not "all good" (Results after an assessment); null otherwise. */
  tone: Record<StepKey, TagTone | null>;
};

/**
 * Where a job's assessment stands: the step to open by default (results if assessed, else measurements if there are
 * drawings, else drawings if the project exists, else details), which steps are done, each step's sub-label and the
 * Results step's outcome colour (a breach must never read as a green tick). Report is never ticked: nothing to complete.
 */
export function stepState(project: DgProject | null): StepState {
  const files = project?.files.length ?? 0;
  const r = project?.results ?? null;
  const done: Record<StepKey, boolean> = {
    details: !!project,
    drawings: files > 0,
    measurements: !!r,
    results: !!r,
    report: false,
  };
  const sub: Record<StepKey, string> = {
    details: project ? "Saved" : "Set council, estate, client",
    drawings: files ? `${files} file${files === 1 ? "" : "s"}` : "Upload drawings",
    measurements: files ? "Check values" : "After upload",
    results: r ? OUTCOME_LABEL[r.outcome] : "Not run yet",
    report: r ? "Ready" : "After assessment",
  };
  const tone: Record<StepKey, TagTone | null> = {
    details: null, drawings: null, measurements: null, results: r ? OUTCOME_TONE[r.outcome] : null, report: null,
  };
  const step: StepKey = r ? "results" : files ? "measurements" : project ? "drawings" : "details";
  return { step, done, sub, tone };
}
