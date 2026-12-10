"use client";

import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import AppButton from "@/components/ui/AppButton";
import { FormField, fieldSx } from "@/components/ui/fields";
import type { KeyRow, PairRow } from "@/lib/dgRules";
import type { DgSource } from "@/lib/dgTypes";
import { GuideSelect, type Opt } from "./guides/shared";

/** Form pieces shared by the rule page's edit form and the New rule form. */

const multiSx = { ...fieldSx, height: "auto", py: 1 };

export function TextInput({
  id, label, value, onChange, disabled, multiline, minRows = 1, hint, placeholder, maxLength, inputMode,
}: {
  id: string; label: string; value: string; onChange: (v: string) => void; disabled?: boolean; multiline?: boolean;
  minRows?: number; hint?: string; placeholder?: string; maxLength?: number; inputMode?: "decimal" | "text";
}) {
  return (
    <FormField id={id} label={label} hint={hint}>
      <OutlinedInput
        id={id} value={value} disabled={disabled} multiline={multiline} minRows={minRows} placeholder={placeholder}
        inputProps={{ maxLength, inputMode }} onChange={(e) => onChange(e.target.value)} sx={multiline ? multiSx : fieldSx}
      />
    </FormField>
  );
}

/** Register entries for a select; a superseded one is marked so nobody picks it by accident. */
export function sourceOptions(sources: DgSource[], current?: string | null): Opt[] {
  const opts = sources.map((s) => ({
    value: s.id,
    label: `${s.title}${s.edition ? ` (${s.edition})` : ""}${s.status === "superseded" ? " [superseded]" : ""}`,
  }));
  if (current && !sources.some((s) => s.id === current)) opts.unshift({ value: current, label: current });
  return [{ value: "", label: "Choose a source" }, ...opts];
}

const toOpts = (xs: string[]): Opt[] => xs.map((v) => ({ value: v, label: v }));

/** Limits by project field: one pattern per row ("GRZ*" matches GRZ1, GRZ2 ...). */
export function ValueByEditor({
  idp, keys, vbKey, rows, onKey, onRows, disabled,
}: {
  idp: string; keys: string[]; vbKey: string; rows: PairRow[]; disabled?: boolean;
  onKey: (k: string) => void; onRows: (r: PairRow[]) => void;
}) {
  const set = (i: number, patch: Partial<PairRow>) => onRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Box sx={{ display: "grid", gap: 1.5 }}>
      <Box sx={{ maxWidth: 320 }}>
        <GuideSelect id={`${idp}-vb-key`} label="Limit depends on" value={vbKey} options={toOpts(keys)} onChange={onKey} disabled={disabled} />
      </Box>
      {rows.map((r, i) => (
        <Box key={i} sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) auto", alignItems: "end" }}>
          <TextInput id={`${idp}-vb-pattern-${i}`} label={`${vbKey || "Value"} pattern ${i + 1}`} value={r.pattern} disabled={disabled} placeholder="e.g. GRZ*" onChange={(v) => set(i, { pattern: v })} />
          <TextInput id={`${idp}-vb-value-${i}`} label={`Limit ${i + 1}`} value={r.value} disabled={disabled} inputMode="decimal" placeholder="e.g. 65" onChange={(v) => set(i, { value: v })} />
          <AppButton size="small" disabled={disabled} aria-label={`Remove limit ${i + 1}`} onClick={() => onRows(rows.filter((_, j) => j !== i))} sx={{ height: 44 }}>Remove</AppButton>
        </Box>
      ))}
      <Box><AppButton size="small" disabled={disabled} onClick={() => onRows([...rows, { pattern: "", value: "" }])}>Add limit</AppButton></Box>
    </Box>
  );
}

/** Conditions that decide whether the rule applies: a project field and the values it must have. */
export function AppliesEditor({
  idp, keys, rows, onChange, disabled,
}: { idp: string; keys: string[]; rows: KeyRow[]; onChange: (r: KeyRow[]) => void; disabled?: boolean }) {
  const set = (i: number, patch: Partial<KeyRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Box sx={{ display: "grid", gap: 1.5 }}>
      {rows.length === 0 && <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No conditions: the rule applies to every job in its library.</Box>}
      {rows.map((r, i) => (
        <Box key={i} sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "minmax(0, 220px) minmax(0, 1fr) auto" }, alignItems: "end" }}>
          <GuideSelect id={`${idp}-aw-key-${i}`} label={`Field ${i + 1}`} value={r.key} options={[{ value: "", label: "Choose a field" }, ...toOpts(keys)]} onChange={(v) => set(i, { key: v })} disabled={disabled} />
          <TextInput id={`${idp}-aw-values-${i}`} label={`Values ${i + 1} (comma separated)`} value={r.values} disabled={disabled} placeholder="e.g. GRZ*, NRZ*" onChange={(v) => set(i, { values: v })} />
          <AppButton size="small" disabled={disabled} aria-label={`Remove condition ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))} sx={{ height: 44 }}>Remove</AppButton>
        </Box>
      ))}
      <Box><AppButton size="small" disabled={disabled} onClick={() => onChange([...rows, { key: "", values: "" }])}>Add condition</AppButton></Box>
    </Box>
  );
}
