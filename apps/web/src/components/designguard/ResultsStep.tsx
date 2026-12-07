"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { useToast } from "@/components/ui/Toast";
import { actionCounts, trackedRules } from "@/lib/dgActions";
import { runAssessmentRequest } from "@/lib/dgClient";
import { plural } from "@/lib/dgFormat";
import type { DgAction, DgResults, DgRevision, Status } from "@/lib/dgTypes";
import FindingCard, { filterFindings, type FindingFilter } from "./FindingCard";
import OutcomeBanner from "./OutcomeBanner";
import RevisionCompare from "./RevisionCompare";

const STATUSES: Status[] = ["FAIL", "REVIEW", "VERIFY", "PASS"];
const RANK: Record<Status, number> = { FAIL: 0, REVIEW: 1, VERIFY: 2, PASS: 3 };

function Chip({ label, count, tone, active, onClick }: { label: string; count: number; tone?: Status; active: boolean; onClick: () => void }) {
  const c = tone ? `var(--${tone.toLowerCase()})` : "var(--link)";
  return (
    <ButtonBase
      onClick={onClick}
      aria-pressed={active}
      sx={{
        height: 36, px: 1.75, gap: 0.75, borderRadius: 999, fontSize: 13.5, fontWeight: 700, whiteSpace: "nowrap", flex: "none",
        color: active ? c : "var(--text)",
        bgcolor: active ? (tone ? `var(--${tone.toLowerCase()}-bg)` : "color-mix(in srgb, var(--link) 10%, transparent)") : "var(--surface)",
        boxShadow: `inset 0 0 0 1px ${active ? `color-mix(in srgb, ${c} 45%, transparent)` : "var(--border-strong)"}`,
        transition: "background-color .15s var(--ease), box-shadow .15s var(--ease), color .15s var(--ease)",
        "&:hover": { bgcolor: tone ? `var(--${tone.toLowerCase()}-bg)` : "color-mix(in srgb, var(--link) 7%, var(--surface))" },
        "&.Mui-focusVisible": { outline: "2px solid var(--teal)", outlineOffset: 2 },
      }}
    >
      {tone && <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: c }} />}
      {label}
      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 800 }}>{count}</Box>
    </ButtonBase>
  );
}

