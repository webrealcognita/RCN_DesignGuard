"use client";

import Box from "@mui/material/Box";
import NextLink from "next/link";
import { useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { formatStamp, OUTCOME_TONE } from "@/lib/dgFormat";
import { OUTCOME_LABEL, type DgProjectRow, type Status } from "@/lib/dgTypes";
import Segments from "./Segments";
import StatusTag, { Tag } from "./StatusTag";

type Seg = "all" | "issues" | "clear";
const STATUSES: Status[] = ["FAIL", "REVIEW", "VERIFY", "PASS"];

const issues = (p: DgProjectRow) => p.outcome !== null && p.outcome !== "NO_BREACHES";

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
        <TableScroll minWidth={880} label="Recent assessments">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr>
                <th>Job</th>
                <th>Property</th>
                <th>State</th>
                <th>Findings</th>
                <th>Outcome</th>
                <th>Assessed</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Box
                      component={NextLink}
                      href={`/jobs/${p.job_ref}/designguard?step=results`}
                      sx={{ fontFamily: "var(--mono)", fontWeight: 650, color: "var(--link)", textDecoration: "none", whiteSpace: "nowrap", "&:hover": { textDecoration: "underline" } }}
                    >
                      {p.job_ref}
                    </Box>
                  </td>
                  <td>
                    <Box sx={{ fontWeight: 600, color: "var(--heading)" }}>{p.name}</Box>
                    {(p.address || p.suburb) && (
                      <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{[p.address, p.suburb].filter(Boolean).join(", ")}</Box>
                    )}
                  </td>
                  <td>{p.state ?? ""}</td>
                  <td>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                      {STATUSES.map((s) => (
                        <StatusTag key={s} status={s} count={p.summary?.[s] ?? 0} />
                      ))}
                    </Box>
                  </td>
                  <td>{p.outcome && <Tag tone={OUTCOME_TONE[p.outcome]}>{OUTCOME_LABEL[p.outcome]}</Tag>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{formatStamp(p.assessed_at ?? p.created)}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      )}
    </SectionCard>
  );
}
