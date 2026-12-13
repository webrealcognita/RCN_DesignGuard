"use client";

import Box from "@mui/material/Box";
import StatusTag from "@/components/designguard/StatusTag";
import EmptyState from "@/components/ui/EmptyState";
import KpiTile from "@/components/ui/KpiTile";
import { ago } from "@/lib/qgFormat";
import { canAddCheck } from "@/lib/qgKnowledge";
import type { AiRun, CheckResult, QgCheck } from "@/lib/qgTypes";
import AddToKnowledge from "./AddToKnowledge";
import AiCheckFailed from "./AiCheckFailed";
import AiOpinion from "./AiOpinion";
import { has, type PanelProps } from "./types";

const ORDER: CheckResult[] = ["FAIL", "REVIEW", "PASS"];
const NOTE: Record<CheckResult, string> = {
  FAIL: "Blocks Team Leader and QA/QC approval until drafting fixes it and the check is run again.",
  REVIEW: "A qualified person must check it; QA/QC records the evidence for each one.",
  PASS: "Met on the documents as uploaded.",
};

function CheckRow({ c, checks, run, roundId, canAdd }: { c: QgCheck; checks: QgCheck[]; run: AiRun | null; roundId: string; canAdd: boolean }) {
  return (
    <Box component="li" sx={{ display: "grid", gap: 0.75, p: 1.75, borderRadius: "12px", border: "1px solid var(--border)", bgcolor: "var(--surface)", minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, minWidth: 0 }}>
        <StatusTag status={c.result} />
        <Box sx={{ fontSize: 14, fontWeight: 700, color: "var(--heading)", lineHeight: 1.4, minWidth: 0, overflowWrap: "anywhere" }}>{c.title}</Box>
      </Box>
      <Box sx={{ fontSize: 13.5, lineHeight: 1.55, color: "var(--text)", overflowWrap: "anywhere" }}>{c.explanation}</Box>
      {c.qa_evidence && (
        <Box sx={{ fontSize: 13, lineHeight: 1.5, color: "var(--text)", p: 1.25, borderRadius: "10px", bgcolor: "var(--pass-bg)", border: "1px solid var(--pass-line)", overflowWrap: "anywhere" }}>
          <Box component="span" suppressHydrationWarning sx={{ fontWeight: 750, color: "var(--pass)" }}>QA/QC evidence{c.qa_by ? ` · ${c.qa_by}` : ""}{c.qa_at ? ` · ${ago(c.qa_at)}` : ""}: </Box>
          {c.qa_evidence}
        </Box>
      )}
      {c.kind === "redline_verification" && <AiOpinion check={c} checks={checks} run={run} />}
      {canAdd && canAddCheck(c.result) && <AddToKnowledge roundId={roundId} source={{ check_id: c.id }} label={c.title} />}
    </Box>
  );
}

/** Quality check results, worst first. The check itself runs from the next-step panel. */
export default function ChecksPanel({ round, perms, act }: PanelProps) {
  if (round.checks.length === 0) {
    return (
      <EmptyState
        icon="shieldCheck"
        title="The quality check has not run"
        body="It runs once every change is ticked and the revised drawings are uploaded: approved changes, schedules, BOQ totals and the client's rule pack."
      />
    );
  }
  const count = (r: CheckResult) => round.checks.filter((c) => c.result === r).length;
  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))" }}>
        <KpiTile label="FAIL" value={count("FAIL")} hint="Must be fixed" tone="FAIL" />
        <KpiTile label="REVIEW" value={count("REVIEW")} hint="Needs a person's check" tone="REVIEW" />
        <KpiTile label="PASS" value={count("PASS")} hint="Met as uploaded" tone="PASS" />
      </Box>
      <AiCheckFailed round={round} perms={perms} act={act} />
      {ORDER.map((r) => {
        const list = round.checks.filter((c) => c.result === r);
        if (list.length === 0) return null;
        return (
          <Box component="section" key={r} aria-label={`${r} checks`} sx={{ display: "grid", gap: 1.25 }}>
            <Box>
              <Box component="h3" sx={{ m: 0, fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>{r} · {list.length}</Box>
              <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{NOTE[r]}</Box>
            </Box>
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
              {list.map((c) => (
                <CheckRow key={c.id} c={c} checks={round.checks} run={round.ai.runs.check} roundId={round.id} canAdd={has(perms, "qg.kb.edit")} />
              ))}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
