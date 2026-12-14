"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useCallback, useEffect, useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { fieldSx, FormField } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { formatStamp, plural } from "@/lib/dgFormat";
import type { DgFile, DgIssueStatus, DgResults, Status } from "@/lib/dgTypes";
import StatusTag, { Tag } from "./StatusTag";

const STATUSES: Status[] = ["FAIL", "REVIEW", "VERIFY", "PASS"];

/**
 * Ready for issue: what still blocks it, the reviewer's sign-off (designguard.action.signoff), and the issue pack.
 * The sign-off is the reviewer's decision; DesignGuard only reports that it found no breaches.
 */
function IssuePanel({ base, assessedAt, canSignoff }: { base: string; assessedAt: string; canSignoff: boolean }) {
  const [status, setStatus] = useState<DgIssueStatus | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${base}/issue`, { cache: "no-store" });
      if (res.ok) setStatus(await res.json());
      else setError(`Could not load the issue status (${res.status}).`);
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    }
  }, [base]);

  useEffect(() => { void load(); }, [load, assessedAt]);

  async function sign() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}/issue`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ by: "", note }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) setStatus(body);
      else setError(typeof body?.error === "string" ? body.error : `Could not sign off (${res.status}).`);
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    }
    setBusy(false);
  }

  const issued = status?.issued;
  return (
    <SectionCard
      title={`Ready for issue · revision ${status?.revision ?? "…"}`}
      subtitle="A reviewer signs off the revision once its check has no FAIL, REVIEW or VERIFY finding and every tracked action is closed. A new check or a new revision needs a new sign-off."
    >
      <Box sx={{ display: "grid", gap: 2 }}>
        {error && <Alert severity="error">{error}</Alert>}
        {issued ? (
          <>
            <Alert severity="success">
              Signed off as ready for issue by <b>{issued.by}</b> on {formatStamp(issued.at)}.
              {issued.note ? ` Note: ${issued.note}` : ""}
            </Alert>
            <Box>
              <AppButton variant="primary" component="a" href={`${base}/issue-pack.pdf`} target="_blank" rel="noopener" startIcon={<Icon name="download" size={18} />}>
                Download issue pack (PDF)
              </AppButton>
            </Box>
            <Box sx={{ fontSize: 13, color: "var(--muted)" }}>The pack holds the sign-off, the compliance report and each PDF drawing marked up with its findings.</Box>
          </>
        ) : status && !status.ready ? (
          <Alert severity="warning">
            <Box sx={{ fontWeight: 600, mb: 0.5 }}>Not ready for issue yet</Box>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{status.blockers.map((b) => <li key={b}>{b}</li>)}</Box>
          </Alert>
        ) : status && canSignoff ? (
          <>
            <Box sx={{ fontSize: 14 }}>No breaches were found against the configured rules on this revision. Check the report and the marked-up drawings, then sign off.</Box>
            <FormField id="issue-note" label="Note (optional)">
              <OutlinedInput id="issue-note" value={note} onChange={(e) => setNote(e.target.value)} sx={fieldSx} inputProps={{ maxLength: 500 }} placeholder="e.g. Issue to client for approval" />
            </FormField>
            <Box>
              <AppButton variant="primary" loading={busy} onClick={sign} startIcon={<Icon name="shieldCheck" size={18} />}>
                Sign off as ready for issue
              </AppButton>
            </Box>
          </>
        ) : status ? (
          <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No breaches were found on this revision. A reviewer with sign-off permission can now sign it off for issue.</Box>
        ) : null}
      </Box>
    </SectionCard>
  );
}

/** Step 5: the report downloads (PDF, CSV, marked-up drawings), the status counts and the rules that did not apply. */
export default function ReportStep({
  jobRef, results, files, hasFiles, onDrawings, onResults, canSignoff = false,
}: {
  jobRef: string;
  results: DgResults | null;
  files: DgFile[];
  hasFiles: boolean;
  onDrawings: () => void;
  onResults: () => void;
  canSignoff?: boolean;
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
        {(results.guides_outdated?.length ?? 0) > 0 && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Checked against an older compliance guide:{" "}
            {results.guides_outdated!.map((g) => `${g.name} is now edition ${g.current_edition}, published ${g.current_published_on ?? "–"} (this check used edition ${g.checked_edition ?? "–"})`).join("; ")}.
            Run the check again before relying on this report.
          </Alert>
        )}
        {(results.guides?.length ?? 0) > 0 && (
          <Box sx={{ fontSize: 13.5, color: "var(--muted)", mb: 2 }}>
            Checked against compliance guide:{" "}
            {results.guides!.map((g) => `${g.name} (edition ${g.edition}, published ${g.published_on ?? "–"} by ${g.published_by ?? "–"})`).join("; ")}
          </Box>
        )}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5 }}>
          <AppButton variant="primary" component="a" href={`${base}/report.pdf`} target="_blank" rel="noopener" startIcon={<Icon name="report" size={18} />}>
            Open PDF report
          </AppButton>
          <AppButton component="a" href={`${base}/report.csv`} startIcon={<Icon name="download" size={18} />}>
            Download CSV
          </AppButton>
        </Box>
      </SectionCard>

      <IssuePanel base={base} assessedAt={results.assessed_at} canSignoff={canSignoff} />

      <SectionCard title="Marked-up drawings" subtitle="The drawing with the findings circled at the places the engine located them.">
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
