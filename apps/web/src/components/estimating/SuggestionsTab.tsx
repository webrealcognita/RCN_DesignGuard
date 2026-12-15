"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useEffect, useState } from "react";
import type { DgFile, EstCtx } from "@/components/estimating/EstimateWorkspace";
import { CellInput, EstSelect, Muted, Row } from "@/components/estimating/shared";
import Chip from "@/components/qualitygate/Chip";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { qty } from "@/lib/estFormat";
import type { Candidate, EstAiStatus } from "@/lib/estTypes";

const ORIGIN: Record<Candidate["origin"], { label: string; color: string }> = {
  DESIGNGUARD: { label: "DesignGuard", color: "var(--teal-dark)" },
  AI: { label: "AI suggestion", color: "var(--review)" },
  RAPID: { label: "Concept estimate", color: "var(--link)" },
};

export default function SuggestionsTab({ ctx, files, aiStatus, canDesignGuard }: {
  ctx: EstCtx; files: DgFile[]; aiStatus: EstAiStatus | null; canDesignGuard: boolean;
}) {
  const { est, info, canEdit, busy, act, setEst, refresh } = ctx;
  const [fileId, setFileId] = useState(files[0]?.id ?? "");
  const [page, setPage] = useState("1");
  const running = est.reads.some((r) => r.status === "RUNNING");

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refresh(), 5000);
    return () => clearInterval(t);
  }, [running, refresh]);

  const label = (k: string) => info.fields.find((f) => f.key === k);
  const open = est.candidates.filter((c) => c.status === "OPEN");
  const decided = est.candidates.filter((c) => c.status !== "OPEN").slice(0, 12);
  const file = files.find((f) => f.id === fileId);
  const aiOff = est.ai_consent_scope === "NONE";

  async function fromDesignGuard() {
    const out = await act(`/api/estimating/estimates/${est.id}/designguard`, undefined, "dg");
    if (out) setEst(out);
  }
  async function readSheet() {
    const out = await act<{ id: string }>(`/api/estimating/estimates/${est.id}/ai-read`, { file_id: fileId, page: Number(page) }, "ai");
    if (out) await refresh();
  }
  async function decide(c: Candidate, how: "apply" | "dismiss") {
    const out = await act(`candidates/${c.id}/${how}`, { expected_version: est.version }, `${how}-${c.id}`);
    if (out) setEst(out);
  }

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      {canEdit && canDesignGuard && (
        <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "repeat(2, minmax(0, 1fr))" }, alignItems: "start" }}>
          <SectionCard title="From DesignGuard" subtitle="Figures DesignGuard already read from this job's drawings (building footprint, ceiling height).">
            <Box sx={{ display: "grid", gap: 1.5 }}>
              <Muted>They arrive as suggestions below; nothing changes until you apply one.</Muted>
              <Row><AppButton onClick={fromDesignGuard} disabled={!!busy}>{busy === "dg" ? "Reading…" : "Get DesignGuard figures"}</AppButton></Row>
            </Box>
          </SectionCard>
          <SectionCard title="Read a sheet with AI" subtitle="AI reads one drawing page and suggests take-off quantities, each with where it found them.">
            <Box sx={{ display: "grid", gap: 1.5 }}>
              {aiOff ? (
                <Alert severity="info">AI is off for this estimate. If the client agreed, change &quot;AI use&quot; on the Details tab.</Alert>
              ) : !aiStatus?.ready ? (
                <Alert severity="warning">AI is not available right now{aiStatus?.reason ? `: ${aiStatus.reason}` : "."}</Alert>
              ) : files.length === 0 ? (
                <Muted>Upload the drawings on the job page (DesignGuard) first.</Muted>
              ) : (
                <Row>
                  <Box sx={{ minWidth: 240, flex: 1 }}>
                    <EstSelect id="ai-file" label="Drawing" compact value={fileId} onChange={setFileId}
                      options={files.map((f) => ({ value: f.id, label: `${f.name} (${f.pages} p.)` }))} />
                  </Box>
                  <CellInput label="Page" value={page} width={72} onChange={setPage} />
                  <AppButton variant="primary" onClick={readSheet}
                    disabled={!!busy || running || !file || !(Number(page) >= 1 && Number(page) <= file.pages)}>
                    {running ? "Reading…" : "Read with AI"}
                  </AppButton>
                </Row>
              )}
              <Muted>AI never prices anything and its figures are only suggestions. One read at a time.</Muted>
            </Box>
          </SectionCard>
        </Box>
      )}

      <SectionCard title="Suggestions to check" subtitle="Apply puts the figure in Measurements, unticked, with its source. Check it against the drawing before ticking.">
        {open.length === 0 ? <Muted>No open suggestions.</Muted> : (
          <TableScroll minWidth={860} label="Open suggestions">
            <Box component="table" sx={tableSx}>
              <thead><tr><th>Measure</th><th style={{ textAlign: "right" }}>Suggested</th><th style={{ textAlign: "right" }}>Now</th><th>Where from</th><th /></tr></thead>
              <tbody>
                {open.map((c) => {
                  const f = label(c.field);
                  return (
                    <tr key={c.id}>
                      <td>
                        <Box>{f?.label ?? c.field}</Box>
                        <Chip color={ORIGIN[c.origin].color}>{ORIGIN[c.origin].label}</Chip>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{qty(c.value)} {f?.unit}</td>
                      <td style={{ textAlign: "right" }}>{qty(est.doc.inputs[c.field]?.value)}</td>
                      <td>
                        <Box sx={{ fontSize: 13.5 }}>{c.source}</Box>
                        {c.reason && <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{c.reason}</Box>}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {canEdit && (
                          <Row gap={0.75}>
                            <AppButton onClick={() => decide(c, "apply")} disabled={!!busy}>Apply</AppButton>
                            <AppButton onClick={() => decide(c, "dismiss")} disabled={!!busy}>Dismiss</AppButton>
                          </Row>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>

      {(est.reads.length > 0 || decided.length > 0) && (
        <SectionCard title="History">
          <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.75, fontSize: 13.5 }}>
            {est.reads.slice(0, 8).map((r) => (
              <li key={r.id}>
                AI read of {r.filename} p.{r.page}: {r.status === "RUNNING" ? "reading…" : r.status === "FAILED" ? `failed (${r.error ?? "no reason given"})` : `${r.found} figure${r.found === 1 ? "" : "s"} found`}
                {r.notes && <Box component="span" sx={{ color: "var(--muted)" }}> · {r.notes}</Box>}
                <Box component="span" sx={{ color: "var(--muted)" }}> · {r.started_by}</Box>
              </li>
            ))}
            {decided.map((c) => (
              <li key={c.id}>
                {label(c.field)?.label ?? c.field} {qty(c.value)}: {c.status === "APPLIED" ? "applied" : "dismissed"} by {c.decided_by ?? "someone"}
              </li>
            ))}
          </Box>
        </SectionCard>
      )}
    </Box>
  );
}
