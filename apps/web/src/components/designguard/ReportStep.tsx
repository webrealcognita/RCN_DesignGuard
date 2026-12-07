"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { formatStamp, plural } from "@/lib/dgFormat";
import type { DgFile, DgResults, Status } from "@/lib/dgTypes";
import StatusTag, { Tag } from "./StatusTag";

const STATUSES: Status[] = ["FAIL", "REVIEW", "VERIFY", "PASS"];

/** Step 5: the report downloads (PDF, CSV, marked-up drawings), the status counts and the rules that did not apply. */
export default function ReportStep({
  jobRef, results, files, hasFiles, onDrawings, onResults,
}: {
  jobRef: string;
  results: DgResults | null;
  files: DgFile[];
  hasFiles: boolean;
  onDrawings: () => void;
  onResults: () => void;
}) {
  const [showNa, setShowNa] = useState(false);
  const base = `/api/jobs/${encodeURIComponent(jobRef)}/designguard`;

  if (!results) {
    return (
      <SectionCard title="Report">
        <EmptyState
          icon="report"
          title="Run the assessment first"
          body="The report is produced from the assessment results. Any change to details, drawings or measurements clears earlier results."
          action={
            hasFiles ? (
              <AppButton variant="primary" onClick={onResults} endIcon={<Icon name="arrow" size={18} strokeWidth={2.2} />}>Go to results</AppButton>
            ) : (
              <AppButton variant="primary" onClick={onDrawings} endIcon={<Icon name="arrow" size={18} strokeWidth={2.2} />}>Go to drawings</AppButton>
            )
          }
        />
      </SectionCard>
    );
  }

  const pdfs = files.filter((f) => f.type === "pdf");
  const na = results.not_applicable ?? [];
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <SectionCard
        title="Report"
        subtitle={`Assessed ${formatStamp(results.assessed_at)} · ${plural(results.rules_applied, "rule")} checked. The report lists every finding with its rule, clause, design value, location and corrective action.`}
      >
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2.5 }}>
          {STATUSES.map((s) => <StatusTag key={s} status={s} count={results.summary[s] ?? 0} />)}
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5 }}>
          <AppButton variant="primary" component="a" href={`${base}/report.pdf`} target="_blank" rel="noopener" startIcon={<Icon name="report" size={18} />}>
            Open PDF report
          </AppButton>
          <AppButton component="a" href={`${base}/report.csv`} startIcon={<Icon name="download" size={18} />}>
            Download CSV
          </AppButton>
        </Box>
      </SectionCard>

      <SectionCard title="Marked-up drawings" subtitle="The drawing with the findings marked at the places the engine located them.">
        {pdfs.length === 0 ? (
          <Box sx={{ fontSize: 14, color: "var(--muted)" }}>Marked-up drawings are made from PDF files. DXF drawings are not marked up.</Box>
        ) : (
          <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1 }}>
            {pdfs.map((f) => (
              <Box
                component="li"
                key={f.id}
                sx={{
                  display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 2, rowGap: 1.25,
                  p: 1.5, borderRadius: "12px", border: "1px solid var(--border)", bgcolor: "var(--subtle)", minWidth: 0,
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0, flex: "1 1 240px" }}>
                  <Box sx={{ flex: "none", width: 36, height: 36, borderRadius: "10px", display: "grid", placeItems: "center", color: "var(--link)", bgcolor: "var(--teal-soft)" }}>
                    <Icon name="file" size={18} />
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ fontSize: 14.5, fontWeight: 650, color: "var(--heading)", overflowWrap: "anywhere" }}>Marked-up {f.name}</Box>
                    <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{plural(f.pages, "page")}</Box>
                  </Box>
                </Box>
                <AppButton
                  size="small" component="a" href={`${base}/annotated/${encodeURIComponent(f.id)}.pdf`} target="_blank" rel="noopener"
                  aria-label={`Open marked-up ${f.name}`} startIcon={<Icon name="download" size={16} />}
                >
                  Open marked-up PDF
                </AppButton>
              </Box>
            ))}
          </Box>
        )}
      </SectionCard>

      {na.length > 0 && (
        <SectionCard
          title="Rules that did not apply"
          subtitle={`${plural(na.length, "rule")} in the loaded libraries did not apply to this job's state, zone or overlays, so they were not checked.`}
        >
          <ButtonBase
            onClick={() => setShowNa((v) => !v)}
            aria-expanded={showNa}
            sx={{ gap: 0.75, py: 0.5, pr: 1, borderRadius: "8px", fontSize: 13.5, fontWeight: 650, color: "var(--link)", "&.Mui-focusVisible": { outline: "2px solid var(--teal)", outlineOffset: 2 } }}
          >
            <Box sx={{ display: "grid", transition: "transform .2s var(--ease)", transform: showNa ? "rotate(180deg)" : "none" }}>
              <Icon name="chevronDown" size={16} strokeWidth={2.3} />
            </Box>
            {showNa ? "Hide the list" : `Show ${plural(na.length, "rule")}`}
          </ButtonBase>
          {showNa && (
            <Box component="ul" aria-label="Rules that did not apply" sx={{ listStyle: "none", m: 0, mt: 1.5, p: 0, display: "grid", gap: 0.75 }}>
              {na.map((r) => (
                <Box component="li" key={r.rule_id} sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.25, rowGap: 0.5, fontSize: 14, minWidth: 0 }}>
                  <Box component="span" sx={{ fontWeight: 700, color: "var(--heading)", fontVariantNumeric: "tabular-nums" }}>{r.rule_id}</Box>
                  <Box component="span" sx={{ color: "var(--text)", overflowWrap: "anywhere" }}>{r.title}</Box>
                  {r.layer && <Tag tone="neutral">{r.layer}</Tag>}
                </Box>
              ))}
            </Box>
          )}
        </SectionCard>
      )}
    </Box>
  );
}
