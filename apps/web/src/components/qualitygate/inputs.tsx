"use client";

import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import IconButton from "@mui/material/IconButton";
import type { ReactNode } from "react";
import Icon from "@/components/ui/Icon";
import { fieldSx, FormField } from "@/components/ui/fields";
import { formatBytes } from "@/lib/qgFiles";

export const multiSx = { ...fieldSx, height: "auto", py: 1.25, "& textarea": { lineHeight: 1.5 } };

/** Labelled input in the platform field style; `type` covers email and date. */
export function Field({
  id, label, value, onChange, type = "text", disabled, hint, placeholder, maxLength, multiline, minRows = 3, required,
}: {
  id: string; label: string; value: string; onChange: (v: string) => void; type?: "text" | "email" | "date";
  disabled?: boolean; hint?: ReactNode; placeholder?: string; maxLength?: number; multiline?: boolean; minRows?: number;
  required?: boolean;
}) {
  return (
    <FormField id={id} label={required ? `${label} *` : label} hint={hint}>
      <OutlinedInput
        id={id} type={type} value={value} disabled={disabled} placeholder={placeholder} multiline={multiline}
        minRows={multiline ? minRows : undefined} inputProps={{ maxLength, "aria-required": required || undefined }}
        onChange={(e) => onChange(e.target.value)} sx={multiline ? multiSx : fieldSx}
      />
    </FormField>
  );
}

/** Chosen files with size and a remove button. */
export function FileList({ files, onRemove, disabled }: { files: File[]; onRemove: (i: number) => void; disabled?: boolean }) {
  if (files.length === 0) return null;
  return (
    <Box component="ul" aria-label="Chosen files" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
      {files.map((f, i) => (
        <Box
          component="li"
          key={`${f.name}-${i}`}
          sx={{
            display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", alignItems: "center", gap: 1.25, pl: 1.5, pr: 0.5,
            py: 0.75, borderRadius: "10px", bgcolor: "var(--subtle)", border: "1px solid var(--border)",
          }}
        >
          <Box sx={{ color: "var(--link)" }}><Icon name="file" size={18} /></Box>
          <Box sx={{ minWidth: 0 }}>
            <Box sx={{ fontSize: 13.5, fontWeight: 650, color: "var(--heading)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</Box>
            <Box sx={{ fontSize: 12, color: "var(--muted)" }}>{formatBytes(f.size)}</Box>
          </Box>
          <IconButton aria-label={`Remove ${f.name}`} size="small" disabled={disabled} onClick={() => onRemove(i)} sx={{ color: "var(--muted)" }}>
            <Icon name="x" size={16} />
          </IconButton>
        </Box>
      ))}
    </Box>
  );
}
