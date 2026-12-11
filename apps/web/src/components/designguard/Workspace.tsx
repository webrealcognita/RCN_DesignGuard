"use client";

import Box from "@mui/material/Box";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { isStepKey, stepState, STEPS, type StepKey } from "@/lib/dgSteps";
import type { DgMeta, DgProject, DgResolvedMeasure, DgRuleRow } from "@/lib/dgTypes";
import DetailsStep, { type JobFacts } from "./DetailsStep";
import DrawingsStep from "./DrawingsStep";
import MeasurementsStep from "./MeasurementsStep";
import NextStepBanner from "./NextStepBanner";
import OutcomeBanner from "./OutcomeBanner";
import ReportStep from "./ReportStep";
import ResultsStep from "./ResultsStep";
import Stepper from "./Stepper";

/**
 * The job's DesignGuard workspace below the page header: stepper and the current step. The step lives in the URL
 * (`?step=`); switching steps updates it in place (no server round trip), Back/Forward move between steps.
 */
export default function Workspace({
  jobRef, job, project, meta, rules, rulesError, measures, measuresError, canAssess, canSignoff = false,
}: {
  jobRef: string;
  job: JobFacts;
  project: DgProject | null;
  meta: DgMeta;
  rules: DgRuleRow[] | null;
  rulesError: boolean;
  measures: Record<string, DgResolvedMeasure> | null;
  measuresError: boolean;
  canAssess: boolean;
  canSignoff?: boolean;
}) {
  const params = useSearchParams();
  const state = stepState(project);
  // The default step is worked out once per visit: saving or uploading (router.refresh) never moves the user on.
  const [landing] = useState(state.step);
  const requested = params.get("step");
  // A step whose earlier steps aren't done can't be opened (link, Back/Forward or typed URL): show the right one.
  const wanted: StepKey = isStepKey(requested) ? requested : landing;
  const step: StepKey = state.locked[wanted] ? state.step : wanted;
  const nextLabel = STEPS.find((s) => s.key === state.next.step)?.label;

  const select = useCallback((k: StepKey) => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", k);
    window.history.pushState(null, "", url.pathname + url.search);
  }, []);

  const files = project?.files ?? [];
  const results = project?.results ?? null;
  const hasFiles = files.length > 0;
  const toDrawings = useCallback(() => select("drawings"), [select]);
  const toResults = useCallback(() => select("results"), [select]);

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Stepper state={state} current={step} outcome={results?.outcome} onSelect={select} />
      <NextStepBanner
        title={state.next.title}
        text={state.next.text}
        actionLabel={state.next.step !== step ? `Go to ${nextLabel}` : undefined}
        onAction={() => select(state.next.step)}
      />
      {results && (step === "details" || step === "drawings" || step === "measurements") && <OutcomeBanner results={results} />}

      {step === "details" && (
        <DetailsStep jobRef={jobRef} job={job} project={project} meta={meta} rules={rules} rulesError={rulesError} canAssess={canAssess} />
      )}

      {step === "drawings" && (
        <DrawingsStep
          jobRef={jobRef} files={files} canAssess={canAssess} onReview={() => select("measurements")}
          revision={project?.revision} revisions={project?.revisions ?? []}
        />
      )}

      {step === "measurements" && (
        <MeasurementsStep
          jobRef={jobRef}
          measures={measures}
          loadError={measuresError}
          hasFiles={hasFiles}
          canAssess={canAssess}
          onDrawings={toDrawings}
          onResults={toResults}
        />
      )}

      {step === "results" && (
        <ResultsStep
          jobRef={jobRef}
          results={results}
          actions={project?.actions ?? []}
          canAssess={canAssess}
          hasFiles={hasFiles}
          onDrawings={toDrawings}
          revision={project?.revision}
          revisions={project?.revisions ?? []}
        />
      )}

      {step === "report" && (
        <ReportStep
          jobRef={jobRef} results={results} files={files} hasFiles={hasFiles} onDrawings={toDrawings} onResults={toResults}
          canSignoff={canSignoff}
        />
      )}
    </Box>
  );
}
