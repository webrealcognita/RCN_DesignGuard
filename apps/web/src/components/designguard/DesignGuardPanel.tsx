import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import NextLink from "next/link";
import type { ReactNode } from "react";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { plural } from "@/lib/dgFormat";
import { OUTCOME_LABEL, type DgResults, type Status } from "@/lib/dgTypes";
import OutcomeBanner from "./OutcomeBanner";

export type PanelFile = { id: string; name: string; pages: number };

const OUTCOME_STATUS: Record<DgResults["outcome"], Status> = { ACTION_REQUIRED: "FAIL", REVIEW_REQUIRED: "VERIFY", NO_BREACHES: "PASS" };

/** DesignGuard summary on the job page: drawings, outcome, and the way into the workspace (uploads live there). */
export default function DesignGuardPanel({
  jobRef, files, results, loadError = false, notice, unavailable = false,
}: {
  jobRef: string;
  files: PanelFile[];
  results: DgResults | null;
  /** The engine answered but the job's project could not be read: never claim there are no drawings. */
  loadError?: boolean;
  /** Engine status line shown under the title. */
  notice?: ReactNode;
  /** The engine is down: show the notice only, never an empty "no drawings" state. */
  unavailable?: boolean;
}) {
  const pages = files.reduce((n, f) => n + (f.pages || 0), 0);
  return (
    <SectionCard
      title="DesignGuard"
      subtitle="Drawing compliance and QA against layered national, state, council, estate and client rules."
      actions={
        <AppButton
          variant="primary"
          component={NextLink}
          href={`/jobs/${jobRef}/designguard`}
          endIcon={<Icon name="arrow" size={18} strokeWidth={2.2} />}
        >
          Open DesignGuard
        </AppButton>
      }
    >
      <Box sx={{ display: "grid", gap: 2 }}>
        {notice}
        {loadError ? (
          <Alert severity="error">Could not load DesignGuard data. Try again shortly.</Alert>
        ) : (
          !unavailable && (
            <>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 1.5 }}>
                <KpiTile
                  label="Drawings"
                  value={files.length}
                  hint={files.length ? `${plural(pages, "page")} · ${files.map((f) => f.name).join(", ")}` : "No drawings uploaded yet."}
                />
                <KpiTile
                  label="Assessment"
                  value={results ? OUTCOME_LABEL[results.outcome] : "Not run yet"}
                  tone={results ? OUTCOME_STATUS[results.outcome] : "neutral"}
                  hint={results ? `${plural(results.rules_applied, "rule")} checked` : files.length ? "Drawings are ready to assess." : "Upload drawings in DesignGuard first."}
                />
              </Box>
              {results && <OutcomeBanner results={results} />}
            </>
          )
        )}
      </Box>
    </SectionCard>
  );
}
