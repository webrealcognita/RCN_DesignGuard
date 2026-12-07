"use client";

import Box from "@mui/material/Box";
import NextLink from "next/link";
import { useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { formatStamp, OUTCOME_TONE } from "@/lib/dgFormat";
import { OUTCOME_LABEL, type DgProjectRow, type Status } from "@/lib/dgTypes";
import Segments from "./Segments";
import StatusTag, { Tag } from "./StatusTag";

type Seg = "all" | "issues" | "clear";
const STATUSES: Status[] = ["FAIL", "REVIEW", "VERIFY", "PASS"];

const issues = (p: DgProjectRow) => p.outcome !== null && p.outcome !== "NO_BREACHES";
const place = (p: DgProjectRow) => [[p.address, p.suburb].filter(Boolean).join(", "), p.state].filter(Boolean).join(" · ");

function Findings({ p, phone }: { p: DgProjectRow; phone?: boolean }) {
  return (
    <Box
      sx={phone
        ? { display: "flex", flexWrap: "wrap", gap: 0.75 }
        : { display: "grid", gap: 0.75, gridTemplateColumns: "repeat(2, max-content)" }}
    >
      {STATUSES.map((s) => (
        <StatusTag key={s} status={s} count={p.summary?.[s] ?? 0} />
      ))}
    </Box>
  );
}

const outcomeTag = (p: DgProjectRow) => p.outcome && <Tag tone={OUTCOME_TONE[p.outcome]}>{OUTCOME_LABEL[p.outcome]}</Tag>;
const stampSx = { fontSize: 12.5, color: "var(--muted)", whiteSpace: "nowrap" } as const;

/** Assessed jobs, newest first, filterable by whether the engine found anything to act on. */
export default function RecentAssessments({ rows }: { rows: DgProjectRow[] }) {
  const [seg, setSeg] = useState<Seg>("all");
  const shown = rows.filter((p) => seg === "all" || (seg === "issues" ? issues(p) : !issues(p)));
  return (
    <SectionCard
      title="Recent assessments"
      actions={
        <Segments
          label="Filter assessments"
          value={seg}
          onChange={setSeg}
          segments={[
            { key: "all", label: "All", count: rows.length },
            { key: "issues", label: "With issues", count: rows.filter(issues).length },
            { key: "clear", label: "No breaches found", count: rows.filter((p) => !issues(p)).length },
          ]}
        />
      }
    >
      {shown.length === 0 ? (
        <EmptyState
          icon="shieldCheck"
          title={rows.length === 0 ? "No assessments yet" : "No jobs in this view"}
          body={rows.length === 0 ? "Open a job, add its drawings and run the assessment from the DesignGuard workspace." : "Try another filter."}
        />
      ) : (
        <TableScroll minWidth={{ xs: 0, sm: 560 }} label="Recent assessments">
          <Box component="table" sx={{ ...tableSx, "& td": { verticalAlign: "middle" } }}>
            <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
              <tr>
                <th>Job</th>
                <th style={{ width: 1 }}>Findings</th>
                <th style={{ width: 1 }}>Outcome</th>
              </tr>
            </Box>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5, flexWrap: "wrap" }}>
                      <Box
                        component={NextLink}
                        href={`/jobs/${p.job_ref}/designguard?step=results`}
                        sx={{ fontFamily: "var(--mono)", fontSize: 13.5, fontWeight: 650, color: "var(--link)", textDecoration: "none", whiteSpace: "nowrap", "&:hover": { textDecoration: "underline" } }}
                      >
                        {p.job_ref}
                      </Box>
                      <Box sx={phoneOnly}>{outcomeTag(p)}</Box>
                    </Box>
                    <Box sx={{ mt: 0.5, fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{p.name}</Box>
                    {place(p) && <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>{place(p)}</Box>}
                    <Box sx={{ ...phoneOnly, mt: 1.25 }}>
                      <Findings p={p} phone />
                      <Box sx={{ ...stampSx, mt: 1 }}>Assessed {formatStamp(p.assessed_at ?? p.created)}</Box>
                    </Box>
                  </td>
                  <Box component="td" sx={smUpCell}>
                    <Findings p={p} />
                  </Box>
                  <Box component="td" sx={{ ...smUpCell, whiteSpace: "nowrap" }}>
                    {outcomeTag(p)}
                    <Box sx={{ ...stampSx, mt: 0.75 }}>{formatStamp(p.assessed_at ?? p.created)}</Box>
                  </Box>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      )}
    </SectionCard>
  );
}
