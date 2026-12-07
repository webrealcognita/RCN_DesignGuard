"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useEffect, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { fmtValue, plural } from "@/lib/dgFormat";
import type { DgCompare, DgCompareRow } from "@/lib/dgTypes";
import Segments from "./Segments";
import StatusTag, { Tag } from "./StatusTag";

const none = <Tag tone="neutral">None</Tag>;
const tag = (s: DgCompareRow["from_status"]) => (s ? <StatusTag status={s} /> : none);

function Rows({ title, rows, empty }: { title: string; rows: DgCompareRow[]; empty: string }) {
  return (
    <Box sx={{ minWidth: 0, display: "grid", gap: 1, alignContent: "start" }}>
      <Box component="h3" sx={{ m: 0, fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>
        {title} <Box component="span" sx={{ color: "var(--muted)", fontWeight: 650 }}>{rows.length}</Box>
      </Box>
      {rows.length === 0 ? (
        <Box sx={{ fontSize: 13, color: "var(--muted)" }}>{empty}</Box>
      ) : (
        <Box component="ul" aria-label={title} sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
          {rows.map((r) => (
            <Box
              component="li" key={`${r.rule_id}-${r.measure ?? ""}`}
              sx={{ minWidth: 0, p: 1.5, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)", display: "grid", gap: 0.75 }}
            >
              <Box sx={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" }}>{r.rule_id}</Box>
              <Box sx={{ fontSize: 14, fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{r.title}</Box>
              <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
                {tag(r.from_status)}
                <Box component="span" aria-label="to" sx={{ display: "grid", color: "var(--muted)" }}><Icon name="arrow" size={14} /></Box>
                {tag(r.to_status)}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

/** "Changes since Rev X": what the new drawing set resolved, introduced or moved, from the engine's comparison. */
export default function RevisionCompare({
  jobRef, current, earlier, refreshKey,
}: {
  jobRef: string;
  /** Label of the current revision. */
  current: string;
  /** Labels of earlier revisions, oldest first. */
  earlier: string[];
  /** Changes when the project reloads (new results or files), so the comparison is fetched again. */
  refreshKey: string;
}) {
  const [from, setFrom] = useState(earlier[earlier.length - 1]);
  const [data, setData] = useState<DgCompare | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState<"changed" | "all">("changed");
  const base = `/api/jobs/${encodeURIComponent(jobRef)}/designguard`;

  // Another revision's comparison never shows under this title.
  useEffect(() => setData(null), [from]);

  useEffect(() => {
    let live = true;
    setError(null);
    const fail = (message: string) => { setData(null); setError(message); };
    fetch(`${base}/compare/${from}/current`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (res.ok) setData(body as DgCompare);
        else fail(typeof body?.error === "string" ? body.error : `Could not compare revisions (${res.status}).`);
      })
      .catch(() => live && fail("Could not reach the platform. Check your connection and try again."));
    return () => { live = false; };
  }, [base, from, refreshKey]);

  const f = data?.findings;
  const measures = data ? (showAll === "all" ? data.measures : data.measures.filter((m) => m.changed)) : [];
  return (
    <SectionCard
      title={`Changes since Rev ${from}`}
      subtitle={`Rev ${from} against Rev ${current}, the current drawings.`}
      actions={
        earlier.length > 1 && (
          <Segments label="Compare with revision" value={from} onChange={setFrom} segments={earlier.map((l) => ({ key: l, label: `Rev ${l}` }))} />
        )
      }
    >
      {error && <Alert severity="error">{error}</Alert>}
      {!data && !error && <Box sx={{ fontSize: 14, color: "var(--muted)" }}>Comparing…</Box>}
      {data && f && (
        <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
          {data.missing_results.length > 0 && (
            <Alert severity="info">
              {data.missing_results.map((l) => (l === current ? `Run the assessment on Rev ${current} to compare findings.` : `Rev ${l} was never assessed, so its findings cannot be compared.`)).join(" ")}
            </Alert>
          )}
          {data.missing_results.length === 0 && (
            <>
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))" }}>
                <KpiTile label="New issues" value={f.new.length} tone={f.new.length > 0 ? "FAIL" : "neutral"} />
                <KpiTile label="Resolved" value={f.resolved.length} tone={f.resolved.length > 0 ? "PASS" : "neutral"} />
                <KpiTile label="Status changed" value={f.changed.length} />
              </Box>
              <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" }}>
                <Rows title="New issues" rows={f.new} empty="Nothing new is flagged." />
                <Rows title="Resolved" rows={f.resolved} empty="Nothing was resolved." />
                <Rows title="Status changed" rows={f.changed} empty="No finding changed status." />
              </Box>
            </>
          )}
          <Box>
            <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5, mb: 1.5 }}>
              <Box component="h3" sx={{ m: 0, fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>Measurements</Box>
              <Segments
                label="Measurements shown" value={showAll} onChange={setShowAll}
                segments={[{ key: "changed", label: "Changed" }, { key: "all", label: "Show all" }]}
              />
            </Box>
            {measures.length === 0 ? (
              <EmptyState icon="ruler" title="No measurement changed" body={data.measures.length ? `${plural(data.measures.length, "measurement")} read, none different.` : "No measurements to compare yet."} />
            ) : (
              <TableScroll minWidth={{ xs: 0, sm: 560 }} label="Measurement changes">
                <Box component="table" sx={tableSx}>
                  <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
                    <tr>
                      <th>Measurement</th>
                      <th>Rev {from}</th>
                      <th>Rev {current}</th>
                    </tr>
                  </Box>
                  <tbody>
                    {measures.map((m) => (
                      <tr key={m.key}>
                        <td>
                          <Box sx={{ fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{m.label}</Box>
                          <Box sx={{ ...phoneOnly, mt: 0.25, fontSize: 13, color: "var(--muted)" }}>
                            {fmtValue(m.from, m.unit)} → {fmtValue(m.to, m.unit)}
                          </Box>
                        </td>
                        <Box component="td" sx={smUpCell}>{fmtValue(m.from, m.unit)}</Box>
                        <Box component="td" sx={{ ...smUpCell, fontWeight: m.changed ? 700 : 400 }}>{fmtValue(m.to, m.unit)}</Box>
                      </tr>
                    ))}
                  </tbody>
                </Box>
              </TableScroll>
            )}
          </Box>
        </Box>
      )}
    </SectionCard>
  );
}
