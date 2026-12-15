"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { EstCtx } from "@/components/estimating/EstimateWorkspace";
import { CellInput, denseTableSx, EstSelect, Muted, numText, Row, Tick } from "@/components/estimating/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll from "@/components/ui/TableScroll";
import { KIND_LABEL, money, moneyDelta, parseNum, stateText } from "@/lib/estFormat";
import type { CustomLine, Delta, EstimateDetail, EstimateSummary } from "@/lib/estTypes";

type Str<T> = { [K in keyof T]: T[K] extends boolean ? boolean : string };
const deltaDraft = (x: Delta): Str<Delta> => ({ code: x.code, net: numText(x.net), qty: numText(x.qty), reason: x.reason, verified: x.verified });
const CUSTOM_NUMS = ["net", "qty", "material", "labour"] as const;
const CUSTOM_TEXT = ["code", "trade", "desc", "unit", "source", "rateSource"] as const;
const customDraft = (x: CustomLine): Str<CustomLine> => ({
  ...Object.fromEntries(CUSTOM_TEXT.map((k) => [k, x[k]])),
  ...Object.fromEntries(CUSTOM_NUMS.map((k) => [k, numText(x[k])])), verified: x.verified,
}) as Str<CustomLine>;
const blankCustom: Str<CustomLine> = {
  code: "", trade: "", desc: "", unit: "", net: "", qty: "", material: "", labour: "", source: "", rateSource: "", verified: false,
};

function Family({ est }: { est: EstimateDetail }) {
  const link = (e: EstimateSummary) => (
    <Box component="li" key={e.id}>
      <Link href={`/estimating/${e.id}`}>{KIND_LABEL[e.kind]}: {e.title}</Link>
      <Box component="span" sx={{ color: "var(--muted)", fontSize: 13 }}> · {money(e.direct)} · {stateText(e)}</Box>
    </Box>
  );
  if (!est.parent && !est.children.length) return <Muted>No sales or production estimates from this one yet.</Muted>;
  return (
    <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.5 }}>
      {est.parent && link(est.parent)}
      {est.children.map(link)}
    </Box>
  );
}

