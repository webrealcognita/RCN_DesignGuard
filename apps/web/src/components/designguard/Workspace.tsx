"use client";

import Box from "@mui/material/Box";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { plural } from "@/lib/dgFormat";
import { isStepKey, stepState, type StepKey } from "@/lib/dgSteps";
import type { DgMeta, DgProject, DgRuleRow, Status } from "@/lib/dgTypes";
import DetailsStep, { type JobFacts } from "./DetailsStep";
import DrawingsStep from "./DrawingsStep";
import Stepper from "./Stepper";

/** How findings are graded (CLAUDE.md invariants 2 and 3). */
const STATUS_TILES: [Status, string][] = [
  ["FAIL", "Breaches of validated rules"],
  ["REVIEW", "Draft-rule breaches for a reviewer"],
  ["VERIFY", "Missing or conflicting evidence"],
  ["PASS", "Evidence meets the rule"],
];

/**
 * The job's DesignGuard workspace below the page header: stepper and the current step. The step lives in the URL
 * (`?step=`); switching steps updates it in place (no server round trip), Back/Forward move between steps.
 */
export default function Workspace({
  jobRef, job, project, meta, rules, rulesError, canAssess,
}: {
  jobRef: string;
  job: JobFacts;
  project: DgProject | null;
  meta: DgMeta;
  rules: DgRuleRow[] | null;
  rulesError: boolean;
  canAssess: boolean;
}) {
  const params = useSearchParams();
  const state = stepState(project);
  // The default step is worked out once per visit: saving or uploading (router.refresh) never moves the user on.
  const [landing] = useState(state.step);
  const requested = params.get("step");
  const step: StepKey = isStepKey(requested) ? requested : landing;

  const select = useCallback((k: StepKey) => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", k);
    window.history.pushState(null, "", url.pathname + url.search);
  }, []);

  const files = project?.files ?? [];
  const results = project?.results ?? null;
  const values = files.reduce((n, f) => n + Object.keys(f.measures ?? {}).length, 0);
  const toDrawings = (
    <AppButton variant="primary" onClick={() => select("drawings")} endIcon={<Icon name="arrow" size={18} strokeWidth={2.2} />}>
      Go to drawings
    </AppButton>
  );

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Stepper state={state} current={step} outcome={results?.outcome} onSelect={select} />

      {step === "details" && (
        <DetailsStep jobRef={jobRef} job={job} project={project} meta={meta} rules={rules} rulesError={rulesError} canAssess={canAssess} />
      )}

      {step === "drawings" && <DrawingsStep jobRef={jobRef} files={files} canAssess={canAssess} onReview={() => select("measurements")} />}

      {step === "measurements" && (
        <SectionCard title="Measurements">
          {files.length === 0 ? (
            <EmptyState icon="ruler" title="Upload a drawing first" body="Measurements are read from the drawings. Upload the drawing package, then check the values here." action={toDrawings} />
          ) : (
            <EmptyState
              icon="ruler"
              title={`${plural(values, "value")} read from ${plural(files.length, "drawing")}`}
              body="Checking these values and adding manual measurements arrives in the next build of this workspace."
            />
          )}
        </SectionCard>
      )}

      {step === "results" && (
        <SectionCard
          title="Results"
          subtitle={results ? `${plural(results.findings.length, "finding")} from ${plural(results.rules_applied, "rule")} checked.` : undefined}
        >
          {results ? (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", gap: 1.5 }}>
              {STATUS_TILES.map(([s, hint]) => (
                <KpiTile key={s} label={s} value={results.summary[s] ?? 0} tone={s} hint={hint} />
              ))}
            </Box>
          ) : files.length === 0 ? (
            <EmptyState icon="shieldCheck" title="Upload a drawing first" body="The assessment runs on the uploaded drawings." action={toDrawings} />
          ) : (
            <EmptyState icon="shieldCheck" title="Not run yet" body="The assessment has not been run on these drawings yet." />
          )}
        </SectionCard>
      )}

      {step === "report" && (
        <SectionCard title="Report">
          <EmptyState
            icon="report"
            title={results ? "Report downloads arrive in the next build" : "Run the assessment first"}
            body={results ? "The PDF report, CSV and marked-up drawings will be offered here." : "The report is produced from the assessment results."}
          />
        </SectionCard>
      )}
    </Box>
  );
}
