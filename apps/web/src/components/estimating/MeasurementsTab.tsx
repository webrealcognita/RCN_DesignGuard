"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import { useEffect, useMemo, useState } from "react";
import type { EstCtx } from "@/components/estimating/EstimateWorkspace";
import { CellInput, denseTableSx, Muted, numText, Tick } from "@/components/estimating/shared";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll from "@/components/ui/TableScroll";
import { parseNum } from "@/lib/estFormat";
import type { EstInput } from "@/lib/estTypes";

type Draft = { value: string; source: string; verified: boolean };
const toDraft = (i: EstInput | undefined): Draft => ({ value: numText(i?.value), source: i?.source ?? "", verified: !!i?.verified });
const same = (a: Draft, b: Draft) => a.value.trim() === b.value.trim() && a.source.trim() === b.source.trim() && a.verified === b.verified;

export default function MeasurementsTab({ ctx }: { ctx: EstCtx }) {
  const { est, info, canEdit, busy, update } = ctx;
  const inputs = est.doc.inputs;
  const initial = useMemo(() => Object.fromEntries(info.fields.map((f) => [f.key, toDraft(inputs[f.key])])), [info.fields, inputs]);
  const [d, setD] = useState(initial);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  useEffect(() => setD(initial), [initial]);

  const changed = info.fields.filter((f) => !same(d[f.key], initial[f.key]));
  const groups = [...new Set(info.fields.map((f) => f.group))];
  const set = (k: string, patch: Partial<Draft>) => setD((x) => ({ ...x, [k]: { ...x[k], ...patch } }));

  async function save() {
    const out: Record<string, { value: number | null; source: string; verified: boolean }> = {};
    for (const f of changed) {
      const v = parseNum(d[f.key].value);
      if (v === undefined) return setBad(`${f.label}: type a number.`);
      out[f.key] = { value: v, source: d[f.key].source.trim(), verified: d[f.key].verified };
    }
    setBad(null);
    await update({ inputs: out }, "inputs");
  }

  return (
    <SectionCard
      title="Measurements"
      subtitle="Take-off quantities from the drawings. Each needs a source (sheet and where on it) and a tick once checked."
      actions={
        <>
          <FormControlLabel control={<Switch checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />} label="Only unchecked" />
          {canEdit && (
            <AppButton variant="primary" onClick={save} disabled={!changed.length || !!busy}>
              {busy === "inputs" ? "Saving…" : changed.length ? `Save ${changed.length} change${changed.length === 1 ? "" : "s"}` : "Saved"}
            </AppButton>
          )}
        </>
      }
    >
      <Box sx={{ display: "grid", gap: 2 }}>
        {est.status === "APPROVED" && <Alert severity="info">This estimate is approved. Changing a figure reopens it for approval.</Alert>}
        {bad && <Alert severity="error">{bad}</Alert>}
        <Muted>DesignGuard figures and AI reads arrive on the Suggestions tab; applying one fills the figure here, unticked, for you to check.</Muted>
        {groups.map((g) => {
          const fields = info.fields.filter((f) => f.group === g && (!onlyOpen || !d[f.key].verified));
          if (!fields.length) return null;
          return (
            <Box key={g} sx={{ minWidth: 0 }}>
              <Box component="h3" sx={{ m: 0, mb: 1, fontSize: 14, fontWeight: 700, color: "var(--heading)" }}>{g}</Box>
              <TableScroll minWidth={720} label={`${g} measurements`}>
                {/* Fixed column widths so every group's columns line up under the one before. */}
                <Box component="table" sx={{ ...denseTableSx, tableLayout: "fixed" }}>
                  <colgroup>
                    <col /><col style={{ width: 132 }} /><col style={{ width: 72 }} /><col style={{ width: "32%" }} /><col style={{ width: 96 }} />
                  </colgroup>
                  <thead>
                    <tr><th>Measure</th><th style={{ textAlign: "right" }}>Value</th><th>Unit</th><th>Source</th><th>Checked</th></tr>
                  </thead>
                  <tbody>
                    {fields.map((f) => (
                      <tr key={f.key}>
                        <td>{f.label}</td>
                        <td style={{ textAlign: "right" }}>
                          <CellInput label={`${f.label} value`} value={d[f.key].value} disabled={!canEdit} onChange={(v) => set(f.key, { value: v })} />
                        </td>
                        <td>{f.unit}</td>
                        <td>
                          <CellInput label={`${f.label} source`} value={d[f.key].source} disabled={!canEdit} width="100%" align="left" onChange={(v) => set(f.key, { source: v })} />
                        </td>
                        <td>
                          <Tick label={`${f.label} checked`} checked={d[f.key].verified} disabled={!canEdit} onChange={(v) => set(f.key, { verified: v })} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Box>
              </TableScroll>
            </Box>
          );
        })}
      </Box>
    </SectionCard>
  );
}
