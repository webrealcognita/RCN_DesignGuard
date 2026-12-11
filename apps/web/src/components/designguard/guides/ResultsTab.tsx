"use client";

import Box from "@mui/material/Box";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import EmptyState from "@/components/ui/EmptyState";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import {
  cellFilter, codeLabel, dgCall, DECISION_LABEL, isReportCode, FILTERS, guideCells, isDecided, isPlainMatch, reportUrl, RESULT_LABEL, RESULT_TONE, unitSuffix, type ResultFilter,
} from "@/lib/dgGuides";
import type { DgGuide } from "@/lib/dgTypes";
import { Tag } from "../StatusTag";
import DecidePanel from "./DecidePanel";
import LocalDocuments from "./LocalDocuments";
import { ConfirmDialog, GuideSelect, useGuideAction } from "./shared";

export default function ResultsTab({
  g, canDecide, userName, canViewLibrary = false,
}: {
  g: DgGuide; canDecide: boolean; userName: string; canViewLibrary?: boolean;
}) {
  const [filter, setFilter] = useState<ResultFilter>("attention");
  const [open, setOpen] = useState<{ id: string; code: string } | null>(null);
  const [bulk, setBulk] = useState(false);
  const [reportCode, setReportCode] = useState("");
  const accept = useGuideAction();
  const all = guideCells(g);
  const checked = all.some((c) => c.res);
  const list = all.filter(cellFilter(filter));
  const current = open ? all.find((c) => c.r.id === open.id && c.code === open.code) : undefined;
  const plain = all.filter(isPlainMatch).length;
  const doAccept = () =>
    void accept.run(
      async () => (await dgCall(`guides/${encodeURIComponent(g.id)}/accept-matches`, "POST", { by: "" })).error ?? null,
      () => setBulk(false),
    );

  if (!checked) {
    return (
      <SectionCard title="Check results">
        <EmptyState icon="rules" title="Not checked yet" body={canDecide ? "Confirm the rows, or use Check against R-Codes, to compare every figure with the R-Codes." : "A reviewer has not checked this guide against the R-Codes yet."} />
      </SectionCard>
    );
  }

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      {current && canDecide && (
        <DecidePanel
          key={`${current.r.id}-${current.code}`} guideId={g.id} cell={current}
          onClose={() => setOpen(null)} onSaved={() => setOpen(null)}
        />
      )}
      <SectionCard
        title="Check results"
        actions={
          <Box role="group" aria-label="Filter results" sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, alignItems: "center" }}>
            {g.codes.length > 1 && (
              <GuideSelect
                compact id="report-code" label="Report density code" value={reportCode} onChange={setReportCode}
                options={[{ value: "", label: "All codes" }, ...g.codes.filter(isReportCode).map((c) => ({ value: c, label: `${codeLabel(g, c)} only` }))]}
              />
            )}
            <AppButton size="small" component="a" href={reportUrl(g.id, reportCode || undefined)} startIcon={<Icon name="download" size={14} />}>
              Download report (PDF)
            </AppButton>
            <AppButton size="small" component="a" href={reportUrl(g.id, reportCode || undefined, true)} startIcon={<Icon name="report" size={14} />}>
              Detailed check (PDF)
            </AppButton>
            {canDecide && plain > 0 && (
              <AppButton size="small" variant="primary" onClick={() => { accept.setError(null); setBulk(true); }} startIcon={<Icon name="checkCircle" size={14} />}>
                Accept all matches ({plain})
              </AppButton>
            )}
            {FILTERS.map(([k, l]) => (
              <AppButton key={k} size="small" aria-pressed={filter === k} variant={filter === k ? "primary" : "secondary"} onClick={() => setFilter(k)}>{l}</AppButton>
            ))}
          </Box>
        }
      >
        {list.length === 0 ? (
          <EmptyState icon="checkCircle" title="Nothing in this view" body="Try another filter." />
        ) : (
          <TableScroll minWidth={980} label="Check results">
            <Box component="table" sx={tableSx}>
              <thead>
                <tr>
                  <th>Item</th><th>Code</th><th>Guide</th><th>R-Codes</th><th>Source</th><th>Result</th><th>Guide&apos;s own status</th><th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={`${c.r.id}-${c.code}`} data-cell={`${c.r.id}|${c.code}`}>
                    <td>
                      <Box sx={{ fontWeight: 700, color: "var(--heading)" }}>{c.r.item}</Box>
                      <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{c.r.sub}</Box>
                    </td>
                    <td>{codeLabel(g, c.code)}</td>
                    <td>{c.r.values[c.code] || "—"}</td>
                    <td>{c.res!.rcodes == null ? "—" : `${c.res!.rcodes}${unitSuffix(c.res!.unit)}`}</td>
                    <td>
                      {c.res!.table ? `${c.res!.table} · p.${c.res!.page}` : "—"}
                      {c.res!.note && <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{c.res!.note}</Box>}
                    </td>
                    <td><Tag tone={RESULT_TONE[c.res!.status]}>{RESULT_LABEL[c.res!.status]}</Tag></td>
                    <td style={{ color: "var(--muted)", fontSize: 13 }}>{c.r.guide_status || "—"}</td>
                    <td>
                      <Box sx={{ display: "grid", gap: 0.75, justifyItems: "start" }}>
                        {isDecided(c) && (
                          <Box>
                            <Tag tone={c.dec!.decision === "not_applicable" ? "neutral" : "pass"}>
                              {DECISION_LABEL[c.dec!.decision] ?? c.dec!.decision}{c.dec!.decision === "correct" ? ` to ${c.dec!.value}` : ""}
                            </Tag>
                            <Box sx={{ mt: 0.5, fontSize: 12.5, color: "var(--muted)" }}>
                              {c.dec!.by} · {c.dec!.on}{c.dec!.citation ? ` · ${c.dec!.citation}` : ""}
                            </Box>
                          </Box>
                        )}
                        {canDecide && (
                          <AppButton size="small" onClick={() => setOpen({ id: c.r.id, code: c.code })} aria-label={`${isDecided(c) ? "Change" : "Decide"} ${c.r.item} ${c.r.sub} ${c.code}`.replace(/\s+/g, " ")}>
                            {isDecided(c) ? "Change" : "Decide"}
                          </AppButton>
                        )}
                      </Box>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>
      <LocalDocuments g={g} canViewLibrary={canViewLibrary} />
      <ConfirmDialog
        open={bulk}
        title={`Accept ${plain} matching figure${plain === 1 ? "" : "s"}?`}
        body={
          <>
            Every undecided figure that matches the R-Codes is recorded as accepted under your name. Figures whose guide text adds a
            variation (for example &ldquo;2.0m (1.5m under LPP 3.3.22)&rdquo;) are left for you to decide one by one.
          </>
        }
        confirmLabel="Accept matches"
        userName={userName}
        busy={accept.busy}
        error={accept.error}
        onClose={() => setBulk(false)}
        onConfirm={doAccept}
      />
    </Box>
  );
}
