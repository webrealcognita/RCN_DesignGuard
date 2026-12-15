"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CellInput, denseTableSx, Muted, numText, Row, useEstCall } from "@/components/estimating/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll from "@/components/ui/TableScroll";
import { parseNum } from "@/lib/estFormat";
import type { EstRule, LibraryRate, RateLibrary } from "@/lib/estTypes";

const NUMS = ["material", "labour", "waste", "pack"] as const;
type Draft = Record<(typeof NUMS)[number] | "source", string>;
const toDraft = (r: LibraryRate | undefined): Draft => ({
  material: numText(r?.material), labour: numText(r?.labour), waste: numText(r?.waste), pack: numText(r?.pack), source: r?.source ?? "",
});
const same = (a: Draft, b: Draft) => [...NUMS, "source" as const].every((k) => a[k].trim() === b[k].trim());

/** Client rate library: edit (any change makes it a draft again) and review by someone other than the last editor. */
export default function LibraryEditor({ initial, rules, canEdit, canReview }: {
  initial: RateLibrary; rules: EstRule[]; canEdit: boolean; canReview: boolean;
}) {
  const router = useRouter();
  const { call, busy, error } = useEstCall();
  const [lib, setLib] = useState(initial);
  const base = useMemo(() => Object.fromEntries(rules.map((r) => [r.code, toDraft(lib.rates?.[r.code])])), [rules, lib.rates]);
  const [d, setD] = useState(base);
  const [head, setHead] = useState({ client: lib.client, region: lib.region, date: lib.effective_date ?? "" });
  const [bad, setBad] = useState<string | null>(null);
  useEffect(() => setD(base), [base]);
  useEffect(() => setHead({ client: lib.client, region: lib.region, date: lib.effective_date ?? "" }), [lib]);

  const changed = rules.filter((r) => !same(d[r.code], base[r.code]));
  const headChanged = head.client !== lib.client || head.region !== lib.region || head.date !== (lib.effective_date ?? "");

  async function save() {
    const rates: Record<string, Record<string, unknown>> = {};
    for (const r of changed) {
      const row: Record<string, unknown> = { source: d[r.code].source.trim() };
      for (const k of NUMS) {
        const n = parseNum(d[r.code][k]);
        if (n === undefined) return setBad(`${r.code} ${k}: type a number.`);
        row[k] = n;
      }
      rates[r.code] = row;
    }
    setBad(null);
    const out = await call<RateLibrary>(`rate-libraries/${lib.id}`, {
      expected_version: lib.version, client: head.client.trim(), region: head.region.trim(),
      effective_date: head.date || null, ...(changed.length ? { rates } : {}),
    }, "PUT", "save");
    if (out) setLib(out);
  }

  async function review() {
    const out = await call<RateLibrary>(`rate-libraries/${lib.id}/review`, { expected_version: lib.version }, "POST", "review");
    if (out) {
      setLib(out);
      router.refresh();
    }
  }

  const dirty = changed.length > 0 || headChanged;
  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      {(error || bad) && <Alert severity="error">{bad ?? error}</Alert>}
      <SectionCard
        title={lib.status === "REVIEWED" ? `Reviewed v${lib.version}` : `Draft v${lib.version}`}
        subtitle={lib.status === "REVIEWED"
          ? `Reviewed by ${lib.reviewed_by} on ${lib.reviewed_at?.slice(0, 10)}. Estimates can use it.`
          : `Last changed by ${lib.last_editor}. Estimates can use it once someone else reviews it.`}
        actions={
          <>
            {canEdit && <AppButton variant={dirty ? "primary" : "secondary"} onClick={save} disabled={!dirty || !!busy}>{busy === "save" ? "Saving…" : "Save"}</AppButton>}
            {canReview && lib.status === "DRAFT" && (
              <AppButton variant="primary" onClick={review} disabled={dirty || lib.missing.length > 0 || !lib.effective_date || !!busy}>
                {busy === "review" ? "Reviewing…" : "Mark reviewed"}
              </AppButton>
            )}
          </>
        }
      >
        <Box sx={{ display: "grid", gap: 2 }}>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))" }}>
            <Field id="lib-client" label="Client" value={head.client} onChange={(v) => setHead((h) => ({ ...h, client: v }))} disabled={!canEdit} maxLength={150} />
            <Field id="lib-region" label="Region" value={head.region} onChange={(v) => setHead((h) => ({ ...h, region: v }))} disabled={!canEdit} maxLength={50} />
            <Field id="lib-date" label="Effective from" type="date" value={head.date} onChange={(v) => setHead((h) => ({ ...h, date: v }))} disabled={!canEdit} />
          </Box>
          {lib.status === "DRAFT" && (
            <Muted>
              {lib.missing.length
                ? `${lib.missing.length} line${lib.missing.length === 1 ? "" : "s"} still need a material rate, labour rate and source: ${lib.missing.slice(0, 8).join(", ")}${lib.missing.length > 8 ? "…" : ""}.`
                : lib.effective_date ? "Complete. Another estimator can review it." : "Complete. Set the date it applies from, then another estimator can review it."}
            </Muted>
          )}
        </Box>
      </SectionCard>
      <SectionCard title="Rates" subtitle="Changing any rate makes the library a draft again until it is reviewed.">
        <TableScroll minWidth={960} label="Library rates">
          <Box component="table" sx={denseTableSx}>
            <thead>
              <tr>
                <th>Line</th><th>Unit</th><th style={{ textAlign: "right" }}>Material</th><th style={{ textAlign: "right" }}>Labour</th>
                <th style={{ textAlign: "right" }}>Waste %</th><th style={{ textAlign: "right" }}>Pack</th><th>Source</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.code}>
                  <td>
                    <Box sx={{ fontFamily: "var(--mono)", fontSize: 12.5, color: "var(--muted)" }}>{r.code} · {r.trade}</Box>
                    <Box>{r.desc}</Box>
                  </td>
                  <td>{r.unit}</td>
                  {NUMS.map((k) => (
                    <td key={k} style={{ textAlign: "right" }}>
                      <CellInput label={`${r.code} ${k}`} value={d[r.code][k]} width={k === "waste" || k === "pack" ? 72 : 96} disabled={!canEdit}
                        onChange={(v) => setD((x) => ({ ...x, [r.code]: { ...x[r.code], [k]: v } }))} />
                    </td>
                  ))}
                  <td>
                    <CellInput label={`${r.code} source`} value={d[r.code].source} width="100%" align="left" disabled={!canEdit}
                      onChange={(v) => setD((x) => ({ ...x, [r.code]: { ...x[r.code], source: v } }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      </SectionCard>
      <Row><Muted>Reviewing needs every line complete, an effective date, and a reviewer who did not make the last change.</Muted></Row>
    </Box>
  );
}
