"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import RapidLinks from "@/components/estimating/RapidLinks";
import { CellInput, denseTableSx, EstSelect, Muted, numText, Row, useEstCall } from "@/components/estimating/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { money, moneyDelta, parseNum, qty } from "@/lib/estFormat";
import type { EstMetaInfo, RapidDetail, RapidDoc } from "@/lib/estTypes";
import { rapidIssueText } from "@/lib/rapidIssues";

const TEXT = ["client", "region", "currency", "rateSource", "rateDate", "marketSource"] as const;
const NUMS = ["margin", "tax", "overhead", "contingency", "low", "high", "rateFactor", "target", "market"] as const;
const LABEL: Record<(typeof TEXT)[number] | (typeof NUMS)[number], string> = {
  client: "Client", region: "Region", currency: "Currency", rateSource: "Rate source", rateDate: "Rate date",
  marketSource: "Market price source", margin: "Margin (%)", tax: "Tax (%)", overhead: "Overhead (%)",
  contingency: "Contingency (%)", low: "Low band (%)", high: "High band (%)", rateFactor: "Regional rate factor",
  target: "Target price (incl. tax)", market: "Market price (incl. tax)",
};
const REF_TEXT = ["name", "date", "source", "client", "region", "currency"] as const;
const REF_NUMS = ["area", "cost", "factor"] as const;

type Strs = Record<string, string>;
type Draft = {
  title: string; basis: RapidDoc["basis"]; scope: string; text: Strs; nums: Strs; rates: Strs;
  scenarios: { name: string; values: Strs }[]; references: Strs[];
};

const strs = (o: Record<string, number | null | undefined>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, numText(o[k])]));

function toDraft(p: RapidDetail, info: EstMetaInfo["rapid"]): Draft {
  const d = p.doc;
  return {
    title: p.title, basis: d.basis, scope: d.scope,
    text: Object.fromEntries(TEXT.map((k) => [k, d[k] ?? ""])),
    nums: strs(d as unknown as Record<string, number | null>, [...NUMS]),
    rates: strs(d.rates, info.elements.map((e) => e.key)),
    scenarios: d.scenarios.map((s) => ({ name: s.name, values: strs(s.values, info.variables.map((v) => v.key)) })),
    references: d.references.map((r) => ({
      ...Object.fromEntries(REF_TEXT.map((k) => [k, r[k] ?? ""])), ...strs(r as unknown as Record<string, number | null>, [...REF_NUMS]),
    })),
  };
}

/** Numbers from the draft; throws a readable message for the first one that is not a number. */
function nums(o: Strs, where: (k: string) => string): Record<string, number | null> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => {
    const n = parseNum(v);
    if (n === undefined) throw new Error(`${where(k)}: type a number.`);
    return [k, n];
  }));
}

