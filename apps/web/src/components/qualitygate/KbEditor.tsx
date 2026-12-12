"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useState, type ReactNode } from "react";
import { GuideSelect } from "@/components/designguard/guides/shared";
import AppButton from "@/components/ui/AppButton";
import { formError, KIND_LABEL, type KbForm } from "@/lib/qgKnowledge";
import { todayIso } from "@/lib/qgFormat";
import { KB_KINDS, type KbKind } from "@/lib/qgTypes";
import { Field } from "./inputs";

const grid = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))" } as const;

/** The fields of a knowledge entry, for a new entry and for an edit. Checked here first; the engine checks again. */
export default function KbEditor({
  initial, submitLabel, busy, error, onSubmit, onCancel, note,
}: {
  initial: KbForm;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: (f: KbForm) => void;
  onCancel?: () => void;
  /** Shown above the buttons (e.g. what saving does to a reviewed entry). */
  note?: ReactNode;
}) {
  const [f, setF] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof KbForm>(k: K, v: KbForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const submit = () => {
    const p = formError(f, todayIso());
    setProblem(p);
    if (!p) onSubmit(f);
  };

  return (
    <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} sx={{ display: "grid", gap: 2.5 }}>
      <Box sx={grid}>
        <GuideSelect id="kb-kind" label="Kind" value={f.kind} disabled={busy} onChange={(v) => set("kind", v as KbKind)}
          options={KB_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        <Field id="kb-review-due" label="Review date" type="date" required value={f.review_due} disabled={busy}
          onChange={(v) => set("review_due", v)} hint="After this date the AI stops reading it until it is reviewed again." />
        <Field id="kb-client" label="Client" value={f.client} maxLength={150} disabled={busy} onChange={(v) => set("client", v)}
          hint="Blank for every client. Otherwise the client name exactly as on its rounds." />
        <Field id="kb-region" label="Region" value={f.region} maxLength={150} disabled={busy} onChange={(v) => set("region", v)}
          hint="Blank for every region, for example VIC." />
      </Box>
      <Field id="kb-title" label="Title" required value={f.title} maxLength={200} disabled={busy} onChange={(v) => set("title", v)} />
      <Field id="kb-body" label="Text" required multiline minRows={5} value={f.body} maxLength={4000} disabled={busy}
        onChange={(v) => set("body", v)}
        hint="What the AI should know, as reference only. It reads the first 1000 characters. Never a person's name." />
      <Box sx={grid}>
        <Field id="kb-source" label="Source" required value={f.source} maxLength={500} disabled={busy} onChange={(v) => set("source", v)}
          hint="The document name or link it comes from." />
        <Field id="kb-owner" label="Owner" value={f.owner} maxLength={120} disabled={busy} onChange={(v) => set("owner", v)}
          hint="The team or role that keeps it up to date." />
      </Box>
      {(problem ?? error) && <Alert severity="error" role="alert">{problem ?? error}</Alert>}
      {note}
      <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        {onCancel && <AppButton onClick={onCancel} disabled={busy}>Cancel</AppButton>}
        <AppButton type="submit" variant="primary" loading={busy}>{submitLabel}</AppButton>
      </Box>
    </Box>
  );
}
