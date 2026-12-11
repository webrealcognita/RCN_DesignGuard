"use client";

import Box from "@mui/material/Box";
import NextLink from "next/link";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { codeLabel, RESULT_LABEL } from "@/lib/dgGuides";
import type { DgGuide, DgLocalCell, DgLocalDocuments } from "@/lib/dgTypes";
import { Tag } from "../StatusTag";

type Doc = DgLocalDocuments["documents"][number];

/** How the source register holds a cited document. */
export function registerState(d: Doc): { tone: "pass" | "verify" | "review" | "neutral"; text: string } {
  if (d.lot_specific) return { tone: "neutral", text: "Lot-specific: check the plan for the lot" };
  if (!d.source_id) return { tone: "review", text: "Not in the source register" };
  if (!d.source) return { tone: "verify", text: "In the register" };
  if (d.source.status === "superseded") return { tone: "review", text: "Superseded in the register" };
  return d.source.checked_on
    ? { tone: "pass", text: `Checked ${d.source.checked_on} by ${d.source.checked_by ?? "—"}` }
    : { tone: "verify", text: "In the register, not checked yet" };
}

function Cells({ g, cells }: { g: Pick<DgGuide, "column_labels">; cells: DgLocalCell[] }) {
  const rows = new Map<string, DgLocalCell[]>();
  for (const c of cells) rows.set(c.row_id, [...(rows.get(c.row_id) ?? []), c]);
  return (
    <Box component="ul" sx={{ m: 0, pl: 2.25, display: "grid", gap: 0.5 }}>
      {[...rows.values()].map((rc) => (
        <li key={rc[0].row_id}>
          <b>{[rc[0].item, rc[0].sub].filter(Boolean).join(" · ")}</b>
          <Box component="span" sx={{ color: "var(--muted)" }}>
            {" "}— {rc.map((c) => `${codeLabel(g, c.code).split(" · ")[0]}: ${RESULT_LABEL[c.status]}`).join(", ")}
          </Box>
        </li>
      ))}
    </Box>
  );
}

/** Cells the R-Codes reference can't settle, grouped by the council or estate document each row cites. */
export default function LocalDocuments({ g, canViewLibrary }: { g: DgGuide; canViewLibrary: boolean }) {
  const ld = g.local_documents;
  if (!ld) return null;
  const empty = ld.documents.length === 0 && ld.uncited.length === 0;
  return (
    <SectionCard
      title="Beyond the R-Codes"
      subtitle="Figures and rules the R-Codes reference can't settle, grouped by the local document each row cites. Check each against that document before deciding."
      actions={canViewLibrary ? <NextLink href="/designguard/sources">Open the source register</NextLink> : undefined}
    >
      {empty ? (
        <Box sx={{ color: "var(--muted)" }}>Every checked figure matches the R-Codes reference.</Box>
      ) : (
        <TableScroll minWidth={820} label="Local documents">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr><th>Document cited</th><th>Source register</th><th>Cells</th><th>Rows</th></tr>
            </thead>
            <tbody>
              {ld.documents.map((d) => {
                const st = registerState(d);
                return (
                  <tr key={d.source_id ?? d.cited_as[0]} data-doc={d.source_id ?? d.cited_as[0]}>
                    <td>
                      <Box sx={{ fontWeight: 700, color: "var(--heading)" }}>{d.source?.title ?? d.cited_as[0]}</Box>
                      <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>Cited as: {d.cited_as.join("; ")}</Box>
                      {d.source && <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{d.source.issuer} · edition: {d.source.edition}</Box>}
                    </td>
                    <td><Tag tone={st.tone}>{st.text}</Tag></td>
                    <td>{d.cells.length}</td>
                    <td><Cells g={g} cells={d.cells} /></td>
                  </tr>
                );
              })}
              {ld.uncited.length > 0 && (
                <tr data-doc="uncited">
                  <td><Box sx={{ fontWeight: 700, color: "var(--heading)" }}>No local document cited</Box></td>
                  <td><Tag tone="review">The row cites only the R-Codes, or nothing</Tag></td>
                  <td>{ld.uncited.length}</td>
                  <td><Cells g={g} cells={ld.uncited} /></td>
                </tr>
              )}
            </tbody>
          </Box>
        </TableScroll>
      )}
      {ld.tables_not_read.map((t) => (
        <Box key={t} role="note" sx={{ mt: 1.5, fontSize: 13, color: "var(--muted)" }}>
          Not read from the PDF: <b>{t}</b>. Check it against the PDF directly.
        </Box>
      ))}
    </SectionCard>
  );
}
