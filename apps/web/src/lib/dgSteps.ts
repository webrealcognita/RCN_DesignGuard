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
  /** Why a step can't be opened yet ("Upload drawings first"); null = open. */
  locked: Record<StepKey, string | null>;
  /** What to do now: the step it happens on and the instruction. */
  next: { step: StepKey; title: string; text: string };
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
  const needFiles = files ? null : project ? "Upload drawings first" : "Save the property details first";
  const locked: Record<StepKey, string | null> = {
    details: null,
    drawings: project ? null : "Save the property details first",
    measurements: needFiles,
    results: needFiles,
    report: r ? null : needFiles ?? "Run the check first",
  };
  return { step, done, sub, tone, locked, next: nextStep(project) };
}

/** The one thing to do next on a job, in flow order: details, drawings, check, findings, sign-off. */
export function nextStep(project: DgProject | null): StepState["next"] {
  const r = project?.results ?? null;
  if (!project) {
    return { step: "details", title: "Step 1 of 5: property and rules", text: "Choose the council, estate and client for this job and save. They decide which rules apply." };
  }
  if (!project.files.length) {
    return { step: "drawings", title: "Step 2 of 5: upload the drawings", text: "Upload the drafter's drawings (PDF or DXF) for this revision." };
  }
  if (!r) {
    return { step: "measurements", title: "Step 3 of 5: check the measurements", text: "Check the values read from the drawings, add any that are missing, then run the check on the Results step." };
  }
  const open = (project.actions ?? []).filter((a) => a.status !== "Closed").length;
  if (r.outcome !== "NO_BREACHES") {
    return { step: "results", title: "Step 4 of 5: work through the findings", text: "Download the marked-up drawing for the drafter. Fix the drawings in a new revision (Drawings step), or settle VERIFY items with manual measurements, then run the check again." };
  }
  if (open) {
    return { step: "results", title: "Step 4 of 5: close the tracked actions", text: `${open} tracked action${open === 1 ? " is" : "s are"} still open. A reviewer closes each one with a sign-off.` };
  }
  return { step: "report", title: "Step 5 of 5: sign off for issue", text: "No breaches were found against the configured rules. Review the report and the marked-up drawings, then a reviewer signs off the revision as ready for issue." };
}
