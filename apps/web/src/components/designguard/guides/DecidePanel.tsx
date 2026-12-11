"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import { fieldSx, FormField } from "@/components/ui/fields";
import SectionCard from "@/components/ui/SectionCard";
import { dgCall, RESULT_LABEL, RESULT_TONE, type GuideCell } from "@/lib/dgGuides";
import { Tag } from "../StatusTag";
import { useGuideAction } from "./shared";

const OPTIONS = [
  ["accept", "Accept guide value"],
  ["correct", "Correct to value"],
  ["not_applicable", "Not applicable"],
] as const;

const unitText = (u: string) => (u === "m2" ? "m²" : u);

/** Decide one cell: accept, correct or mark not applicable. The engine's 422 messages show inline. */
export default function DecidePanel({
  guideId, cell, onClose, onSaved,
}: {
  guideId: string; cell: GuideCell; onClose: () => void; onSaved: () => void;
}) {
  const { r, code, res, dec } = cell;
  const differs = res?.status === "mismatch" || res?.status === "source_needed";
  const suggested = differs && res?.rcodes != null ? `${res.rcodes}${unitText(res.unit)}` : "";
  const [decision, setDecision] = useState<string>(dec?.decision ?? (differs ? "correct" : "accept"));
  const [value, setValue] = useState(dec?.value ?? suggested);
  const [citation, setCitation] = useState(dec?.citation ?? "");
  const [note, setNote] = useState(dec?.note ?? "");
  const { run, busy, error } = useGuideAction();

  const save = () =>
    void run(
      async () =>
        (await dgCall(`guides/${encodeURIComponent(guideId)}/review`, "PUT", {
          row_id: r.id, code, decision, by: "",
          value: decision === "correct" ? value.trim() || null : null,
          citation: citation.trim() || null, note: note.trim() || null,
        })).error ?? null,
      onSaved,
    );

  return (
    <SectionCard title={`Decide: ${[r.item, r.sub, code === "ALL" ? "" : code.replace("-R", "–R")].filter(Boolean).join(" · ")}`} sx={{ borderColor: "var(--teal)" }}>
      <Box sx={{ display: "grid", gap: 2.5 }}>
        <Box sx={{ fontSize: 14, lineHeight: 1.6, color: "var(--muted)" }}>
          Guide says <b style={{ color: "var(--text)" }}>{r.values[code] || "—"}</b>;{" "}
          {res?.rcodes == null ? "R-Codes has no figure" : <>R-Codes say <b style={{ color: "var(--text)" }}>{res.rcodes}{res.unit ? ` ${unitText(res.unit)}` : ""}</b> ({res.table}, p.{res.page})</>}.{" "}
          {res && <Tag tone={RESULT_TONE[res.status]}>{RESULT_LABEL[res.status]}</Tag>}
          {differs && <Box sx={{ mt: 1 }}>Accepting the guide&apos;s figure needs a citation of the policy that varies the R-Codes (for example a council LPP clause).</Box>}
        </Box>
        <Box role="radiogroup" aria-label="Decision" sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {OPTIONS.map(([k, l]) => (
            <Box
              key={k} component="label"
              sx={{
                display: "inline-flex", alignItems: "center", gap: 1, px: 1.75, minHeight: 40, borderRadius: "10px", cursor: "pointer", fontSize: 14, fontWeight: 600,
                border: "1px solid", borderColor: decision === k ? "var(--teal)" : "var(--border-strong)", color: "var(--heading)",
                bgcolor: decision === k ? "color-mix(in srgb, var(--teal) 10%, transparent)" : "var(--surface)",
                "&:focus-within": { outline: "2px solid var(--teal)", outlineOffset: 2 },
              }}
            >
              <input type="radio" name="decision" value={k} checked={decision === k} onChange={() => setDecision(k)} style={{ accentColor: "var(--teal)" }} />
              {l}
            </Box>
          ))}
        </Box>
        <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" } }}>
          {decision === "correct" && (
            <FormField id="decide-value" label="Corrected value" hint="A single figure with its unit, e.g. 3m.">
              <OutlinedInput id="decide-value" value={value} onChange={(e) => setValue(e.target.value)} sx={fieldSx} inputProps={{ maxLength: 40 }} />
            </FormField>
          )}
          <FormField id="decide-citation" label={differs && decision === "accept" ? "Citation (policy and clause), required" : "Citation (policy and clause)"}>
            <OutlinedInput id="decide-citation" value={citation} onChange={(e) => setCitation(e.target.value)} sx={fieldSx} inputProps={{ maxLength: 300 }} />
          </FormField>
          <FormField id="decide-note" label="Note">
            <OutlinedInput id="decide-note" value={note} onChange={(e) => setNote(e.target.value)} sx={fieldSx} inputProps={{ maxLength: 1000 }} />
          </FormField>
        </Box>
        {error && <Alert severity="error">{error}</Alert>}
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
          <AppButton variant="primary" loading={busy} onClick={save}>Save decision</AppButton>
          <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        </Box>
      </Box>
    </SectionCard>
  );
}
