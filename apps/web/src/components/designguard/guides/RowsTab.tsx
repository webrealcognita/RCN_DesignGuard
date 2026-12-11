"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useState, type ReactNode } from "react";
import AppButton from "@/components/ui/AppButton";
import { fieldSx } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { codeLabel, dgCall, keyLabel } from "@/lib/dgGuides";
import type { DgGuide, DgGuideRow } from "@/lib/dgTypes";
import { GuideSelect, useGuideAction } from "./shared";

// Multi-line field: long guide text wraps instead of being cut off.
const areaSx = {
  ...fieldSx, height: "auto", minHeight: 40, fontSize: 14, py: 0.75, alignItems: "flex-start",
  "& textarea": { lineHeight: 1.45 },
} as const;

const labelSx = {
  display: "block", mb: 0.5, fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em",
  textTransform: "uppercase", color: "var(--muted)",
} as const;

// Fields wrap visually but hold one line: Enter must not put a line break into a guide value.
const oneLine = (v: string) => v.replace(/[\r\n]+/g, " ");

type Edit = Pick<DgGuideRow, "item" | "sub" | "reference"> & { key: string; values: Record<string, string> };

const toEdit = (r: DgGuideRow): Edit => ({
  item: r.item, sub: r.sub, reference: r.reference, key: r.key ?? "",
  values: Object.fromEntries(Object.entries(r.values).map(([c, v]) => [c, v ?? ""])),
});

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <Box sx={{ minWidth: 0, gridColumn: wide ? "1 / -1" : undefined }}>
      <Box component="span" sx={labelSx}>{label}</Box>
      {children}
    </Box>
  );
}

function ReadValue({ children }: { children: ReactNode }) {
  return <Box sx={{ fontSize: 14, color: "var(--text)", lineHeight: 1.5, overflowWrap: "anywhere" }}>{children || "—"}</Box>;
}

