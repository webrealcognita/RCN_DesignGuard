"use client";

import Box from "@mui/material/Box";
import type { EstCtx } from "@/components/estimating/EstimateWorkspace";
import { Muted } from "@/components/estimating/shared";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { money, qty } from "@/lib/estFormat";

const R = { textAlign: "right" as const, whiteSpace: "nowrap" as const };

export default function BoqTab({ ctx }: { ctx: EstCtx }) {
  const { est } = ctx;
  const r = est.result;
  const m = est.doc.meta;
  const totals: [string, string][] = [
    ["Direct cost", money(r.direct, true)],
    [`Contingency (${m.contingency}%)`, money(r.contingency, true)],
    [`Sell ex tax (margin ${m.margin}%)`, money(r.sell, true)],
    [`Tax (${m.tax}%)`, money(r.tax, true)],
    ["Total", money(r.total, true)],
  ];
  return (
    <SectionCard
      title="Bill of quantities"
      subtitle="Net quantity from the measurements, order quantity after waste and pack size, cost from the rates. Labour is priced on the net quantity."
      actions={
        <AppButton component="a" href={`/api/estimating/estimates/${est.id}/boq.csv`} startIcon={<Icon name="download" size={18} />}>
          Export CSV
        </AppButton>
      }
    >
      <Box sx={{ display: "grid", gap: 2.5 }}>
        <TableScroll minWidth={960} label="Bill of quantities">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr>
                <th>Line</th><th>Unit</th><th style={R}>Net qty</th><th style={R}>Order qty</th>
                <th style={R}>Material</th><th style={R}>Labour</th><th style={R}>Cost</th><th>Source</th>
              </tr>
            </thead>
            <tbody>
              {r.rows.map((row) => (
                <tr key={row.code}>
                  <td>
                    <Box sx={{ fontFamily: "var(--mono)", fontSize: 12.5, color: "var(--muted)" }}>{row.code} · {row.trade}</Box>
                    <Box title={row.formula}>{row.desc}</Box>
                  </td>
                  <td>{row.unit}</td>
                  <td style={R}>{qty(row.net)}</td>
                  <td style={R}>{qty(row.qty)}</td>
                  <td style={R}>{money(row.material, true)}</td>
                  <td style={R}>{money(row.labour, true)}</td>
                  <td style={{ ...R, fontWeight: 700, color: row.cost === null ? "var(--review)" : "var(--heading)" }}>
                    {row.cost === null ? "Needs figures" : money(row.cost, true)}
                  </td>
                  <td><Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{row.source || "—"}</Box></td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
        <Box component="dl" sx={{ m: 0, display: "grid", gridTemplateColumns: "auto auto", justifyContent: "end", columnGap: 3, rowGap: 0.75 }}>
          {totals.map(([k, v], i) => (
            <Box key={k} sx={{ display: "contents", "& > *": { fontWeight: i === totals.length - 1 ? 800 : 500 } }}>
              <Box component="dt" sx={{ color: "var(--muted)" }}>{k}</Box>
              <Box component="dd" sx={{ m: 0, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{v}</Box>
            </Box>
          ))}
        </Box>
        <Muted>Lines marked &quot;Needs figures&quot; are missing a measurement or a rate; they add nothing to the totals and block approval until filled.</Muted>
      </Box>
    </SectionCard>
  );
}
