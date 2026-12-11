"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import { useMemo, useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { formatStamp, gateBlockers, plural, type TagTone } from "@/lib/dgFormat";
import type { DgGateCase, DgGateRun, DgGateVerdict, Status } from "@/lib/dgTypes";
import StatusTag, { Tag } from "./StatusTag";

const STATUSES: Status[] = ["FAIL", "REVIEW", "VERIFY", "PASS"];
const isStatus = (v: string): v is Status => (STATUSES as string[]).includes(v);

const VERDICT: Record<DgGateVerdict | "error", { label: string; tone: TagTone; rank: number }> = {
  false_pass: { label: "False pass", tone: "fail", rank: 0 },
  error: { label: "Error", tone: "fail", rank: 0 },
  missed: { label: "Missed", tone: "fail", rank: 1 },
  false_alarm: { label: "False alarm", tone: "review", rank: 2 },
  downgraded: { label: "Downgraded", tone: "verify", rank: 3 },
  match: { label: "Match", tone: "pass", rank: 4 },
};

/** The worst verdict among a case's checks; a case that could not run is an error. */
function caseVerdict(c: DgGateCase): DgGateVerdict | "error" {
  if (c.error) return "error";
  return c.checks.map((k) => k.verdict).sort((a, b) => VERDICT[a].rank - VERDICT[b].rank)[0] ?? "match";
}

const statusTag = (v: string | null) =>
  v && isStatus(v) ? <StatusTag status={v} /> : <Tag tone="neutral">{v ?? "Not raised"}</Tag>;

const mono = { fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" } as const;

function Checks({ c }: { c: DgGateCase }) {
  if (c.error) return <Box sx={{ fontSize: 13, color: "var(--fail)", fontWeight: 600, overflowWrap: "anywhere" }}>{c.error}</Box>;
  return (
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 0.75 }}>
      {c.checks.map((k) => (
        <Box component="li" key={`${k.rule_id}-${k.expected}`} sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
          <Box component="span" sx={{ ...mono, minWidth: 0 }}>{k.rule_id}</Box>
          {statusTag(k.expected)}
          <Box component="span" aria-label="then" sx={{ color: "var(--muted)", display: "grid" }}><Icon name="arrow" size={14} /></Box>
          {statusTag(k.actual)}
          {k.verdict !== "match" && <Tag tone={VERDICT[k.verdict].tone}>{VERDICT[k.verdict].label}</Tag>}
        </Box>
      ))}
    </Box>
  );
}

function CasesTable({ cases }: { cases: DgGateCase[] }) {
  const sorted = useMemo(
    () => [...cases].sort((a, b) => VERDICT[caseVerdict(a)].rank - VERDICT[caseVerdict(b)].rank),
    [cases],
  );
  const verdictTag = (c: DgGateCase) => {
    const v = VERDICT[caseVerdict(c)];
    return <Tag tone={v.tone}>{v.label}</Tag>;
  };
  return (
    <TableScroll minWidth={{ xs: 0, sm: 640 }} label="Accuracy cases">
      <Box component="table" sx={tableSx}>
        <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
          <tr>
            <th>Case</th>
            <th style={{ width: 1 }}>Kind</th>
            <th>Checks (expected, then actual)</th>
            <th style={{ width: 1 }}>Verdict</th>
          </tr>
        </Box>
        <tbody>
          {sorted.map((c) => (
            <tr key={c.name}>
              <td>
                <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 1.5 }}>
                  <Box sx={{ fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere", minWidth: 0 }}>{c.name}</Box>
                  <Box sx={{ ...phoneOnly, flex: "none" }}>{verdictTag(c)}</Box>
                </Box>
                <Box sx={{ ...phoneOnly, mt: 0.5, fontSize: 12.5, color: "var(--muted)" }}>{c.kind === "drawing" ? "Demo drawing" : "Manual measurements"}</Box>
                <Box sx={{ ...phoneOnly, mt: 1.25 }}><Checks c={c} /></Box>
              </td>
              <Box component="td" sx={{ ...smUpCell, whiteSpace: "nowrap", color: "var(--muted)" }}>{c.kind === "drawing" ? "Drawing" : "Manual"}</Box>
              <Box component="td" sx={smUpCell}><Checks c={c} /></Box>
              <Box component="td" sx={{ ...smUpCell, whiteSpace: "nowrap" }}>{verdictTag(c)}</Box>
            </tr>
          ))}
        </tbody>
      </Box>
    </TableScroll>
  );
}

