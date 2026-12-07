"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import InputAdornment from "@mui/material/InputAdornment";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { fieldSx } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { useToast } from "@/components/ui/Toast";
import { runAssessmentRequest } from "@/lib/dgClient";
import { fmtValue, plural, type TagTone } from "@/lib/dgFormat";
import type { DgEvidence, DgResolvedMeasure } from "@/lib/dgTypes";
import { Tag } from "./StatusTag";

type Measures = Record<string, DgResolvedMeasure>;

/** "file p.2" for one piece of drawing evidence. */
const where = (e: DgEvidence) => `${e.source}${e.page ? ` p.${e.page}` : ""}`;

/** What the assessment will use for a measure, with the reason it needs a look when it does. */
function usedTag(m: DgResolvedMeasure): { tone: TagTone; text: string } {
  if (m.source === "manual") return m.discrepancy ? { tone: "review", text: "differs from drawing" } : { tone: "neutral", text: "manual" };
  if (m.source === "drawing") return { tone: "neutral", text: "drawing" };
  return { tone: "verify", text: m.reason === "conflict" ? "conflict" : "missing" };
}

function DrawingValues({ m }: { m: DgResolvedMeasure }) {
  const list = m.drawing_values ?? [];
  if (list.length === 0) return <Box component="span" sx={{ color: "var(--muted)" }}>Not found</Box>;
  return (
    <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 0.5 }}>
      {list.map((e, i) => (
        <Box component="li" key={`${where(e)}-${i}`} sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1, minWidth: 0 }}>
          <Box component="span" sx={{ fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{fmtValue(e.value ?? null, m.unit)}</Box>
          <Box component="span" sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>{where(e)}</Box>
        </Box>
      ))}
    </Box>
  );
}

function Used({ m }: { m: DgResolvedMeasure }) {
  const tag = usedTag(m);
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
      {m.value !== null && <Box component="span" sx={{ fontWeight: 700, color: "var(--heading)", fontVariantNumeric: "tabular-nums" }}>{fmtValue(m.value, m.unit)}</Box>}
      <Tag tone={tag.tone}>{tag.text}</Tag>
    </Box>
  );
}

