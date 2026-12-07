"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import { fieldSx } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { dgCall, keyLabel } from "@/lib/dgGuides";
import type { DgGuide, DgGuideRow } from "@/lib/dgTypes";
import { GuideSelect, useGuideAction } from "./shared";

const cellInput = { ...fieldSx, height: 36, fontSize: 14, minWidth: 84 } as const;

type Edit = Pick<DgGuideRow, "item" | "sub" | "reference"> & { key: string; values: Record<string, string> };

const toEdit = (r: DgGuideRow): Edit => ({
  item: r.item, sub: r.sub, reference: r.reference, key: r.key ?? "",
  values: Object.fromEntries(Object.entries(r.values).map(([c, v]) => [c, v ?? ""])),
});

export default function RowsTab({
  g, keys, canVerify, onConfirmed,
}: {
  g: DgGuide; keys: string[]; canVerify: boolean; onConfirmed: () => void;
}) {
  const [rows, setRows] = useState<Record<string, Edit>>(() => Object.fromEntries(g.rows.map((r) => [r.id, toEdit(r)])));
  const { run, busy, error } = useGuideAction();
  const patch = (id: string, p: Partial<Edit>) => setRows((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  const keyOptions = [{ value: "", label: "None" }, ...keys.map((k) => ({ value: k, label: keyLabel(k) }))];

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
  const text = (id: string, f: "item" | "sub" | "reference", label: string) =>
    edit ? (
      <OutlinedInput value={rows[id][f]} onChange={(e) => patch(id, { [f]: e.target.value })} sx={{ ...cellInput, minWidth: f === "item" ? 140 : 110 }} inputProps={{ "aria-label": label, maxLength: 300 }} />
    ) : (
      rows[id][f] || "—"
    );

  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 5fr) minmax(0, 7fr)" }, alignItems: "start" }}>
      <SectionCard title="Guide PDF" subtitle="Compare each row with the table in the guide." sx={{ position: { lg: "sticky" }, top: { lg: 88 } }}>
        <Box
          component="iframe"
          title="Guide PDF"
          src={`/api/designguard/guides/${encodeURIComponent(g.id)}/file#page=1&view=FitH`}
          sx={{ width: "100%", height: { xs: 420, lg: "70vh" }, minHeight: 360, border: "1px solid var(--border)", borderRadius: "10px", bgcolor: "var(--subtle)" }}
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
        <TableScroll minWidth={760} label="Guide rows">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr>
                <th>Item</th>
                <th>Sub-item</th>
                <th>R-Codes figure</th>
                {g.codes.map((c) => <th key={c}>{c}</th>)}
                <th>Reference</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.id}>
                  <td>{text(r.id, "item", "Item")}</td>
                  <td>{text(r.id, "sub", "Sub-item")}</td>
                  <td style={{ minWidth: 200 }}>
                    {edit ? (
                      <GuideSelect
                        compact id={`key-${r.id}`} label={`R-Codes figure for ${r.item} ${r.sub}`.trim()}
                        value={rows[r.id].key} options={keys.includes(rows[r.id].key) || !rows[r.id].key ? keyOptions : [...keyOptions, { value: rows[r.id].key, label: keyLabel(rows[r.id].key) }]}
                        onChange={(v) => patch(r.id, { key: v })}
                      />
                    ) : (
                      r.key ? keyLabel(r.key) : "—"
                    )}
                  </td>
                  {g.codes.map((c) =>
                    c in r.values ? (
                      <td key={c}>
                        {edit ? (
                          <OutlinedInput
                            value={rows[r.id].values[c] ?? ""} sx={cellInput}
                            onChange={(e) => patch(r.id, { values: { ...rows[r.id].values, [c]: e.target.value } })}
                            inputProps={{ "aria-label": `${r.item} ${r.sub} ${c}`.replace(/\s+/g, " ").trim(), maxLength: 40 }}
                          />
                        ) : (
                          r.values[c] || "—"
                        )}
                      </td>
                    ) : (
                      <td key={c}>—</td>
                    ),
                  )}
                  <td>{text(r.id, "reference", "Reference")}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      </SectionCard>
    </Box>
  );
}
