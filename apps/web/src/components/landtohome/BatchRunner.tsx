"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useState } from "react";
import { EstSelect, Muted, Row } from "@/components/estimating/shared";
import { DESIGN_COLOR, useL2hCall } from "@/components/landtohome/shared";
import Chip from "@/components/qualitygate/Chip";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { money } from "@/lib/estFormat";
import { BATCH_COLUMNS, BATCH_EXAMPLE, parseBatch } from "@/lib/l2hBatch";
import type { BatchOut, RangeSummary } from "@/lib/l2hTypes";

/** Many lots against one range (land developers): nothing is stored. */
export default function BatchRunner({ ranges, canRun }: { ranges: RangeSummary[]; canRun: boolean }) {
  const { call, busy, error } = useL2hCall();
  const usable = ranges.filter((r) => r.training || r.status === "REVIEWED");
  const [range, setRange] = useState(usable[0]?.id ?? "");
  const [text, setText] = useState("");
  const [bad, setBad] = useState<string | null>(null);
  const [out, setOut] = useState<BatchOut | null>(null);

  async function run() {
    const p = parseBatch(text);
    if (!p.ok) return setBad(p.error);
    setBad(null);
    const r = await call<BatchOut>("batch", { catalogue_id: range, lots: p.lots }, "POST", "batch");
    if (r) setOut(r);
  }

  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <SectionCard title="Lots" subtitle={`Paste a table with a header row (CSV or from a spreadsheet). Columns: ${BATCH_COLUMNS.join(", ")}.`}>
        <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: "minmax(0, 1fr)" }}>
          {(bad || error) && <Alert severity="error">{bad ?? error}</Alert>}
          <Box sx={{ maxWidth: 420 }}>
            <EstSelect id="batch-range" label="Product range" value={range} onChange={setRange}
              options={usable.length ? usable.map((r) => ({ value: r.id, label: `${r.name}${r.training ? "" : ` (reviewed v${r.version})`}` })) : [{ value: "", label: "No reviewed range yet" }]} />
          </Box>
          <Field id="batch-text" label="Lots table" value={text} onChange={setText} multiline minRows={8} maxLength={200_000} placeholder={BATCH_EXAMPLE} />
          <Box sx={{ display: "grid", gap: 1.25, gridTemplateColumns: "minmax(0, 1fr)" }}>
            <Row>
              {canRun && <AppButton variant="primary" onClick={run} disabled={!!busy || !range || !text.trim()}>{busy ? "Matching…" : "Match every lot"}</AppButton>}
              <AppButton onClick={() => setText(BATCH_EXAMPLE)}>Fill with the example (fictional)</AppButton>
            </Row>
            <Muted>Setbacks are required; a blank limit is not checked. Nothing here is saved: start a lot assessment for a lot you take further.</Muted>
          </Box>
        </Box>
      </SectionCard>

      {out && (
        <SectionCard title="Results" subtitle={`${out.catalogue.name}${out.training ? " (fictional training range)" : ""} · ${out.lots.length} lots`}>
          <TableScroll minWidth={760} label="Batch results">
            <Box component="table" sx={tableSx}>
              <thead><tr><th>Lot</th><th>Designs that fit</th><th>Best indicative build</th><th>Not suitable</th></tr></thead>
              <tbody>
                {out.lots.map((l) => {
                  const fit = (l.designs ?? []).filter((d) => d.status !== "NOT_SUITABLE");
                  const best = fit.filter((d) => d.build !== null).sort((x, y) => (x.build ?? 0) - (y.build ?? 0))[0];
                  return (
                    <tr key={l.ref}>
                      <td>{l.ref}</td>
                      {l.error ? <td colSpan={3}><Chip color="var(--fail)">{l.error}</Chip></td> : (
                        <>
                          <td>{fit.length ? fit.map((d) => <Box key={d.name}><Chip color={DESIGN_COLOR[d.status]}>{`${d.name}: ${d.status_text}`}</Chip></Box>) : "None"}</td>
                          <td>{best ? `${best.name}, ${money(best.build)}` : "—"}</td>
                          <td style={{ fontSize: 13 }}>{(l.designs ?? []).filter((d) => d.status === "NOT_SUITABLE").map((d) => d.name).join(", ") || "—"}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Box>
          </TableScroll>
          <Muted>{out.disclaimer}</Muted>
        </SectionCard>
      )}
    </Box>
  );
}
