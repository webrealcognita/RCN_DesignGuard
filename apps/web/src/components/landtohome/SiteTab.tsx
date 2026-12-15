"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useState } from "react";
import { CellInput, denseTableSx, EstSelect, Muted, numText, Row } from "@/components/estimating/shared";
import { grid, NumField } from "@/components/landtohome/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll from "@/components/ui/TableScroll";
import { parseNum } from "@/lib/estFormat";
import type { L2hDoc, L2hMeta } from "@/lib/l2hTypes";

type Edit = (f: (d: L2hDoc) => void) => void;
type Bad = (id: string, bad: boolean) => void;
export type LibraryOption = { id: string; name: string; client: string; version: number };

const COSTS: [keyof Omit<L2hDoc["costs"], "source">, string][] = [
  ["site_base", "Base site costs ($)"], ["slope_rate", "Slope allowance ($ per m of fall)"], ["fall", "Fall across the lot (m)"],
  ["contingency", "Contingency (%)"], ["paving", "Paved share of open space (%)"], ["facade", "Facade upgrade ($)"],
  ["estate", "Estate requirements ($)"], ["services", "Services ($)"],
];
const CORNERS: [keyof NonNullable<L2hDoc["terrain"]["corners"]>, string][] = [
  ["fl", "Front left level (m)"], ["fr", "Front right level (m)"], ["rl", "Rear left level (m)"], ["rr", "Rear right level (m)"],
];

export default function SiteTab({ doc, edit, onBad, meta, training, canEdit, libraries, onLibrary, busy }: {
  doc: L2hDoc; edit: Edit; onBad: Bad; meta: L2hMeta; training: boolean; canEdit: boolean;
  libraries: LibraryOption[] | null; onLibrary: (id: string) => void; busy: string | null;
}) {
  const off = !canEdit;
  const t = doc.terrain;
  const [lib, setLib] = useState("");
  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <SectionCard title="Site cost allowances" subtitle="Allowances added to each design's base price. Give their source; they are indicative, not a quote.">
        <Box sx={grid()}>
          {COSTS.map(([k, label]) => (
            <NumField key={k} id={`cost-${k}`} label={label} value={doc.costs[k]} disabled={off} onBad={onBad}
              onChange={(n) => edit((d) => { d.costs[k] = n; })} />
          ))}
          <Field id="cost-source" label="Source of the allowances" value={doc.costs.source} disabled={off} maxLength={300}
            onChange={(v) => edit((d) => { d.costs.source = v; })} />
        </Box>
      </SectionCard>

      <SectionCard title="Levels and earthworks" subtitle="With levels, each design gets a formation level, cut and fill, retaining and an indicative earthworks cost. Without them, the slope allowance is used.">
        <Box sx={grid()}>
          <EstSelect id="terrain-mode" label="Levels" value={t.mode === "grid" ? "corners" : t.mode} disabled={off}
            onChange={(v) => edit((d) => { d.terrain.mode = v as "off" | "corners"; d.terrain.corners = d.terrain.corners ?? { fl: null, fr: null, rl: null, rr: null }; })}
            options={[{ value: "off", label: "No levels (slope allowance only)" }, { value: "corners", label: "Four corner levels" }]} />
          <Field id="terrain-source" label="Source of the levels" value={t.source} disabled={off} maxLength={300} onChange={(v) => edit((d) => { d.terrain.source = v; })} />
          <Field id="terrain-datum" label="Datum" value={t.datum} disabled={off} maxLength={40} onChange={(v) => edit((d) => { d.terrain.datum = v; })} />
          <Field id="terrain-date" label="Survey date" value={t.survey_date} disabled={off} maxLength={20} onChange={(v) => edit((d) => { d.terrain.survey_date = v; })} />
          {t.mode !== "off" && CORNERS.map(([k, label]) => (
            <NumField key={k} id={`corner-${k}`} label={label} value={t.corners?.[k] ?? null} disabled={off} onBad={onBad}
              onChange={(n) => edit((d) => { d.terrain.corners = { ...(d.terrain.corners ?? { fl: null, fr: null, rl: null, rr: null }), [k]: n }; })} />
          ))}
        </Box>
      </SectionCard>

      {t.mode !== "off" && (
        <SectionCard
          title="Earthworks rates" subtitle={t.rate_library ? `Excavation and imported fill from ${t.rate_library.label}; other rates as entered.` : "Every rate needs a source."}
        >
          {!training && canEdit && (
            libraries === null ? <Alert severity="info">AI Estimating rate libraries need AI Estimating access.</Alert> : (
              <Row>
                <Box sx={{ minWidth: 280 }}>
                  <EstSelect id="rate-lib" label="Reviewed rate library" value={lib} onChange={setLib}
                    options={[{ value: "", label: libraries.length ? "Choose…" : "No reviewed rate library yet" },
                      ...libraries.map((l) => ({ value: l.id, label: `${l.name}${l.client ? ` · ${l.client}` : ""} v${l.version}` }))]} />
                </Box>
                <AppButton onClick={() => onLibrary(lib)} disabled={!lib || !!busy}>{busy === "lib" ? "Taking rates…" : "Take excavation and fill rates"}</AppButton>
              </Row>
            )
          )}
          <TableScroll minWidth={560} label="Earthworks rates">
            <Box component="table" sx={denseTableSx}>
              <thead><tr><th>Rate</th><th style={{ textAlign: "right" }}>Value</th><th>Allowed</th></tr></thead>
              <tbody>
                {meta.rates.map((r) => (
                  <tr key={r.key}>
                    <td>{r.label}</td>
                    <td style={{ textAlign: "right" }}>
                      <CellInput label={r.label} value={numText(t.rates[r.key])} disabled={off} onChange={(v) => {
                        const n = parseNum(v);
                        onBad(`rate-${r.key}`, n === undefined);
                        if (n !== undefined) edit((d) => { d.terrain.rates[r.key] = n; });
                      }} />
                    </td>
                    <td><Muted>{r.min} to {r.max}</Muted></td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
          <Field id="rate-source" label="Source of the rates" value={t.rate_source} disabled={off} maxLength={500} onChange={(v) => edit((d) => { d.terrain.rate_source = v; })} />
        </SectionCard>
      )}
    </Box>
  );
}
