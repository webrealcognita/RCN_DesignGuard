"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CellInput, denseTableSx, Muted, numText, Row, Tick } from "@/components/estimating/shared";
import { grid, useL2hCall } from "@/components/landtohome/shared";
import Chip from "@/components/qualitygate/Chip";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll from "@/components/ui/TableScroll";
import { parseNum } from "@/lib/estFormat";
import type { Product, RangeDetail } from "@/lib/l2hTypes";

const TEXT: [keyof Product, string, number][] = [["name", "Design", 180], ["type", "Type", 130], ["living", "Living faces", 90]];
const NUMS: [keyof Product, string][] = [
  ["width", "Width (m)"], ["depth", "Depth (m)"], ["area", "Area (m²)"], ["beds", "Beds"], ["storeys", "Storeys"],
  ["height", "Height (m)"], ["base", "Base price ($)"], ["mirrorCost", "Mirror cost ($)"],
];
type Draft = Record<string, string | boolean>;
const toDraft = (p: Product): Draft => ({
  ...Object.fromEntries(TEXT.map(([k]) => [k, String(p[k] ?? "")])), ...Object.fromEntries(NUMS.map(([k]) => [k, numText(p[k] as number)])),
  mirror: p.mirror,
});
const BLANK: Product = { name: "", type: "Single family", width: 0, depth: 0, area: 0, beds: 3, storeys: 1, height: 4.5, base: 0, living: "rear", mirror: true, mirrorCost: 0 };

export default function RangeEditor({ initial, canEdit, canReview, meId }: { initial: RangeDetail; canEdit: boolean; canReview: boolean; meId: string }) {
  const router = useRouter();
  const { call, busy, error } = useL2hCall();
  const [r, setR] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [client, setClient] = useState(initial.client);
  const [rows, setRows] = useState(() => initial.products.map(toDraft));
  const [bad, setBad] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const off = !canEdit || r.training;

  const setCell = (i: number, k: string, v: string | boolean) => setRows((x) => x.map((row, j) => (j === i ? { ...row, [k]: v } : row)));
  const load = (x: RangeDetail) => {
    setR(x);
    setName(x.name);
    setClient(x.client);
    setRows(x.products.map(toDraft));
  };

  async function save() {
    let products: Product[];
    try {
      products = rows.map((row, i) => {
        const out: Record<string, unknown> = { mirror: row.mirror };
        for (const [k] of TEXT) out[k] = String(row[k]).trim();
        for (const [k, label] of NUMS) {
          const n = parseNum(String(row[k]));
          if (n === undefined || n === null) throw new Error(`Design ${i + 1}: ${label} needs a number.`);
          out[k] = n;
        }
        return out as Product;
      });
    } catch (e) {
      return setBad((e as Error).message);
    }
    setBad(null);
    const out = await call<RangeDetail>(`catalogues/${r.id}`, { expected_version: r.version, name: name.trim(), client: client.trim(), products }, "PUT", "save");
    if (out) load(out);
  }

  async function review() {
    const out = await call<RangeDetail>(`catalogues/${r.id}/review`, { expected_version: r.version }, "POST", "review");
    if (out) load(out);
  }

  async function remove() {
    const out = await call<{ deleted: string }>(`catalogues/${r.id}`, undefined, "DELETE", "delete");
    if (out) router.push("/land-to-home/ranges");
  }

  const reviewed = r.status === "REVIEWED";
  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {r.training && <Alert severity="info">The training range is fictional and fixed. It is only ever used for training examples.</Alert>}
      {(bad || error) && <Alert severity="error">{bad ?? error}</Alert>}
      <SectionCard
        title="Range" subtitle={reviewed ? `Reviewed by ${r.reviewed_by}. Any change makes it a draft again.` : "Draft: real lots use it only after someone other than the last editor reviews it."}
        actions={<Chip color={reviewed ? "var(--pass)" : "var(--review)"}>{reviewed ? `Reviewed · v${r.version}` : `Draft · v${r.version}`}</Chip>}
      >
        <Box sx={grid(260)}>
          <Field id="r-name" label="Name" value={name} onChange={setName} maxLength={120} disabled={off} />
          <Field id="r-client" label="Builder or client" value={client} onChange={setClient} maxLength={150} disabled={off} />
        </Box>
        <Muted>Last changed by {r.last_editor ?? "—"}.</Muted>
      </SectionCard>

      <SectionCard title="Designs" subtitle="Each design's footprint, size and base price. Living faces: rear, front, left or right (for solar scoring).">
        <TableScroll minWidth={1100} label="Designs">
          <Box component="table" sx={denseTableSx}>
            <thead><tr>{TEXT.map(([, l]) => <th key={l}>{l}</th>)}{NUMS.map(([, l]) => <th key={l}>{l}</th>)}<th>Mirror</th><th /></tr></thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {TEXT.map(([k, l, w]) => (
                    <td key={k}><CellInput label={`Design ${i + 1} ${l}`} value={String(row[k])} width={w} align="left" disabled={off} onChange={(v) => setCell(i, k, v)} /></td>
                  ))}
                  {NUMS.map(([k, l]) => (
                    <td key={k}><CellInput label={`Design ${i + 1} ${l}`} value={String(row[k])} width={k === "base" ? 110 : 80} disabled={off} onChange={(v) => setCell(i, k, v)} /></td>
                  ))}
                  <td><Tick label={`Design ${i + 1} can be mirrored`} checked={!!row.mirror} disabled={off} onChange={(v) => setCell(i, "mirror", v)} /></td>
                  <td>{!off && <AppButton onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Remove</AppButton>}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
        {!off && <Row><AppButton onClick={() => setRows((x) => [...x, toDraft(BLANK)])}>Add a design</AppButton></Row>}
      </SectionCard>

      <Row>
        {!off && <AppButton variant="primary" onClick={save} disabled={!!busy || name.trim().length < 3}>{busy === "save" ? "Saving…" : "Save range"}</AppButton>}
        {canReview && !r.training && !reviewed && (
          <AppButton onClick={review} disabled={!!busy || r.last_editor_id === meId}>{busy === "review" ? "Reviewing…" : "Mark reviewed"}</AppButton>
        )}
        {canReview && !r.training && !reviewed && r.last_editor_id === meId && <Muted>You changed it last, so another person reviews it.</Muted>}
        <Box sx={{ flex: 1 }} />
        {canEdit && !r.training && (confirmDelete ? (
          <>
            <Muted>Delete this range? Assessments that use it keep their results.</Muted>
            <AppButton variant="danger" onClick={remove} disabled={!!busy}>Yes, delete</AppButton>
            <AppButton onClick={() => setConfirmDelete(false)}>Keep it</AppButton>
          </>
        ) : <AppButton variant="dangerSoft" onClick={() => setConfirmDelete(true)}>Delete range</AppButton>)}
      </Row>
    </Box>
  );
}