/** Step 4: the engine's outcome, filterable findings, and tracked actions. Never re-grades what the engine returned. */
export default function ResultsStep({
  jobRef, results, actions, canAssess, hasFiles, onDrawings, revision, revisions = [],
}: {
  jobRef: string;
  results: DgResults | null;
  actions: DgAction[];
  canAssess: boolean;
  hasFiles: boolean;
  onDrawings: () => void;
  /** Label of the current revision, and the earlier ones (oldest first). */
  revision?: string;
  revisions?: DgRevision[];
}) {
  const router = useRouter();
  const [toast, show] = useToast();
  const [refreshing, startRefresh] = useTransition();
  const [filter, setFilter] = useState<FindingFilter>("attention");
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState(false);
  // The run counts as running until the refreshed project (with the new results) has arrived, so a second click is impossible.
  useEffect(() => {
    if (waiting && !refreshing) {
      setWaiting(false);
      setRunning(false);
    }
  }, [waiting, refreshing]);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/jobs/${encodeURIComponent(jobRef)}/designguard`;
  const compare = revisions.length > 0 && revision && (
    <RevisionCompare
      key={revisions.length} jobRef={jobRef} current={revision} earlier={revisions.map((r) => r.label)}
      refreshKey={`${results?.assessed_at ?? "none"}|${hasFiles}`}
    />
  );

  const tracked = useMemo(() => trackedRules(actions), [actions]);
  const findings = useMemo(() => [...(results?.findings ?? [])].sort((a, b) => RANK[a.status] - RANK[b.status]), [results]);
  const counts = useMemo(() => {
    const c = { FAIL: 0, REVIEW: 0, VERIFY: 0, PASS: 0 };
    for (const f of findings) c[f.status] += 1;
    return c;
  }, [findings]);
  const attention = counts.FAIL + counts.REVIEW + counts.VERIFY;

  async function run() {
    setRunning(true);
    setError(null);
    const problem = await runAssessmentRequest(jobRef);
    if (problem) {
      setError(problem);
      setRunning(false);
    } else {
      show("Assessment complete");
      startRefresh(() => router.refresh());
      setWaiting(true);
    }
  }

  async function track(fid: string, owner: string): Promise<string | null> {
    try {
      const res = await fetch(`${base}/actions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fid, owner }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return typeof body?.error === "string" ? body.error : `Could not create the action (${res.status}).`;
      }
      show("Tracked action created");
      startRefresh(() => router.refresh());
      return null;
    } catch {
      return "Could not reach the platform. Check your connection and try again.";
    }
  }

  if (!results) {
    return (
      <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <SectionCard title="Results">
        {!hasFiles ? (
          <EmptyState
            icon="shieldCheck" title="Upload a drawing first" body="The assessment runs on the uploaded drawings."
            action={<AppButton variant="primary" onClick={onDrawings} endIcon={<Icon name="arrow" size={18} strokeWidth={2.2} />}>Go to drawings</AppButton>}
          />
        ) : (
          <>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            <EmptyState
              icon="shieldCheck"
              title="Not run yet"
              body={
                canAssess
                  ? "Run the assessment to check the drawings against the rules for this job. Any change to details, drawings or measurements clears earlier results, so it is re-run here."
                  : "Someone with the “Run DesignGuard assessments” permission runs the assessment."
              }
              action={
                canAssess && (
                  <AppButton variant="primary" onClick={() => void run()} loading={running} startIcon={<Icon name="play" size={16} />}>
                    Run assessment
                  </AppButton>
                )
              }
            />
          </>
        )}
        {toast}
      </SectionCard>
      {compare}
      </Box>
    );
  }

  const shown = filterFindings(findings, filter);
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <OutcomeBanner results={results} />
      {error && <Alert severity="error">{error}</Alert>}
      {actions.length > 0 && (
        <Box
          role="status"
          sx={{
            display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5, px: 2.5, py: 1.5,
            borderRadius: "12px", bgcolor: "var(--surface)", border: "1px solid var(--border)", fontSize: 14, color: "var(--text)",
          }}
        >
          <Box component="span" sx={{ fontWeight: 600 }}>
            {plural(actions.length, "tracked action")} · {actionCounts(actions).open} open · {actionCounts(actions).signoff} awaiting sign-off
          </Box>
          <AppButton component={NextLink} href="/designguard/actions" size="small" endIcon={<Icon name="arrow" size={16} />}>
            View Actions board
          </AppButton>
        </Box>
      )}
      <SectionCard
        title="Findings"
        subtitle="Each finding shows what the rule requires, what the drawings show, where, and what to do. The engine's grading is shown as returned."
        actions={
          canAssess && (
            <AppButton size="small" onClick={() => void run()} loading={running} startIcon={<Icon name="play" size={14} />}>
              Re-run assessment
            </AppButton>
          )
        }
      >
        <Box
          role="group"
          aria-label="Filter findings"
          sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 2.5 }}
        >
          <Chip label="Needs attention" count={attention} active={filter === "attention"} onClick={() => setFilter("attention")} />
          {STATUSES.map((s) => (
            <Chip key={s} label={s} count={counts[s]} tone={s} active={filter === s} onClick={() => setFilter(s)} />
          ))}
          <Chip label="All" count={findings.length} active={filter === "all"} onClick={() => setFilter("all")} />
        </Box>
        {shown.length === 0 ? (
          <EmptyState
            icon="shieldCheck"
            title={filter === "attention" ? "Nothing needs attention" : "No findings here"}
            body={filter === "attention" ? "No breaches found against the configured rules, and no evidence is missing. The PASS findings show how each rule was met." : "No findings have this status."}
            action={filter === "attention" && <AppButton size="small" onClick={() => setFilter("all")}>Show all findings</AppButton>}
          />
        ) : (
          <Box sx={{ display: "grid", gap: 2 }} aria-live="polite">
            {shown.map((f) => (
              <FindingCard key={f.fid} finding={f} tracked={tracked.has(f.rule_id)} canAssess={canAssess} onTrack={track} />
            ))}
          </Box>
        )}
      </SectionCard>
      {compare}
      {toast}
    </Box>
  );
}
