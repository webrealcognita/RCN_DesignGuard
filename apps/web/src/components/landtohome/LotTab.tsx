"use client";

import Box from "@mui/material/Box";
import Chip from "@/components/qualitygate/Chip";
import { CellInput, denseTableSx, EstSelect, Muted, numText, Row, Tick } from "@/components/estimating/shared";
import { grid, NumField } from "@/components/landtohome/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll from "@/components/ui/TableScroll";
import { parseNum } from "@/lib/estFormat";
import { LIMIT_KEYS, type L2hDoc, type L2hMeta, type RangeSummary } from "@/lib/l2hTypes";

type Edit = (f: (d: L2hDoc) => void) => void;
type Bad = (id: string, bad: boolean) => void;

export default function LotTab({ doc, edit, onBad, meta, ranges, rangeId, setRangeId, training, canEdit, onDesignGuard, busy, canDesignGuard }: {
  doc: L2hDoc; edit: Edit; onBad: Bad; meta: L2hMeta; ranges: RangeSummary[]; rangeId: string; setRangeId: (v: string) => void;
  training: boolean; canEdit: boolean; onDesignGuard: () => void; busy: string | null; canDesignGuard: boolean;
}) {
  const lot = doc.lot;
  const off = !canEdit;
  const stateOpts = [{ value: "", label: "Choose…" }, ...meta.states.map((s) => ({ value: s, label: s }))];
  const rangeOpts = training
    ? ranges.filter((r) => r.training).map((r) => ({ value: r.id, label: r.name }))
    : [{ value: "", label: "Choose a reviewed range…" }, ...ranges.filter((r) => !r.training && r.status === "REVIEWED")
      .map((r) => ({ value: r.id, label: `${r.name}${r.client ? ` · ${r.client}` : ""} (v${r.version})` }))];
  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <SectionCard title="The lot" subtitle="From the title, plan of subdivision or the developer's lot details. Tick confirmed only after checking them.">
        <Box sx={grid()}>
          <Field id="lot-address" label="Address" value={lot.address} disabled={off} maxLength={200} onChange={(v) => edit((d) => { d.lot.address = v; })} />
          <EstSelect id="lot-state" label="State" value={lot.state} disabled={off} options={stateOpts} onChange={(v) => edit((d) => { d.lot.state = v; })} />
          <Field id="lot-council" label="Council (DesignGuard key)" value={lot.council} disabled={off} maxLength={80}
            hint="Lower case with dashes, as in DesignGuard, e.g. city-of-wyndham" onChange={(v) => edit((d) => { d.lot.council = v.toLowerCase(); })} />
          <Field id="lot-estate" label="Estate (DesignGuard key)" value={lot.estate} disabled={off} maxLength={80} onChange={(v) => edit((d) => { d.lot.estate = v.toLowerCase(); })} />
          <Field id="lot-zone" label="Zone" value={lot.zone} disabled={off} maxLength={20} onChange={(v) => edit((d) => { d.lot.zone = v; })} />
          <Field id="lot-density" label="Density code" value={lot.density_code} disabled={off} maxLength={10} onChange={(v) => edit((d) => { d.lot.density_code = v; })} />
          <NumField id="lot-width" label="Frontage width (m)" value={lot.width} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.lot.width = n; })} />
          <NumField id="lot-depth" label="Depth (m)" value={lot.depth} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.lot.depth = n; })} />
          <EstSelect id="lot-facing" label="Street faces" value={lot.facing} disabled={off} onChange={(v) => edit((d) => { d.lot.facing = v; })}
            options={[{ value: "", label: "Choose…" }, ...["N", "E", "S", "W"].map((v) => ({ value: v, label: v }))]} />
          <Field id="lot-soil" label="Soil class" value={lot.soil} disabled={off} maxLength={40} onChange={(v) => edit((d) => { d.lot.soil = v; })} />
          <NumField id="lot-land" label="Land price ($)" value={lot.land_cost} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.lot.land_cost = n; })} />
          <Field id="lot-overlays" label="Overlays" value={lot.overlays} disabled={off} maxLength={500} onChange={(v) => edit((d) => { d.lot.overlays = v; })} />
          <Field id="lot-source" label="Source of the lot details" value={lot.source} disabled={off} maxLength={300} onChange={(v) => edit((d) => { d.lot.source = v; })} />
        </Box>
        <Row>
          <Tick label="Corner lot" checked={lot.corner} disabled={off} onChange={(v) => edit((d) => { d.lot.corner = v; })} /> Corner lot
          <Tick label="Lot details confirmed" checked={lot.verified} disabled={off} onChange={(v) => edit((d) => { d.lot.verified = v; })} /> Lot details confirmed against the title
        </Row>
      </SectionCard>

      <SectionCard
        title="Planning limits"
        subtitle="Each limit with where it came from. DesignGuard limits keep their rule; a value you change becomes a manual entry."
        actions={canEdit && canDesignGuard && !training && (
          <AppButton onClick={onDesignGuard} disabled={!!busy}>{busy === "dg" ? "Asking DesignGuard…" : "Take limits from DesignGuard"}</AppButton>
        )}
      >
        <TableScroll minWidth={720} label="Planning limits">
          <Box component="table" sx={denseTableSx}>
            <thead><tr><th>Limit</th><th style={{ textAlign: "right" }}>Value</th><th>Source</th><th>From</th></tr></thead>
            <tbody>
              {LIMIT_KEYS.map((k) => {
                const l = doc.limits[k];
                return (
                  <tr key={k}>
                    <td>{meta.limits[k]}</td>
                    <td style={{ textAlign: "right" }}>
                      <CellInput label={`${meta.limits[k]} value`} value={numText(l.value)} disabled={off} onChange={(v) => {
                        const n = parseNum(v);
                        onBad(`limit-${k}`, n === undefined);
                        if (n !== undefined) edit((d) => { d.limits[k].value = n; });
                      }} />
                    </td>
                    <td><CellInput label={`${meta.limits[k]} source`} value={l.source} disabled={off} width="100%" align="left"
                      onChange={(v) => edit((d) => { d.limits[k].source = v; })} /></td>
                    <td>
                      {l.from === "DESIGNGUARD"
                        ? <Chip color={l.validated ? "var(--pass)" : "var(--review)"}>{`${l.rule_id ?? "DesignGuard"}${l.validated ? "" : " (draft)"}`}</Chip>
                        : <Muted>Manual</Muted>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Box>
        </TableScroll>
        <Muted>All four setbacks are needed to match designs. Any other blank limit is not checked and says so. Only a validated DesignGuard rule can turn a breach into a fail; everything else needs a person to review it.</Muted>
      </SectionCard>

      <SectionCard title="No-build zones" subtitle="Easements and other areas the house must keep out of, in metres from the front left corner.">
        <TableScroll minWidth={600} label="No-build zones">
          <Box component="table" sx={denseTableSx}>
            <thead><tr><th>Name</th><th>From left</th><th>From front</th><th>Width</th><th>Depth</th><th /></tr></thead>
            <tbody>
              {doc.exclusions.map((x, i) => (
                <tr key={i}>
                  <td><CellInput label={`Zone ${i + 1} name`} value={x.name} disabled={off} width="100%" align="left" onChange={(v) => edit((d) => { d.exclusions[i].name = v; })} /></td>
                  {(["x", "y", "w", "d"] as const).map((k) => (
                    <td key={k}><CellInput label={`Zone ${i + 1} ${k}`} value={numText(x[k])} disabled={off} onChange={(v) => {
                      const n = parseNum(v);
                      onBad(`ex-${i}-${k}`, n === undefined || n === null);
                      if (n !== undefined && n !== null) edit((d) => { d.exclusions[i][k] = n; });
                    }} /></td>
                  ))}
                  <td>{canEdit && <AppButton onClick={() => edit((d) => { d.exclusions.splice(i, 1); })}>Remove</AppButton>}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
        <Row>
          {canEdit && <AppButton onClick={() => edit((d) => { d.exclusions.push({ name: "No-build zone", x: 0, y: 0, w: 1, d: 1 }); })}>Add a zone</AppButton>}
          <Tick label="No-build zones confirmed" checked={doc.exclusions_confirmed} disabled={off} onChange={(v) => edit((d) => { d.exclusions_confirmed = v; })} />
          No-build zones confirmed (easements, services, covenants)
        </Row>
      </SectionCard>

      <SectionCard title="Client brief and product range">
        <Box sx={grid()}>
          <NumField id="brief-budget" label="Build budget ($)" value={doc.brief.budget} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.brief.budget = n; })} />
          <NumField id="brief-beds" label="Bedrooms (at least)" value={doc.brief.bedrooms} disabled={off} onBad={onBad} onChange={(n) => edit((d) => { d.brief.bedrooms = n; })} />
          <Field id="brief-type" label="Product type" value={doc.brief.product_type} disabled={off} maxLength={40} hint="Any, or a type from the range"
            onChange={(v) => edit((d) => { d.brief.product_type = v; })} />
          <EstSelect id="brief-range" label="Product range" value={rangeId} disabled={off || training} options={rangeOpts} onChange={setRangeId} />
        </Box>
        {!training && rangeOpts.length === 1 && <Muted>No reviewed product range yet: add one under Product ranges and have another person review it.</Muted>}
      </SectionCard>
    </Box>
  );
}