function Calculated({ measures }: { measures: Measures }) {
  const derived = Object.values(measures).filter((m) => m.derived);
  if (derived.length === 0) return null;
  const label = (k: string) => measures[k]?.label ?? k;
  return (
    <SectionCard title="Calculated" subtitle="Worked out from the values above, using the saved measurements.">
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 1.5 }}>
        {derived.map((m) => (
          <Box key={m.key} sx={{ p: 2, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)", display: "grid", gap: 0.5, alignContent: "start", minWidth: 0 }}>
            <Box sx={{ fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>{m.label}</Box>
            {m.value !== null ? (
              <Box sx={{ fontSize: 22, fontWeight: 800, letterSpacing: "-.01em", color: "var(--heading)", fontVariantNumeric: "tabular-nums" }}>{fmtValue(m.value, m.unit)}</Box>
            ) : (
              <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                <Tag tone="verify">{m.reason === "conflict" ? "conflict" : "missing"}</Tag>
                <Box sx={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)", overflowWrap: "anywhere" }}>
                  {m.missing_inputs?.length ? `Needs: ${m.missing_inputs.join(", ")}` : "Needs its inputs"}
                </Box>
              </Box>
            )}
            {(m.inputs?.length ?? 0) >= 2 && (
              <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>
                from {label(m.inputs![0])} ÷ {label(m.inputs![1])}
              </Box>
            )}
          </Box>
        ))}
      </Box>
    </SectionCard>
  );
}

const initial = (measures: Measures) =>
  Object.fromEntries(
    Object.values(measures).filter((m) => !m.derived).map((m) => [m.key, m.manual_value === null || m.manual_value === undefined ? "" : String(m.manual_value)]),
  );

/** Step 3: what the engine read from the drawings next to the manual entries that override it, and the calculated ratios. */
export default function MeasurementsStep({
  jobRef, measures, loadError, hasFiles, canAssess, onDrawings, onResults,
}: {
  jobRef: string;
  measures: Measures | null;
  loadError: boolean;
  hasFiles: boolean;
  canAssess: boolean;
  onDrawings: () => void;
  onResults: () => void;
}) {
  const router = useRouter();
  const [toast, show] = useToast();
  const [refreshing, startRefresh] = useTransition();
  const [toResults, setToResults] = useState(false);
  // Move on to Results only once the refreshed project (with its new results) has arrived.
  useEffect(() => {
    if (toResults && !refreshing) onResults();
  }, [toResults, refreshing, onResults]);
  const savedSig = JSON.stringify(measures ? initial(measures) : {});
  const [draft, setDraft] = useState<Record<string, string>>(() => JSON.parse(savedSig));
  // The entry fields restart from the saved values whenever those change (after a save, or a change elsewhere).
  useEffect(() => setDraft(JSON.parse(savedSig)), [savedSig]);
  const [busy, setBusy] = useState<"save" | "run" | null>(null);
  const [waiting, setWaiting] = useState(false);
  // Buttons stay busy until the refreshed project has arrived, so a quick second click cannot start another save or run.
  useEffect(() => {
    if (waiting && !refreshing) {
      setWaiting(false);
      setBusy(null);
    }
  }, [waiting, refreshing]);
  const [error, setError] = useState<string | null>(null);

  if (!hasFiles) {
    return (
      <SectionCard title="Measurements">
        <EmptyState
          icon="ruler" title="Upload a drawing first" body="Measurements are read from the drawings. Upload the drawing package, then check the values here."
          action={<AppButton variant="primary" onClick={onDrawings} endIcon={<Icon name="arrow" size={18} strokeWidth={2.2} />}>Go to drawings</AppButton>}
        />
      </SectionCard>
    );
  }
  if (loadError || !measures) {
    return (
      <SectionCard title="Measurements">
        <Alert severity="error">
          The measurements could not be loaded. Refresh the page; if this keeps happening, check that DesignGuard is running.
        </Alert>
      </SectionCard>
    );
  }

  const base = `/api/jobs/${encodeURIComponent(jobRef)}/designguard`;
  const rows = Object.values(measures).filter((m) => !m.derived);
  const saved = initial(measures);
  const dirty = rows.some((m) => (draft[m.key] ?? "").trim() !== saved[m.key]);
  const entered = rows.filter((m) => (draft[m.key] ?? "").trim() !== "").length;
  const attention = rows.filter((m) => m.value === null || m.discrepancy).length;

  /** The request body: every measure, empty = cleared. Returns null with `error` set when a value is not a number. */
  function body(): Record<string, number | null> | null {
    const out: Record<string, number | null> = {};
    for (const m of rows) {
      const t = (draft[m.key] ?? "").trim().replace(",", ".");
      if (t === "") {
        out[m.key] = null;
        continue;
      }
      const n = Number(t);
      if (!Number.isFinite(n)) {
        setError(`${m.label}: enter a number, for example 4.5.`);
        return null;
      }
      out[m.key] = n;
    }
    return out;
  }

  async function save(thenRun: boolean) {
    setError(null);
    let problem: string | null = null;
    let refreshed = false;
    setBusy(thenRun ? "run" : "save");
    try {
      if (dirty || !thenRun) {
        const payload = body();
        if (!payload) return;
        const res = await fetch(`${base}/measurements`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        if (!res.ok) {
          const b = await res.json().catch(() => ({}));
          problem = typeof b?.error === "string" ? b.error : `Could not save the measurements (${res.status}).`;
          setError(problem);
          return;
        }
      }
      if (thenRun) {
        problem = await runAssessmentRequest(jobRef);
        if (problem) {
          setError(`Measurements saved, but the assessment could not be run: ${problem}`);
          startRefresh(() => router.refresh());
          refreshed = true;
          return;
        }
        show("Measurements saved and assessment complete");
        startRefresh(() => router.refresh());
        refreshed = true;
        setToResults(true);
      } else {
        show("Measurements saved. Re-run the assessment to update the results.");
        startRefresh(() => router.refresh());
        refreshed = true;
      }
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    } finally {
      // After a refresh was started, the effect above clears busy once the new data has arrived.
      if (refreshed) setWaiting(true);
      else setBusy(null);
    }
  }

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <SectionCard
        title="Measurements"
        subtitle={`${plural(rows.length - attention, "value")} ready${attention ? `, ${attention} to check` : ""}. A manual entry overrides the drawing, and any difference is flagged for the reviewer.`}
      >
        <TableScroll minWidth={{ xs: 0, sm: 760 }} label="Measurements">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <Box component="th" scope="col" sx={smUpCell}>From drawings</Box>
                <th scope="col">Manual entry</th>
                <Box component="th" scope="col" sx={smUpCell}>Used</Box>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.key}>
                  <td>
                    <Box sx={{ display: "grid", gap: 0.5, minWidth: 0 }}>
                      <Box component="span" sx={{ fontWeight: 650, color: "var(--heading)" }}>{m.label}</Box>
                      <Box sx={{ ...phoneOnly }}>
                        <Box sx={{ fontSize: 12.5, color: "var(--muted)", mb: 0.25 }}>From drawings</Box>
                        <DrawingValues m={m} />
                        <Box sx={{ mt: 1 }}><Used m={m} /></Box>
                      </Box>
                    </Box>
                  </td>
                  <Box component="td" sx={smUpCell}><DrawingValues m={m} /></Box>
                  <Box component="td" sx={{ width: { xs: 148, sm: 190 }, verticalAlign: { xs: "top", sm: "middle" } }}>
                    {canAssess ? (
                      <OutlinedInput
                        value={draft[m.key] ?? ""}
                        onChange={(e) => setDraft((d) => ({ ...d, [m.key]: e.target.value }))}
                        placeholder="Not set"
                        inputProps={{ inputMode: "decimal", "aria-label": `${m.label}, manual entry${m.unit ? ` (${m.unit})` : ""}`, autoComplete: "off" }}
                        endAdornment={m.unit && <InputAdornment position="end" sx={{ color: "var(--muted)", "& p": { fontSize: 13.5, fontWeight: 600 } }}>{m.unit}</InputAdornment>}
                        sx={{ ...fieldSx, "& input": { ...fieldSx["& input"], textAlign: "right", fontVariantNumeric: "tabular-nums" } }}
                      />
                    ) : (
                      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>{m.manual_value == null ? "Not set" : fmtValue(m.manual_value, m.unit)}</Box>
                    )}
                  </Box>
                  <Box component="td" sx={smUpCell}><Used m={m} /></Box>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>

        {error && <Alert severity="error" role="alert" sx={{ mt: 2.5 }}>{error}</Alert>}
        {canAssess && (
          <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 1 }}>
            <Box sx={{ mr: "auto", fontSize: 13, color: dirty ? "var(--verify)" : "var(--muted)", fontWeight: dirty ? 650 : 500 }} aria-live="polite">
              {dirty ? "Unsaved changes" : `${plural(entered, "manual entry", "manual entries")}. Saving clears the current results until the assessment is re-run.`}
            </Box>
            <AppButton onClick={() => void save(false)} loading={busy === "save"} disabled={!dirty || busy !== null}>
              Save measurements
            </AppButton>
            <AppButton variant="primary" onClick={() => void save(true)} loading={busy === "run"} disabled={busy !== null} startIcon={<Icon name="play" size={16} />}>
              Save and run assessment
            </AppButton>
          </Box>
        )}
      </SectionCard>
      <Calculated measures={measures} />
      {toast}
    </Box>
  );
}