export default function VariationsTab({ ctx }: { ctx: EstCtx }) {
  const { est, canEdit, busy, update, act, setEst } = ctx;
  const router = useRouter();
  const [deltas, setDeltas] = useState(() => est.doc.deltas.map(deltaDraft));
  const [custom, setCustom] = useState(() => est.doc.custom.map(customDraft));
  const [option, setOption] = useState("");
  const [preview, setPreview] = useState<{ before: number; after: number; delta: number } | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  useEffect(() => {
    setDeltas(est.doc.deltas.map(deltaDraft));
    setCustom(est.doc.custom.map(customDraft));
  }, [est.doc.deltas, est.doc.custom]);

  const kind = est.kind;
  const forks = kind === "MASTER" ? (["SALES", "PRODUCTION"] as const) : kind === "SALES" ? (["PRODUCTION"] as const) : [];
  const codes = est.result.rows.filter((r) => !est.doc.custom.some((c) => c.code === r.code)).map((r) => ({ value: r.code, label: `${r.code} ${r.desc}` }));

  async function fork(k: "SALES" | "PRODUCTION") {
    const out = await act("fork", { kind: k }, `fork-${k}`);
    if (out) router.push(`/estimating/${out.id}`);
  }

  async function saveDeltas() {
    const out = [];
    for (const [i, x] of deltas.entries()) {
      const net = parseNum(x.net), q = parseNum(x.qty);
      if (!x.code || net == null || q == null || !x.reason.trim()) return setBad(`Change ${i + 1}: choose a line and fill net, order quantity and reason.`);
      out.push({ code: x.code, net, qty: q, reason: x.reason.trim(), verified: x.verified });
    }
    setBad(null);
    await update({ deltas: out }, "deltas");
  }

  async function saveCustom() {
    const out = [];
    for (const [i, x] of custom.entries()) {
      const line: Record<string, unknown> = { verified: x.verified };
      for (const k of CUSTOM_TEXT) line[k] = x[k].trim();
      for (const k of CUSTOM_NUMS) {
        const n = parseNum(x[k]);
        if (n === undefined) return setBad(`Extra line ${i + 1}: ${k} must be a number.`);
        line[k] = n;
      }
      if (!line.code || !line.desc || !line.unit) return setBad(`Extra line ${i + 1}: code, description and unit are needed.`);
      out.push(line);
    }
    setBad(null);
    await update({ custom: out }, "custom");
  }

  async function runOption(apply: boolean) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(option);
    } catch {
      return setBad("The option is not valid JSON. Paste the reviewed option file as it was sent.");
    }
    setBad(null);
    const out = await act<{ before: number; after: number; delta: number; estimate?: EstimateDetail }>(
      "options", { expected_version: est.version, option: parsed, apply }, apply ? "option-apply" : "option-preview",
    );
    if (!out) return;
    setPreview(out);
    if (out.estimate) {
      setEst(out.estimate);
      setOption("");
    }
  }

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      {bad && <Alert severity="error">{bad}</Alert>}
      <SectionCard
        title="Sales and production estimates"
        subtitle="A sales or production estimate starts as a copy; the master it came from stays as the baseline to compare with."
        actions={canEdit && forks.map((k) => (
          <AppButton key={k} onClick={() => fork(k)} disabled={!!busy}>{busy === `fork-${k}` ? "Creating…" : `Make ${KIND_LABEL[k].toLowerCase()} estimate`}</AppButton>
        ))}
      >
        <Family est={est} />
      </SectionCard>

      {kind !== "MASTER" && (
        <SectionCard
          title="Changes from the master" subtitle="Add or take away quantity on a master line, with the reason (client choice, site condition)."
          actions={canEdit && (
            <>
              <AppButton onClick={() => setDeltas((x) => [...x, { code: codes[0]?.value ?? "", net: "", qty: "", reason: "", verified: false }])}>Add change</AppButton>
              <AppButton variant="primary" onClick={saveDeltas} disabled={!!busy}>{busy === "deltas" ? "Saving…" : "Save changes"}</AppButton>
            </>
          )}
        >
          {deltas.length === 0 ? <Muted>No changes from the master.</Muted> : (
            <TableScroll minWidth={860} label="Changes from the master">
              <Box component="table" sx={denseTableSx}>
                <thead><tr><th>Line</th><th>Net change</th><th>Order change</th><th>Reason</th><th>Checked</th><th /></tr></thead>
                <tbody>
                  {deltas.map((x, i) => {
                    const set = (p: Partial<Str<Delta>>) => setDeltas((all) => all.map((y, j) => (j === i ? { ...y, ...p } : y)));
                    return (
                      <tr key={i}>
                        <td style={{ minWidth: 240 }}><EstSelect id={`delta-${i}`} label="Line" compact value={x.code} options={codes} disabled={!canEdit} onChange={(v) => set({ code: v })} /></td>
                        <td><CellInput label="Net change" value={x.net} disabled={!canEdit} onChange={(v) => set({ net: v })} /></td>
                        <td><CellInput label="Order change" value={x.qty} disabled={!canEdit} onChange={(v) => set({ qty: v })} /></td>
                        <td><CellInput label="Reason" value={x.reason} width="100%" align="left" disabled={!canEdit} onChange={(v) => set({ reason: v })} /></td>
                        <td><Tick label="Checked" checked={x.verified} disabled={!canEdit} onChange={(v) => set({ verified: v })} /></td>
                        <td>{canEdit && <IconButton aria-label="Remove change" onClick={() => setDeltas((all) => all.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></IconButton>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </Box>
            </TableScroll>
          )}
        </SectionCard>
      )}

      <SectionCard
        title="Extra lines" subtitle="Items the standard BOQ does not cover. Each needs quantities, rates and their sources."
        actions={canEdit && (
          <>
            <AppButton onClick={() => setCustom((x) => [...x, { ...blankCustom }])}>Add line</AppButton>
            <AppButton variant="primary" onClick={saveCustom} disabled={!!busy}>{busy === "custom" ? "Saving…" : "Save lines"}</AppButton>
          </>
        )}
      >
        {custom.length === 0 ? <Muted>No extra lines.</Muted> : (
          <TableScroll minWidth={1280} label="Extra lines">
            <Box component="table" sx={denseTableSx}>
              <thead>
                <tr><th>Code</th><th>Trade</th><th>Description</th><th>Unit</th><th>Net</th><th>Order</th><th>Material</th><th>Labour</th><th>Qty source</th><th>Rate source</th><th>Checked</th><th /></tr>
              </thead>
              <tbody>
                {custom.map((x, i) => {
                  const set = (p: Partial<Str<CustomLine>>) => setCustom((all) => all.map((y, j) => (j === i ? { ...y, ...p } : y)));
                  const cell = (k: (typeof CUSTOM_TEXT)[number] | (typeof CUSTOM_NUMS)[number], w: number | string, left = false) => (
                    <td><CellInput label={k} value={x[k]} width={w} align={left ? "left" : "right"} disabled={!canEdit} onChange={(v) => set({ [k]: v })} /></td>
                  );
                  return (
                    <tr key={i}>
                      {cell("code", 80, true)}{cell("trade", 110, true)}{cell("desc", 200, true)}{cell("unit", 60, true)}
                      {cell("net", 80)}{cell("qty", 80)}{cell("material", 90)}{cell("labour", 90)}
                      {cell("source", 150, true)}{cell("rateSource", 150, true)}
                      <td><Tick label="Checked" checked={x.verified} disabled={!canEdit} onChange={(v) => set({ verified: v })} /></td>
                      <td>{canEdit && <IconButton aria-label="Remove line" onClick={() => setCustom((all) => all.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></IconButton>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>

      {kind !== "MASTER" && canEdit && (
        <SectionCard
          title="Reviewed options" subtitle="Paste an option bundle a reviewer approved for this client and master revision. Preview shows the cost change before it is applied."
          actions={
            <>
              <AppButton onClick={() => runOption(false)} disabled={!option.trim() || !!busy}>Preview</AppButton>
              <AppButton variant="primary" onClick={() => runOption(true)} disabled={!option.trim() || !!busy}>
                {busy === "option-apply" ? "Applying…" : "Apply option"}
              </AppButton>
            </>
          }
        >
          <Box sx={{ display: "grid", gap: 1.5 }}>
            <Field id="est-option" label="Option (JSON)" value={option} onChange={(v) => { setOption(v); setPreview(null); }} multiline minRows={5} maxLength={20000} />
            {preview && (
              <Alert severity="info">
                Direct cost {money(preview.before)} → {money(preview.after)} ({moneyDelta(preview.delta)}).
              </Alert>
            )}
            {est.doc.options.length > 0 && (
              <Row>
                <Muted>Applied:</Muted>
                {est.doc.options.map((o) => <Box key={o.id} component="span" sx={{ fontSize: 13.5 }}>{o.id} ({o.group})</Box>)}
              </Row>
            )}
          </Box>
        </SectionCard>
      )}
    </Box>
  );
}