export default function RowsTab({
  g, keys, canVerify, onConfirmed,
}: {
  g: DgGuide; keys: string[]; canVerify: boolean; onConfirmed: () => void;
}) {
  const [rows, setRows] = useState<Record<string, Edit>>(() => Object.fromEntries(g.rows.map((r) => [r.id, toEdit(r)])));
  const { run, busy, error } = useGuideAction();
  const patch = (id: string, p: Partial<Edit>) => setRows((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  const keyOptions = [{ value: "", label: "None" }, ...keys.map((k) => ({ value: k, label: keyLabel(k) }))];
  const linked = g.rows.filter((r) => rows[r.id].key).length;

  const confirm = () =>
    run(async () => {
      const body = {
        by: "",
        rows: g.rows.map((r) => {
          const e = rows[r.id];
          return { ...r, item: e.item, sub: e.sub, reference: e.reference, key: e.key || null, values: Object.fromEntries(Object.entries(e.values).map(([c, v]) => [c, v.trim() || null])) };
        }),
      };
      const put = await dgCall(`guides/${encodeURIComponent(g.id)}/rows`, "PUT", body);
      if (put.error) return put.error;
      return (await dgCall(`guides/${encodeURIComponent(g.id)}/compare`, "POST")).error ?? null;
    }, onConfirmed);

  const edit = canVerify;
  const text = (id: string, f: "item" | "sub" | "reference", label: string, max = 300) =>
    edit ? (
      <OutlinedInput
        multiline minRows={1} value={rows[id][f]} onChange={(e) => patch(id, { [f]: oneLine(e.target.value) })}
        sx={areaSx} inputProps={{ "aria-label": label, maxLength: max }}
      />
    ) : (
      <ReadValue>{rows[id][f]}</ReadValue>
    );

  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 5fr) minmax(0, 6fr)" }, alignItems: "start" }}>
      <SectionCard title="Guide PDF" subtitle="Compare each row with the table in the guide." sx={{ position: { lg: "sticky" }, top: { lg: 88 } }}>
        <Box
          component="iframe"
          title="Guide PDF"
          src={`/api/designguard/guides/${encodeURIComponent(g.id)}/file#page=1&view=FitH`}
          sx={{ width: "100%", height: { xs: 480, lg: "calc(100vh - 230px)" }, minHeight: 420, border: "1px solid var(--border)", borderRadius: "12px", bgcolor: "var(--subtle)", display: "block" }}
        />
      </SectionCard>
      <SectionCard
        title="Rows read from the guide"
        subtitle={edit ? "Fix any value the reader got wrong, pick the R-Codes figure each row is checked against, then confirm." : "Read-only. A reviewer confirms these rows against the PDF."}
        actions={
          edit ? (
            <AppButton variant="primary" size="small" loading={busy} onClick={confirm} startIcon={<Icon name="check" size={16} />}>
              Confirm rows
            </AppButton>
          ) : undefined
        }
      >
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 2, fontSize: 13, color: "var(--muted)" }}>
          <Box component="span"><b style={{ color: "var(--text)" }}>{g.rows.length}</b> rows</Box>
          <Box component="span" aria-hidden>·</Box>
          <Box component="span"><b style={{ color: "var(--text)" }}>{linked}</b> linked to an R-Codes figure</Box>
          <Box component="span" aria-hidden>·</Box>
          <Box component="span">Columns: {g.codes.map((c) => codeLabel(g, c)).join(", ")}</Box>
        </Box>
        <Box component="ol" aria-label="Guide rows" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1.5 }}>
          {g.rows.map((r, i) => {
            const e = rows[r.id];
            const title = [e.item, e.sub].filter(Boolean).join(" · ") || `Row ${i + 1}`;
            return (
              <Box
                component="li" key={r.id}
                sx={{
                  border: "1px solid var(--border)", borderRadius: "14px", bgcolor: "var(--surface)", p: { xs: 1.75, sm: 2 },
                  transition: "border-color .2s var(--ease), box-shadow .2s var(--ease)",
                  "&:hover, &:focus-within": { borderColor: "var(--teal)", boxShadow: "0 6px 20px rgba(7, 23, 28, .06)" },
                }}
              >
                <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, mb: 1.5 }}>
                  <Box
                    aria-hidden
                    sx={{
                      flex: "0 0 auto", width: 28, height: 28, borderRadius: "8px", display: "grid", placeItems: "center",
                      fontSize: 12.5, fontWeight: 700, color: "var(--link)", bgcolor: "var(--teal-soft)",
                    }}
                  >
                    {i + 1}
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 0, fontWeight: 650, fontSize: 15, lineHeight: 1.4, pt: 0.25, overflowWrap: "anywhere" }}>{title}</Box>
                  <Box
                    component="span"
                    sx={{
                      flex: "0 0 auto", px: 1, py: 0.25, borderRadius: "999px", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap",
                      ...(e.key
                        ? { color: "var(--link)", bgcolor: "var(--teal-soft)" }
                        : { color: "var(--muted)", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }),
                    }}
                  >
                    {e.key ? "Linked" : "Not linked"}
                  </Box>
                </Box>

                <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" } }}>
                  {edit && <Field label="Item">{text(r.id, "item", "Item")}</Field>}
                  {edit && <Field label="Sub-item">{text(r.id, "sub", "Sub-item")}</Field>}
                  <Field label="R-Codes figure" wide>
                    {edit ? (
                      <GuideSelect
                        compact id={`key-${r.id}`} label={`R-Codes figure for ${r.item} ${r.sub}`.trim()}
                        value={e.key} options={keys.includes(e.key) || !e.key ? keyOptions : [...keyOptions, { value: e.key, label: keyLabel(e.key) }]}
                        onChange={(v) => patch(r.id, { key: v })}
                      />
                    ) : (
                      <ReadValue>{r.key ? keyLabel(r.key) : ""}</ReadValue>
                    )}
                  </Field>
                  <Box sx={{ gridColumn: "1 / -1", display: "grid", gap: 1.25, gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))" }}>
                    {g.codes.filter((c) => c in r.values).map((c) => (
                      <Field key={c} label={codeLabel(g, c)}>
                        {!(c in r.values) ? (
                          <ReadValue>{""}</ReadValue>
                        ) : edit ? (
                          <OutlinedInput
                            multiline minRows={1} value={e.values[c] ?? ""} sx={areaSx}
                            onChange={(ev) => patch(r.id, { values: { ...e.values, [c]: oneLine(ev.target.value) } })}
                            inputProps={{ "aria-label": `${r.item} ${r.sub} ${c}`.replace(/\s+/g, " ").trim(), maxLength: 300 }}
                          />
                        ) : (
                          <ReadValue>{r.values[c]}</ReadValue>
                        )}
                      </Field>
                    ))}
                  </Box>
                  <Field label="Reference" wide>{text(r.id, "reference", "Reference")}</Field>
                </Box>
              </Box>
            );
          })}
        </Box>
      </SectionCard>
    </Box>
  );
}
