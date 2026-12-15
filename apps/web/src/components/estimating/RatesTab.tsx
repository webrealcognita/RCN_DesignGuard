"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { EstCtx } from "@/components/estimating/EstimateWorkspace";
import { CellInput, denseTableSx, EstSelect, Muted, numText, Row, Tick } from "@/components/estimating/shared";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll from "@/components/ui/TableScroll";
import { parseNum } from "@/lib/estFormat";
import type { EstRate, RateLibrary } from "@/lib/estTypes";

const NUMS = ["material", "labour", "waste", "pack"] as const;
type Draft = Record<(typeof NUMS)[number] | "source", string> & { verified: boolean };
const toDraft = (r: EstRate | undefined): Draft => ({
  material: numText(r?.material), labour: numText(r?.labour), waste: numText(r?.waste), pack: numText(r?.pack),
  source: r?.source ?? "", verified: !!r?.verified,
});
const same = (a: Draft, b: Draft) => a.verified === b.verified && [...NUMS, "source" as const].every((k) => a[k].trim() === b[k].trim());

export default function RatesTab({ ctx, libraries }: { ctx: EstCtx; libraries: RateLibrary[] }) {
  const { est, info, canEdit, busy, update, act, setEst } = ctx;
  const router = useRouter();
  const rates = est.doc.rates;
  const initial = useMemo(() => Object.fromEntries(info.rules.map((r) => [r.code, toDraft(rates[r.code])])), [info.rules, rates]);
  const [d, setD] = useState(initial);
  const [bad, setBad] = useState<string | null>(null);
  const reviewed = libraries.filter((l) => l.status === "REVIEWED");
  const [lib, setLib] = useState(reviewed[0]?.id ?? "");
  useEffect(() => setD(initial), [initial]);

  const changed = info.rules.filter((r) => !same(d[r.code], initial[r.code]));
  const set = (code: string, patch: Partial<Draft>) => setD((x) => ({ ...x, [code]: { ...x[code], ...patch } }));

  async function save() {
    const out: Record<string, Record<string, unknown>> = {};
    for (const r of changed) {
      const row: Record<string, unknown> = { source: d[r.code].source.trim(), verified: d[r.code].verified };
      for (const k of NUMS) {
        const n = parseNum(d[r.code][k]);
        if (n === undefined) return setBad(`${r.code} ${k}: type a number.`);
        row[k] = n;
      }
      out[r.code] = row;
    }
    setBad(null);
    await update({ rates: out }, "rates");
  }

  async function applyLibrary() {
    const out = await act("rates/from-library", { expected_version: est.version, library_id: lib }, "library");
    if (out) setEst(out);
  }

  async function saveAsLibrary() {
    const out = await act<RateLibrary>("/api/estimating/rate-libraries", {
      client: est.doc.meta.client, region: est.doc.meta.region, from_estimate: est.id,
    }, "new-library");
    if (out) router.push(`/estimating/rates/${out.id}`);
  }

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      {canEdit && (
        <SectionCard title="Client rate library" subtitle="Rates another estimator has reviewed, kept per client. Using one fills every rate with its source.">
          <Row>
            {reviewed.length ? (
              <>
                <Box sx={{ minWidth: 260 }}>
                  <EstSelect
                    id="est-library" label="Reviewed library" compact value={lib} onChange={setLib}
                    options={reviewed.map((l) => ({ value: l.id, label: `${l.client}${l.region ? ` (${l.region})` : ""} v${l.version}` }))}
                  />
                </Box>
                <AppButton onClick={applyLibrary} disabled={!lib || !!busy}>{busy === "library" ? "Filling…" : "Use these rates"}</AppButton>
              </>
            ) : (
              <Muted>No reviewed rate library yet.</Muted>
            )}
            <AppButton onClick={saveAsLibrary} disabled={!!busy || est.doc.meta.client.trim().length < 2}>
              Save these rates as a new library
            </AppButton>
          </Row>
        </SectionCard>
      )}
      <SectionCard
        title="Rates"
        subtitle="Material and labour rate per unit, waste % and pack size for each BOQ line. Each rate needs a source and a tick once checked."
        actions={canEdit && (
          <AppButton variant="primary" onClick={save} disabled={!changed.length || !!busy}>
            {busy === "rates" ? "Saving…" : changed.length ? `Save ${changed.length} change${changed.length === 1 ? "" : "s"}` : "Saved"}
          </AppButton>
        )}
      >
        {bad && <Alert severity="error" sx={{ mb: 2 }}>{bad}</Alert>}
        <TableScroll minWidth={1000} label="Rates">
          <Box component="table" sx={denseTableSx}>
            <thead>
              <tr>
                <th>Line</th><th>Unit</th><th style={{ textAlign: "right" }}>Material</th><th style={{ textAlign: "right" }}>Labour</th>
                <th style={{ textAlign: "right" }}>Waste %</th><th style={{ textAlign: "right" }}>Pack</th><th>Source</th><th>Checked</th>
              </tr>
            </thead>
            <tbody>
              {info.rules.map((r) => (
                <tr key={r.code}>
                  <td>
                    <Box sx={{ fontFamily: "var(--mono)", fontSize: 12.5, color: "var(--muted)" }}>{r.code} · {r.trade}</Box>
                    <Box>{r.desc}</Box>
                  </td>
                  <td>{r.unit}</td>
                  {NUMS.map((k) => (
                    <td key={k} style={{ textAlign: "right" }}>
                      <CellInput label={`${r.code} ${k}`} value={d[r.code][k]} width={k === "waste" || k === "pack" ? 72 : 96} disabled={!canEdit} onChange={(v) => set(r.code, { [k]: v })} />
                    </td>
                  ))}
                  <td>
                    <CellInput label={`${r.code} source`} value={d[r.code].source} width="100%" align="left" disabled={!canEdit} onChange={(v) => set(r.code, { source: v })} />
                  </td>
                  <td><Tick label={`${r.code} checked`} checked={d[r.code].verified} disabled={!canEdit} onChange={(v) => set(r.code, { verified: v })} /></td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      </SectionCard>
    </Box>
  );
}
