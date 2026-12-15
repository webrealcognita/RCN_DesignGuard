import Box from "@mui/material/Box";
import Link from "next/link";
import Chip from "@/components/qualitygate/Chip";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import type { AssessmentSummary } from "@/lib/l2hTypes";

const state = (a: AssessmentSummary): [string, string] =>
  a.chosen ? [`Chosen: ${a.chosen}`, "var(--pass)"]
    : a.result_of === null ? ["Not matched yet", "var(--muted)"]
      : a.result_stale ? ["Changed since the match", "var(--review)"] : ["Matched, no design chosen", "var(--link)"];

/** Lot assessments, newest first; `showJob` adds the job column. */
export default function AssessmentTable({ items, showJob = true }: { items: AssessmentSummary[]; showJob?: boolean }) {
  return (
    <TableScroll minWidth={680} label="Lot assessments">
      <Box component="table" sx={tableSx}>
        <thead><tr>{showJob && <th>Job</th>}<th>Assessment</th><th>Client</th><th>State</th><th>Updated</th></tr></thead>
        <tbody>
          {items.map((a) => {
            const [text, color] = state(a);
            return (
              <tr key={a.id}>
                {showJob && <td style={{ fontFamily: "var(--mono)", whiteSpace: "nowrap" }}>{a.job_ref ?? "—"}</td>}
                <td><Link href={`/land-to-home/${a.id}`}>{a.title}</Link></td>
                <td>{a.client || "—"}</td>
                <td><Chip color={color}>{text}</Chip></td>
                <td style={{ whiteSpace: "nowrap" }}>{new Date(a.updated_at).toLocaleDateString("en-AU")}</td>
              </tr>
            );
          })}
        </tbody>
      </Box>
    </TableScroll>
  );
}
