"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { CellInput, denseTableSx, EstSelect, Muted, numText, Row, Tick } from "@/components/estimating/shared";
import { CHECK_COLOR, CHECK_TEXT, grid, NumField } from "@/components/landtohome/shared";
import Chip from "@/components/qualitygate/Chip";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { parseNum, qty } from "@/lib/estFormat";
import type { AssessmentDetail, L2hDoc } from "@/lib/l2hTypes";

type Edit = (f: (d: L2hDoc) => void) => void;
type Bad = (id: string, bad: boolean) => void;

export default function PlanTab({ a, doc, edit, onBad, canEdit, dirty, busy, onCheck }: {
  a: AssessmentDetail; doc: L2hDoc; edit: Edit; onBad: Bad; canEdit: boolean; dirty: boolean; busy: string | null; onCheck: () => void;
}) {
  const p = doc.plan;
  const off = !canEdit;
  const res = a.plan_result;
  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <SectionCard title="Floor plan" subtitle="The plan's outline as rectangles (house, garage, alfresco), in metres from the plan's front left corner.">
        <Box sx={grid()}>
          <Field id="plan-name" label="Plan name" value={p.name} disabled={off} maxLength={120} onChange={(v) => edit((d) => { d.plan.name = v; })} />
          <Field id="plan-rev" label="Revision" value={p.revision} disabled={off} maxLength={20} onChange={(v) => edit((d) => { d.plan.revision = v; })} />
          <NumField id="plan-height" label="Building height (m)" value={p.height} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.plan.height = n; })} />
          <NumField id="plan-storeys" label="Storeys" value={p.storeys} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.plan.storeys = n; })} />
          <EstSelect id="plan-mode" label="Siting" value={p.mode} disabled={off} onChange={(v) => edit((d) => { d.plan.mode = v as "auto" | "fixed"; })}
            options={[{ value: "auto", label: "Find the best position" }, { value: "fixed", label: "At a set position" }]} />
          {p.mode === "fixed" && (
            <>
              <NumField id="plan-x" label="From the left boundary (m)" value={p.x} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.plan.x = n; })} />
              <NumField id="plan-y" label="From the front boundary (m)" value={p.y} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.plan.y = n; })} />
            </>
          )}
        </Box>
        <TableScroll minWidth={560} label="Plan parts">
          <Box component="table" sx={denseTableSx}>
            <thead><tr><th>Part</th><th>Left</th><th>Front</th><th>Width</th><th>Depth</th><th /></tr></thead>
            <tbody>
              {p.parts.map((x, i) => (
                <tr key={i}>
                  <td><CellInput label={`Part ${i + 1} name`} value={x.name} disabled={off} width="100%" align="left" onChange={(v) => edit((d) => { d.plan.parts[i].name = v; })} /></td>
                  {(["x", "y", "w", "d"] as const).map((k) => (
                    <td key={k}><CellInput label={`Part ${i + 1} ${k}`} value={numText(x[k])} disabled={off} onChange={(v) => {
                      const n = parseNum(v);
                      onBad(`part-${i}-${k}`, n === undefined || n === null);
                      if (n !== undefined && n !== null) edit((d) => { d.plan.parts[i][k] = n; });
                    }} /></td>
                  ))}
                  <td>{canEdit && <AppButton onClick={() => edit((d) => { d.plan.parts.splice(i, 1); })}>Remove</AppButton>}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
        <Row>
          {canEdit && p.parts.length < 25 && (
            <AppButton onClick={() => edit((d) => { d.plan.parts.push({ name: "Part", x: 0, y: 0, w: 1, d: 1 }); })}>Add a part</AppButton>
          )}
          <Tick label="Mirroring allowed" checked={p.mirror} disabled={off} onChange={(v) => edit((d) => { d.plan.mirror = v; })} /> Try it mirrored
          <Tick label="Measured from the drawing" checked={p.measured} disabled={off} onChange={(v) => edit((d) => { d.plan.measured = v; })} /> Measured from the issued drawing
        </Row>
      </SectionCard>

      <SectionCard
        title="Plan check" subtitle="The plan against the lot's limits. Unconfirmed inputs are Verify; a breach is a Fail only against a validated DesignGuard rule."
        actions={canEdit && <AppButton variant="primary" onClick={onCheck} disabled={!!busy || dirty}>{busy === "plan" ? "Checking…" : "Check the plan"}</AppButton>}
      >
        {dirty && <Alert severity="info">Save your changes first, then check.</Alert>}
        {res && a.plan_stale && <Alert severity="warning">The lot or plan changed since this check. Check again.</Alert>}
        {!res ? <Muted>Not checked yet.</Muted> : (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
            <Alert severity={res.outcome === "ACTION_REQUIRED" ? "error" : res.outcome === "REVIEW_REQUIRED" ? "warning" : "success"}>{res.outcome_text}</Alert>
            <TableScroll minWidth={760} label="Plan check">
              <Box component="table" sx={tableSx}>
                <thead><tr><th>Check</th><th>Result</th><th style={{ textAlign: "right" }}>Plan</th><th style={{ textAlign: "right" }}>Limit</th><th>Source</th><th>Note and action</th></tr></thead>
                <tbody>
                  {res.rows.map((r) => (
                    <tr key={r.name}>
                      <td>{r.name}</td>
                      <td><Chip color={CHECK_COLOR[r.status]}>{CHECK_TEXT[r.status]}</Chip></td>
                      <td style={{ textAlign: "right" }}>{qty(r.actual)}</td>
                      <td style={{ textAlign: "right" }}>{qty(r.limit)}</td>
                      <td style={{ fontSize: 13 }}>{r.source || "Not given"}{r.rule_ids.length ? ` (${r.rule_ids.join(", ")})` : ""}</td>
                      <td style={{ fontSize: 13 }}>{r.note}{r.status !== "PASS" && <Box sx={{ color: "var(--muted)" }}>{r.action}</Box>}</td>
                    </tr>
                  ))}
                </tbody>
              </Box>
            </TableScroll>
            <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 13, color: "var(--muted)" }}>{res.limitations.map((x) => <li key={x}>{x}</li>)}</Box>
          </Box>
        )}
      </SectionCard>
    </Box>
  );
}