function Banner({ run, latest }: { run: DgGateRun; latest: boolean }) {
  const met = run.summary.gate_met;
  const tone = met ? "pass" : "fail";
  const c = `var(--${tone})`;
  return (
    <Box
      role="status"
      sx={{
        display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 1.5, minWidth: 0,
        p: { xs: 2, sm: 2.5 }, borderRadius: "14px", bgcolor: `var(--${tone}-bg)`,
        border: `1px solid color-mix(in srgb, ${c} 26%, transparent)`,
      }}
    >
      <Box
        sx={{
          width: 40, height: 40, borderRadius: "12px", display: "grid", placeItems: "center", flex: "none", alignSelf: "flex-start",
          color: c, bgcolor: "var(--surface)", boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 30%, transparent)`,
        }}
      >
        <Icon name={met ? "checkCircle" : "xCircle"} size={22} strokeWidth={2.1} />
      </Box>
      <Box sx={{ flex: "1 1 240px", minWidth: 0 }}>
        <Box sx={{ fontSize: 15.5, fontWeight: 800, letterSpacing: ".02em", lineHeight: 1.45, color: c }}>{met ? "GATE MET" : "GATE NOT MET"}</Box>
        <Box sx={{ mt: 0.5, fontSize: 13, color: "var(--muted)", overflowWrap: "anywhere" }}>
          {latest ? "Latest run" : "Earlier run"} · {formatStamp(run.run_at)} · by {run.run_by} · rules{" "}
          <Box component="span" sx={{ fontFamily: "var(--mono)" }}>{run.rules_fingerprint.slice(0, 8)}</Box>
          {!met && gateBlockers(run.summary) && (
            <Box sx={{ mt: 0.5, fontSize: 13.5, fontWeight: 600, color: "var(--heading)" }}>{gateBlockers(run.summary)}</Box>
          )}
        </Box>
      </Box>
    </Box>
  );
}

const tile = (label: string, value: string | number, tone?: Status, hint?: string) => (
  <Box key={label} role="group" aria-label={label} sx={{ minWidth: 0, display: "grid" }}>
    <KpiTile label={label} value={value} tone={tone} hint={hint} />
  </Box>
);

/** Gate 2 accuracy report: run the check, read the latest result, and revisit earlier runs. */
export default function AccuracyReport({ runs: initial, latest, canRun = true }: { runs: DgGateRun[]; latest: DgGateRun | null; canRun?: boolean }) {
  const [runs, setRuns] = useState(initial);
  const [shown, setShown] = useState<DgGateRun | null>(latest);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = "/api/designguard/accuracy/runs";

  async function call(url: string, method: "GET" | "POST"): Promise<DgGateRun | null> {
    setError(null);
    try {
      const res = await fetch(url, { method });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body as DgGateRun;
      setError(typeof body?.error === "string" ? body.error : `The accuracy check failed (${res.status}).`);
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    }
    return null;
  }

  async function run() {
    setRunning(true);
    const r = await call(base, "POST");
    setRunning(false);
    if (!r) return;
    setRuns((list) => [{ ...r, cases: undefined }, ...list].slice(0, 20));
    setShown(r);
  }

  async function select(id: number) {
    if (shown?.id === id) return;
    setLoading(id);
    const r = await call(`${base}/${id}`, "GET");
    setLoading(null);
    if (r) setShown(r);
  }

  const s = shown?.summary;
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      {canRun ? (
      <Box
        sx={{
          display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, "@media print": { display: "none" },
        }}
      >
        <AppButton
          variant="primary" onClick={() => void run()} loading={running} startIcon={<Icon name="play" size={16} />}
          sx={{ width: { xs: "100%", sm: "auto" } }}
        >
          {running ? "Running…" : "Run accuracy check"}
        </AppButton>
        <Box sx={{ fontSize: 13, color: "var(--muted)", flex: "1 1 240px" }}>
          {running ? "Reading the demo drawings and checking every case. This can take a minute." : "Reads the demo drawings, so a run takes up to a minute."}
        </Box>
      </Box>
      ) : (
        <Alert severity="info">You can read the accuracy results. A QA Reviewer runs new checks.</Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}

      {!shown || !s ? (
        <SectionCard title="Latest run">
          <EmptyState
            icon="shieldCheck" title="No accuracy runs yet"
            body={canRun ? "Run the check to score the current rules against the fictional test set and the demo drawings." : "No one has run the accuracy check yet."}
          />
        </SectionCard>
      ) : (
        <>
          <Banner run={shown} latest={shown.id === runs[0]?.id} />
          <Box component="section" aria-label="Run totals" sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))" }}>
            {tile("Checks", s.checks, undefined, plural(s.cases, "case"))}
            {tile("False passes", s.false_passes, s.false_passes > 0 ? "FAIL" : undefined, "Must be zero")}
            {tile("Missed", s.missed, s.missed > 0 ? "FAIL" : undefined, "Must be zero")}
            {tile("Errors", s.errors, s.errors > 0 ? "FAIL" : undefined, "Must be zero")}
            {tile("Catch rate", s.catch_rate == null ? "n/a" : `${Math.round(s.catch_rate * 1000) / 10}%`)}
            {tile("False alarms", s.false_alarms)}
            {tile("Downgraded", s.downgraded)}
          </Box>
          <SectionCard title="Cases" subtitle="Cases with false passes or errors come first.">
            {shown.cases?.length ? <CasesTable cases={shown.cases} /> : <EmptyState icon="rules" title="No cases in this run" />}
          </SectionCard>
        </>
      )}

      {runs.length > 0 && (
        <SectionCard title="History" subtitle="Select a run to show it above.">
          <Box component="ul" aria-label="Run history" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
            {runs.map((r) => {
              const on = r.id === shown?.id;
              return (
                <Box component="li" key={r.id}>
                  <ButtonBase
                    onClick={() => void select(r.id)}
                    disabled={loading !== null}
                    aria-current={on ? "true" : undefined}
                    sx={{
                      width: "100%", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1,
                      textAlign: "left", px: 1.75, py: 1.25, borderRadius: "12px", fontFamily: "inherit", fontSize: 14, color: "var(--text)",
                      bgcolor: on ? "color-mix(in srgb, var(--link) 8%, var(--surface))" : "var(--surface)",
                      boxShadow: `inset 0 0 0 1px ${on ? "color-mix(in srgb, var(--link) 45%, transparent)" : "var(--border)"}`,
                      "&:hover": { bgcolor: "color-mix(in srgb, var(--link) 6%, var(--surface))" },
                      "&.Mui-focusVisible": { outline: "2px solid var(--teal)", outlineOffset: 2 },
                    }}
                  >
                    <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                      <Box component="span" sx={{ fontWeight: 650, color: "var(--heading)" }}>{formatStamp(r.run_at)}</Box>
                      <Box component="span" sx={{ color: "var(--muted)" }}> · {r.run_by}</Box>
                    </Box>
                    <Tag tone={r.summary.gate_met ? "pass" : "fail"}>{r.summary.gate_met ? "Met" : "Not met"}</Tag>
                  </ButtonBase>
                </Box>
              );
            })}
          </Box>
        </SectionCard>
      )}
    </Box>
  );
}
