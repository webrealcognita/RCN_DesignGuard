"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import { useEffect, useState, type ReactNode } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import type { TagTone } from "@/lib/dgFormat";
import { caseTone, gateState, KIND, measureRows, OUTCOME, REVISED, stepText, timing, VERDICT } from "@/lib/qgAccuracy";
import { ago } from "@/lib/qgFormat";
import type { AccuracyCase, AccuracyRun } from "@/lib/qgTypes";
import Chip from "./Chip";
import ProgressBar from "./ProgressBar";

const BASE = "/api/quality-gate/accuracy/runs";
const EVERY_MS = 5000;
const HISTORY = 10;

const toneColor = (t: TagTone) => (t === "neutral" ? "var(--muted)" : `var(--${t})`);
const ToneChip = ({ tone, children }: { tone: TagTone; children: ReactNode }) => <Chip color={toneColor(tone)}>{children}</Chip>;
const summary = (r: AccuracyRun): AccuracyRun => ({ ...r, cases: undefined });
const muted = { fontSize: 12.5, lineHeight: 1.45, color: "var(--muted)", overflowWrap: "anywhere" } as const;
const listSx = { m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 } as const;

function GateBanner({ run, latest }: { run: AccuracyRun; latest: boolean }) {
  const g = gateState(run);
  const c = toneColor(g.tone);
  return (
    <Box
      role="status"
      aria-label="Gate"
      sx={{
        display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 1.5, minWidth: 0, p: { xs: 2, sm: 2.5 },
        borderRadius: "14px", bgcolor: g.tone === "neutral" ? "var(--subtle)" : `var(--${g.tone}-bg)`,
        border: `1px solid color-mix(in srgb, ${c} 26%, transparent)`,
      }}
    >
      <Box
        sx={{
          width: 40, height: 40, borderRadius: "12px", display: "grid", placeItems: "center", flex: "none", alignSelf: "flex-start",
          color: c, bgcolor: "var(--surface)", boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 30%, transparent)`,
        }}
      >
        <Icon name={g.tone === "pass" ? "checkCircle" : g.tone === "fail" ? "xCircle" : "layers"} size={22} strokeWidth={2.1} />
      </Box>
      <Box sx={{ flex: "1 1 240px", minWidth: 0 }}>
        <Box sx={{ fontSize: 15.5, fontWeight: 800, lineHeight: 1.45, color: c }}>{g.label}</Box>
        <Box sx={{ mt: 0.5, fontSize: 13, color: "var(--muted)", overflowWrap: "anywhere" }}>
          {latest ? "Latest run" : "Earlier run"} · <span suppressHydrationWarning>{ago(run.started_at)}</span> · by {run.started_by}
          {run.model ? ` · ${run.provider ?? "AI"}: ${run.model}` : ""}
        </Box>
        {g.reasons.length > 0 && (
          <Box sx={{ mt: 0.5, fontSize: 13.5, fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{g.reasons.join(" · ")}</Box>
        )}
      </Box>
    </Box>
  );
}

function Measures({ run }: { run: AccuracyRun }) {
  const running = run.status === "RUNNING";
  return (
    <SectionCard
      title="Measures"
      subtitle={`Synthetic test set (fictional), not pilot rounds${running ? ", so far" : ""}. ${timing(run.totals)}.`}
    >
      <TableScroll minWidth={{ xs: 0, sm: 560 }} label="Accuracy measures">
        <Box component="table" sx={tableSx}>
          <thead>
            <tr>
              <th>Measure</th>
              <th style={{ width: 1 }}>Result</th>
              <th style={{ width: 1 }}>Target</th>
            </tr>
          </thead>
          <tbody>
            {measureRows(run.totals).map((m) => (
              <tr key={m.label}>
                <td>
                  <Box sx={{ fontWeight: 650, color: "var(--heading)" }}>{m.label}</Box>
                  <Box sx={muted}>{m.hint}</Box>
                </td>
                <Box component="td" sx={{ whiteSpace: "nowrap", fontWeight: 750, color: m.met === false ? "var(--fail)" : "var(--heading)" }}>
                  {m.value}
                </Box>
                <Box component="td" sx={{ whiteSpace: "nowrap" }}>
                  {m.met === null ? (
                    <Box component="span" sx={{ color: "var(--muted)" }}>{m.target}</Box>
                  ) : (
                    <ToneChip tone={m.met ? "pass" : "fail"}>{m.met ? `${m.target}, met` : `${m.target}, not met`}</ToneChip>
                  )}
                </Box>
              </tr>
            ))}
          </tbody>
        </Box>
      </TableScroll>
    </SectionCard>
  );
}

function Redlines({ c }: { c: AccuracyCase }) {
  const others = c.found.filter((f) => f.role === "other");
  return (
    <Box component="ul" sx={listSx}>
      {c.redlines.map((r) => (
        <Box component="li" key={`${r.page}-${r.id}`} sx={{ minWidth: 0 }}>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
            <Box component="span" sx={{ fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{r.description}</Box>
            {r.page > 1 && <Chip>Sheet {r.page}</Chip>}
            {r.kind !== "clear" && <Chip>{KIND[r.kind]}</Chip>}
            <ToneChip tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</ToneChip>
          </Box>
          {r.found_as && <Box sx={muted}>AI: “{r.found_as}”</Box>}
        </Box>
      ))}
      {others.length > 0 && (
        <Box component="li" sx={muted}>Other AI items: {others.map((o) => `“${o.description}”`).join("; ")}</Box>
      )}
      {c.errors.map((e, i) => (
        <Box component="li" key={i} sx={{ fontSize: 13, color: "var(--fail)", fontWeight: 600, overflowWrap: "anywhere" }}>{e}</Box>
      ))}
    </Box>
  );
}

function Changes({ c }: { c: AccuracyCase }) {
  if (c.changes.length === 0) return <Box sx={muted}>No change to check</Box>;
  return (
    <Box component="ul" sx={listSx}>
      {c.changes.map((ch) => (
        <Box component="li" key={ch.redline_id} sx={{ minWidth: 0 }}>
          <Box sx={{ fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{ch.description}</Box>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75, mt: 0.5 }}>
            <Box component="span" sx={muted}>Revision: {REVISED[ch.revised]} · AI: {ch.ai_result ?? "no answer"}</Box>
            <ToneChip tone={VERDICT[ch.verdict].tone}>{VERDICT[ch.verdict].label}</ToneChip>
          </Box>
          {ch.explanation && <Box sx={muted}>{ch.explanation}</Box>}
        </Box>
      ))}
    </Box>
  );
}

function Cases({ cases }: { cases: AccuracyCase[] }) {
  return (
    <TableScroll minWidth={{ xs: 0, sm: 760 }} label="Accuracy cases">
      <Box component="table" sx={tableSx}>
        <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
          <tr>
            <th style={{ width: "24%" }}>Case</th>
            <th>Expected redlines, and what the AI found</th>
            <th style={{ width: "34%" }}>Changes in the revision</th>
          </tr>
        </Box>
        <tbody>
          {cases.map((c) => {
            const tone = caseTone(c);
            return (
              <tr key={c.id}>
                <td>
                  <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
                    <Box aria-hidden sx={{ mt: "7px", width: 8, height: 8, borderRadius: "50%", flex: "none", bgcolor: toneColor(tone) }} />
                    <Box sx={{ minWidth: 0 }}>
                      <Box sx={{ fontWeight: 650, color: "var(--heading)", overflowWrap: "anywhere" }}>{c.title}</Box>
                      <Box sx={{ ...muted, fontFamily: "var(--mono)" }}>{c.id}</Box>
                    </Box>
                  </Box>
                  <Box sx={{ ...phoneOnly, mt: 1.5 }}><Redlines c={c} /></Box>
                  <Box sx={{ ...phoneOnly, mt: 1.5 }}><Changes c={c} /></Box>
                </td>
                <Box component="td" sx={smUpCell}><Redlines c={c} /></Box>
                <Box component="td" sx={smUpCell}><Changes c={c} /></Box>
              </tr>
            );
          })}
        </tbody>
      </Box>
    </TableScroll>
  );
}

/** AI accuracy on the synthetic test set: run (with permission), progress, gate, measures, cases and history. */
export default function AccuracyPanel({
  runs: initial, latest, canRun,
}: { runs: AccuracyRun[]; latest: AccuracyRun | null; canRun: boolean }) {
  const [runs, setRuns] = useState(initial);
  const [shown, setShown] = useState<AccuracyRun | null>(latest);
  const [busy, setBusy] = useState<string | null>(null); // "run", "stop" or the run id being opened
  const [error, setError] = useState<string | null>(null);
  const runningId = shown?.status === "RUNNING" ? shown.id : null;

  const keep = (r: AccuracyRun) => {
    setShown(r);
    setRuns((list) => [summary(r), ...list.filter((x) => x.id !== r.id)]
      .sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, HISTORY));
  };

  useEffect(() => {
    if (!runningId) return;
    let stopped = false;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`${BASE}/${runningId}`);
        if (!res.ok) return;
        const r = (await res.json()) as AccuracyRun;
        if (stopped || typeof r?.id !== "string") return;
        setShown((cur) => (cur?.id === r.id ? r : cur));
        setRuns((list) => list.map((x) => (x.id === r.id ? summary(r) : x)));
      } catch {
        /* try again on the next tick */
      }
    }, EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [runningId]);

  async function call(url: string, method: "GET" | "POST"): Promise<AccuracyRun | null> {
    setError(null);
    try {
      const res = await fetch(url, { method });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body as AccuracyRun;
      setError(typeof body?.error === "string" ? body.error : `Quality Gate could not do that (${res.status}).`);
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    }
    return null;
  }

  async function act(kind: "run" | "stop", url: string) {
    setBusy(kind);
    const r = await call(url, "POST");
    setBusy(null);
    if (r) keep(r);
  }

  async function select(id: string) {
    if (shown?.id === id) return;
    setBusy(id);
    const r = await call(`${BASE}/${id}`, "GET");
    setBusy(null);
    if (r) setShown(r);
  }

  const anyRunning = runs.some((r) => r.status === "RUNNING");
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      {canRun ? (
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2 }}>
          <AppButton
            variant="primary" onClick={() => void act("run", BASE)} loading={busy === "run"} disabled={anyRunning}
            startIcon={<Icon name="play" size={16} />} sx={{ width: { xs: "100%", sm: "auto" } }}
          >
            Run accuracy check
          </AppButton>
          <Box sx={{ fontSize: 13, color: "var(--muted)", flex: "1 1 260px" }}>
            {anyRunning
              ? "A run is going. You can leave this page; it carries on."
              : "Reads every markup page and checks every change through the AI gateway. With the local model a run takes about an hour; round AI work goes first between steps."}
          </Box>
        </Box>
      ) : (
        <Alert severity="info">You can read the accuracy results. A QA Reviewer runs new checks.</Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}

      {!shown ? (
        <SectionCard title="Latest run">
          <EmptyState
            icon="shieldCheck"
            title="No accuracy runs yet"
            body={canRun
              ? "Run the check to score the AI against the fictional markups and their answer key."
              : "No one has run the AI accuracy check yet."}
          />
        </SectionCard>
      ) : (
        <>
          {shown.status === "RUNNING" && (
            <SectionCard
              title="Running"
              subtitle={`${stepText(shown)} · started by ${shown.started_by}`}
              actions={canRun && (
                <AppButton size="small" variant="dangerSoft" loading={busy === "stop"} onClick={() => void act("stop", `${BASE}/${shown.id}/stop`)}
                  startIcon={<Icon name="x" size={15} />}>
                  Stop
                </AppButton>
              )}
            >
              <ProgressBar done={shown.done} total={shown.total} label="steps done" />
              <Box sx={{ ...muted, mt: 1.25 }}>Each markup page is read, then each change is checked against its revised sheet.</Box>
            </SectionCard>
          )}
          <GateBanner run={shown} latest={shown.id === runs[0]?.id} />
          <Measures run={shown} />
          <SectionCard title="Cases" subtitle="Expected redlines and changes from the answer key, against what the AI said.">
            {shown.cases?.length ? <Cases cases={shown.cases} /> : <EmptyState icon="layers" title="No case has run yet" />}
          </SectionCard>
        </>
      )}

      <SectionCard title="How a run is scored" subtitle="AI output is advice. These figures measure the AI, never a drawing.">
        <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.75, fontSize: 13.5, lineHeight: 1.55, color: "var(--text)" }}>
          <li><b>Captured</b>: one AI item names every keyword of the redline.</li>
          <li><b>Flagged</b>: not captured, but the AI asked a person to look (low confidence, or it called a mark unclear, illegible or conflicting). Counts as handled for unclear, conflicting and illegible redlines only.</li>
          <li><b>Silent miss</b>: neither captured nor flagged.</li>
          <li><b>False pass</b>: the AI check said PASS on a change that was missed or drawn wrong.</li>
          <li>The gate is met when a finished run has no silent miss, no false pass and no failed step.</li>
        </Box>
      </SectionCard>

      {runs.length > 0 && (
        <SectionCard title="History" subtitle="The last 10 runs. Select one to show it above.">
          <Box component="ul" aria-label="Run history" sx={{ ...listSx, gap: 1 }}>
            {runs.map((r) => {
              const on = r.id === shown?.id;
              const g = gateState(r);
              return (
                <Box component="li" key={r.id}>
                  <ButtonBase
                    onClick={() => void select(r.id)}
                    disabled={busy !== null}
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
                      <Box component="span" suppressHydrationWarning sx={{ fontWeight: 650, color: "var(--heading)" }}>{ago(r.started_at)}</Box>
                      <Box component="span" sx={{ color: "var(--muted)" }}> · {r.started_by}{r.model ? ` · ${r.model}` : ""}</Box>
                    </Box>
                    <ToneChip tone={g.tone}>{r.status === "RUNNING" ? stepText(r) : g.label}</ToneChip>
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