export default function RapidEditor({ initial, info, canEdit, canDesignGuard }: {
  initial: RapidDetail; info: EstMetaInfo["rapid"]; canEdit: boolean; canDesignGuard: boolean;
}) {
  const router = useRouter();
  const { call, busy, error } = useEstCall();
  const [p, setP] = useState(initial);
  const [d, setD] = useState(() => toDraft(initial, info));
  const [bad, setBad] = useState<string | null>(null);
  const [pick, setPick] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setD(toDraft(p, info)), [p, info]);

  const vLabel = (k: string) => info.variables.find((v) => v.key === k)?.label ?? k;
  const eLabel = (k: string) => info.elements.find((e) => e.key === k)?.label ?? k;
  const setScenario = (i: number, patch: Partial<Draft["scenarios"][number]>) =>
    setD((x) => ({ ...x, scenarios: x.scenarios.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  async function save() {
    let doc: RapidDoc;
    try {
      doc = {
        ...(d.text as unknown as Pick<RapidDoc, (typeof TEXT)[number]>), basis: d.basis, scope: d.scope,
        ...(nums(d.nums, (k) => LABEL[k as (typeof NUMS)[number]]) as unknown as Pick<RapidDoc, (typeof NUMS)[number]>),
        rates: nums(d.rates, eLabel),
        scenarios: d.scenarios.map((s) => ({ name: s.name.trim() || "Option", values: nums(s.values, (k) => `${s.name}: ${vLabel(k)}`) })),
        references: d.references.map((r, i) => ({
          ...(Object.fromEntries(REF_TEXT.map((k) => [k, r[k].trim()])) as Pick<RapidDoc["references"][number], (typeof REF_TEXT)[number]>),
          ...(nums(Object.fromEntries(REF_NUMS.map((k) => [k, r[k]])), (k) => `Reference ${i + 1} ${k}`) as Pick<RapidDoc["references"][number], (typeof REF_NUMS)[number]>),
        })),
      };
    } catch (e) {
      return setBad((e as Error).message);
    }
    setBad(null);
    const out = await call<RapidDetail>(`rapid/${p.id}`, { expected_version: p.version, title: d.title.trim(), doc }, "PUT", "save");
    if (out) setP(out);
  }

  async function remove() {
    const out = await call<{ deleted: string }>(`rapid/${p.id}`, undefined, "DELETE", "delete");
    if (out) router.push("/rapid-estimate");
  }

  const results = p.results;
  const shown = results[Math.min(pick, results.length - 1)];
  const full = d.scenarios.length >= info.max_scenarios;

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      <Alert severity="info">Concept estimate only: for comparing options early. Not for contract pricing, procurement or production.</Alert>
      {(bad || error) && <Alert severity="error">{bad ?? error}</Alert>}

      <SectionCard
        title="Compare options" subtitle="Saved figures. Price includes margin and tax; the band is the sensitivity range, not a guarantee."
        actions={
          <>
            <AppButton component="a" href={`/api/estimating/rapid/${p.id}/export.csv`} startIcon={<Icon name="download" size={18} />}>Export CSV</AppButton>
            {canEdit && <AppButton variant="primary" onClick={save} disabled={!!busy}>{busy === "save" ? "Saving…" : "Save and recalculate"}</AppButton>}
          </>
        }
      >
        <TableScroll minWidth={860} label="Option comparison">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr>
                <th>Option</th><th style={{ textAlign: "right" }}>Cost</th><th style={{ textAlign: "right" }}>Price</th>
                <th style={{ textAlign: "right" }}>Band</th><th style={{ textAlign: "right" }}>Per m²</th><th style={{ textAlign: "right" }} title="Cost above (+) or below (−) the most the target price allows">Cost vs target</th><th style={{ textAlign: "right" }} title="Price above (+) or below (−) the market price">Price vs market</th><th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={i}>
                  <td><Box component="button" type="button" onClick={() => setPick(i)} sx={{ all: "unset", cursor: "pointer", color: "var(--link)", fontWeight: i === pick ? 700 : 500 }}>{r.name}</Box></td>
                  {r.issues.length ? (
                    <td colSpan={6} style={{ color: "var(--review)" }}>{rapidIssueText(r.issues)}</td>
                  ) : (
                    <>
                      <td style={{ textAlign: "right" }}>{money(r.cost)}</td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{money(r.sell)}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{money(r.low)} – {money(r.high)}</td>
                      <td style={{ textAlign: "right" }}>{money(r.perM2)}</td>
                      <td style={{ textAlign: "right" }}>{moneyDelta(r.gap)}</td>
                      <td style={{ textAlign: "right" }}>{moneyDelta(r.priceGap)}</td>
                    </>
                  )}
                  <td><Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{(r.flags ?? []).join(" ")}</Box></td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      </SectionCard>

      <RapidLinks p={p} canEdit={canEdit} canDesignGuard={canDesignGuard} label={vLabel}
        onUse={(field, value) => setD((x) => ({ ...x, scenarios: x.scenarios.map((s) => ({ ...s, values: { ...s.values, [field]: numText(value) } })) }))} />

      {shown?.rows && (
        <SectionCard title={`Elements: ${shown.name}`} subtitle={`Gross area ${qty(shown.area)} m² · living ${qty(shown.living)} m² · roof ${qty(shown.roof)} m²`}>
          <TableScroll minWidth={640} label="Elemental breakdown">
            <Box component="table" sx={tableSx}>
              <thead><tr><th>Element</th><th style={{ textAlign: "right" }}>Quantity</th><th style={{ textAlign: "right" }}>Rate</th><th style={{ textAlign: "right" }}>Cost</th></tr></thead>
              <tbody>
                {shown.rows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.label}</td>
                    <td style={{ textAlign: "right" }}>{qty(r.qty)} {r.unit}</td>
                    <td style={{ textAlign: "right" }}>{money(r.rate, true)}{r.factor !== 1 ? ` ×${r.factor}` : ""}</td>
                    <td style={{ textAlign: "right" }}>{money(r.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        </SectionCard>
      )}

      <SectionCard
        title="Options" subtitle={`Up to ${info.max_scenarios}. Each column is one design option; change only what differs.`}
        actions={canEdit && (
          <AppButton disabled={full} onClick={() => setD((x) => ({ ...x, scenarios: [...x.scenarios, { name: `Option ${x.scenarios.length + 1}`, values: { ...x.scenarios[x.scenarios.length - 1].values } }] }))}>
            Add option (copy of last)
          </AppButton>
        )}
      >
        <TableScroll minWidth={300 + d.scenarios.length * 130} label="Option inputs">
          <Box component="table" sx={denseTableSx}>
            <thead>
              <tr>
                <th>Input</th>
                {d.scenarios.map((s, i) => (
                  <th key={i}>
                    <Row gap={0.5}>
                      <CellInput label={`Option ${i + 1} name`} value={s.name} width={110} align="left" disabled={!canEdit} maxLength={80} onChange={(v) => setScenario(i, { name: v })} />
                      {canEdit && d.scenarios.length > 1 && (
                        <IconButton size="small" aria-label={`Remove ${s.name}`} onClick={() => setD((x) => ({ ...x, scenarios: x.scenarios.filter((_, j) => j !== i) }))}>
                          <Icon name="x" size={14} />
                        </IconButton>
                      )}
                    </Row>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {info.variables.map((v) => (
                <tr key={v.key}>
                  <td>{v.label} <Box component="span" sx={{ color: "var(--muted)" }}>({v.unit})</Box></td>
                  {d.scenarios.map((s, i) => (
                    <td key={i}>
                      <CellInput label={`${s.name}: ${v.label}`} value={s.values[v.key]} width={110} disabled={!canEdit}
                        onChange={(val) => setScenario(i, { values: { ...s.values, [v.key]: val } })} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      </SectionCard>

      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "repeat(2, minmax(0, 1fr))" }, alignItems: "start" }}>
        <SectionCard title="Settings" subtitle="Commercial settings and where the rates come from.">
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 200px), 1fr))" }}>
            <Field id="rapid-title" label="Title" value={d.title} onChange={(v) => setD((x) => ({ ...x, title: v }))} disabled={!canEdit} maxLength={150} />
            {TEXT.map((k) => (
              <Field key={k} id={`rapid-${k}`} label={LABEL[k]} value={d.text[k]} disabled={!canEdit} maxLength={k === "currency" ? 3 : k === "rateDate" ? 10 : 300}
                onChange={(v) => setD((x) => ({ ...x, text: { ...x.text, [k]: v } }))} />
            ))}
            <EstSelect id="rapid-basis" label="Rates are" value={d.basis} disabled={!canEdit}
              onChange={(v) => setD((x) => ({ ...x, basis: v as RapidDoc["basis"] }))}
              options={[{ value: "Illustrative", label: "Illustrative" }, { value: "Builder-approved", label: "Approved by the builder" }]} />
            {NUMS.map((k) => (
              <Field key={k} id={`rapid-${k}`} label={LABEL[k]} value={d.nums[k]} disabled={!canEdit} onChange={(v) => setD((x) => ({ ...x, nums: { ...x.nums, [k]: v } }))} />
            ))}
          </Box>
          <Box sx={{ mt: 2 }}>
            <Field id="rapid-scope" label="Scope" value={d.scope} multiline minRows={2} maxLength={1000} disabled={!canEdit} onChange={(v) => setD((x) => ({ ...x, scope: v }))} />
          </Box>
        </SectionCard>
        <SectionCard title="Element rates" subtitle="Installed material and labour, ex tax, per unit.">
          <TableScroll minWidth={420} label="Element rates">
            <Box component="table" sx={denseTableSx}>
              <tbody>
                {info.elements.map((e) => (
                  <tr key={e.key}>
                    <td>{e.label}</td>
                    <td style={{ whiteSpace: "nowrap", color: "var(--muted)" }}>per {e.unit}</td>
                    <td style={{ textAlign: "right" }}>
                      <CellInput label={`${e.label} rate`} value={d.rates[e.key]} disabled={!canEdit} onChange={(v) => setD((x) => ({ ...x, rates: { ...x.rates, [e.key]: v } }))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        </SectionCard>
      </Box>

      <SectionCard
        title="Past jobs to compare" subtitle="Comparable completed jobs, normalised per m² for a sense check."
        actions={canEdit && (
          <AppButton disabled={d.references.length >= 20} onClick={() => setD((x) => ({ ...x, references: [...x.references, { name: "", date: "", source: "", client: "", region: "", currency: "AUD", area: "", cost: "", factor: "" }] }))}>
            Add past job
          </AppButton>
        )}
      >
        {d.references.length === 0 ? <Muted>None added.</Muted> : (
          <TableScroll minWidth={1100} label="Past jobs">
            <Box component="table" sx={denseTableSx}>
              <thead><tr><th>Name</th><th>Date</th><th>Source</th><th>Client</th><th>Region</th><th>Cur.</th><th>Area m²</th><th>Cost</th><th>Factor</th><th>Per m²</th><th /></tr></thead>
              <tbody>
                {d.references.map((r, i) => {
                  const set = (k: string) => (v: string) => setD((x) => ({ ...x, references: x.references.map((y, j) => (j === i ? { ...y, [k]: v } : y)) }));
                  return (
                    <tr key={i}>
                      {[...REF_TEXT, ...REF_NUMS].map((k) => (
                        <td key={k}><CellInput label={`Past job ${i + 1} ${k}`} value={r[k]} width={k === "source" || k === "name" ? 160 : k === "currency" ? 56 : 90}
                          align={(REF_NUMS as readonly string[]).includes(k) ? "right" : "left"} disabled={!canEdit} onChange={set(k)} /></td>
                      ))}
                      <td style={{ textAlign: "right" }}>{money(p.references[i]?.normalised)}</td>
                      <td>{canEdit && <IconButton aria-label="Remove past job" onClick={() => setD((x) => ({ ...x, references: x.references.filter((_, j) => j !== i) }))}><Icon name="trash" size={16} /></IconButton>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>

      {canEdit && (
        <Row>
          {confirmDelete ? (
            <>
              <Muted>Delete this concept estimate for good?</Muted>
              <AppButton variant="danger" onClick={remove} disabled={!!busy}>Yes, delete</AppButton>
              <AppButton onClick={() => setConfirmDelete(false)}>Keep it</AppButton>
            </>
          ) : (
            <AppButton variant="dangerSoft" onClick={() => setConfirmDelete(true)}>Delete concept estimate</AppButton>
          )}
        </Row>
      )}
    </Box>
  );
}
