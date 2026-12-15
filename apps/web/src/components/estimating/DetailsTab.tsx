"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useEffect, useState } from "react";
import type { EstCtx } from "@/components/estimating/EstimateWorkspace";
import { EstSelect, Muted, numText } from "@/components/estimating/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import { CONSENT_LABEL, parseNum } from "@/lib/estFormat";
import type { Consent, EstimateDetail } from "@/lib/estTypes";

const TEXT = ["client", "project", "region", "revision", "estimator", "currency"] as const;
const PCT = ["margin", "tax", "contingency"] as const;
const LABEL: Record<(typeof TEXT)[number] | (typeof PCT)[number], string> = {
  client: "Client", project: "Project", region: "Region", revision: "Drawing revision", estimator: "Estimator",
  currency: "Currency", margin: "Margin (%)", tax: "Tax (%)", contingency: "Contingency (%)",
};

function draftOf(e: EstimateDetail) {
  const m = e.doc.meta;
  return {
    title: e.title, consent: e.ai_consent_scope,
    ...Object.fromEntries(TEXT.map((k) => [k, m[k] ?? ""])),
    ...Object.fromEntries(PCT.map((k) => [k, numText(m[k])])),
  } as Record<string, string>;
}

export default function DetailsTab({ ctx }: { ctx: EstCtx }) {
  const { est, canEdit, busy, update } = ctx;
  const [d, setD] = useState(() => draftOf(est));
  const [bad, setBad] = useState<string | null>(null);
  useEffect(() => setD(draftOf(est)), [est]);
  const set = (k: string) => (v: string) => setD((x) => ({ ...x, [k]: v }));

  async function save() {
    const meta: Record<string, unknown> = {};
    for (const k of TEXT) meta[k] = d[k].trim();
    for (const k of PCT) {
      const n = parseNum(d[k]);
      if (n === undefined) return setBad(`${LABEL[k]}: type a number.`);
      meta[k] = n;
    }
    setBad(null);
    await update({ title: d.title.trim(), ai_consent_scope: d.consent, meta }, "details");
  }

  return (
    <SectionCard
      title="Estimate details" subtitle="Who it is for, the drawing revision it prices and the commercial settings."
      actions={canEdit && <AppButton variant="primary" onClick={save} disabled={!!busy}>{busy === "details" ? "Saving…" : "Save details"}</AppButton>}
    >
      <Box sx={{ display: "grid", gap: 2 }}>
        {est.training && <Alert severity="info">Training example (fictional). Use it to learn the screens; it can never be approved.</Alert>}
        {bad && <Alert severity="error">{bad}</Alert>}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))" }}>
          <Field id="est-title" label="Title" value={d.title} onChange={set("title")} disabled={!canEdit} maxLength={150} />
          {TEXT.map((k) => (
            <Field key={k} id={`est-${k}`} label={LABEL[k]} value={d[k]} onChange={set(k)} disabled={!canEdit} maxLength={k === "currency" ? 3 : 200} />
          ))}
          {PCT.map((k) => (
            <Field key={k} id={`est-${k}`} label={LABEL[k]} value={d[k]} onChange={set(k)} disabled={!canEdit} />
          ))}
          <EstSelect
            id="est-consent" label="AI use agreed with the client" value={d.consent} disabled={!canEdit}
            onChange={(v) => set("consent")(v as Consent)}
            options={(Object.keys(CONSENT_LABEL) as Consent[]).map((k) => ({ value: k, label: CONSENT_LABEL[k] }))}
          />
        </Box>
        <Muted>
          AI only reads drawings when the client has agreed. &quot;Our own computers&quot; keeps every page on RCN machines;
          Claude also needs IT&apos;s approval. AI figures are always suggestions an estimator checks.
        </Muted>
      </Box>
    </SectionCard>
  );
}
