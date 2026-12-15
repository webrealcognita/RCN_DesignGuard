import Box from "@mui/material/Box";
import Link from "next/link";
import Chip from "@/components/qualitygate/Chip";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { KIND_LABEL, money, stateText } from "@/lib/estFormat";
import type { EstimateSummary, RapidSummary } from "@/lib/estTypes";

const R = { textAlign: "right" as const, whiteSpace: "nowrap" as const };
const stateColor = (e: EstimateSummary) =>
  e.status === "APPROVED" ? "var(--pass)" : e.training ? "var(--muted)" : e.blocking ? "var(--review)" : "var(--link)";

/** Estimates as a table (newest first); `showJob` adds the job column. */
export function EstimateTable({ items, showJob = true }: { items: EstimateSummary[]; showJob?: boolean }) {
  return (
    <TableScroll minWidth={760} label="Estimates">
      <Box component="table" sx={tableSx}>
        <thead>
          <tr>{showJob && <th>Job</th>}<th>Estimate</th><th>Type</th><th style={R}>Direct cost</th><th style={R}>Total</th><th>State</th></tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id}>
              {showJob && <td style={{ fontFamily: "var(--mono)", whiteSpace: "nowrap" }}>{e.job_ref}</td>}
              <td>
                <Link href={`/estimating/${e.id}`}>{e.title}</Link>
                <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>Rev {e.revision} · v{e.version}</Box>
              </td>
              <td>{KIND_LABEL[e.kind]}</td>
              <td style={R}>{money(e.direct)}</td>
              <td style={R}>{money(e.total)}</td>
              <td><Chip color={stateColor(e)}>{stateText(e)}</Chip></td>
            </tr>
          ))}
        </tbody>
      </Box>
    </TableScroll>
  );
}

export function RapidTable({ items, showJob = true }: { items: RapidSummary[]; showJob?: boolean }) {
  return (
    <TableScroll minWidth={700} label="Concept estimates">
      <Box component="table" sx={tableSx}>
        <thead>
          <tr>{showJob && <th>Job</th>}<th>Concept estimate</th><th style={R}>Options</th><th style={R}>Lowest price</th><th style={R}>Highest price</th></tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id}>
              {showJob && <td style={{ fontFamily: "var(--mono)", whiteSpace: "nowrap" }}>{p.job_ref ?? "—"}</td>}
              <td>
                <Link href={`/rapid-estimate/${p.id}`}>{p.title}</Link>
                <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{p.client || "No client"}{p.region ? ` · ${p.region}` : ""}</Box>
              </td>
              <td style={R}>{p.ready} of {p.scenarios} priced</td>
              <td style={R}>{money(p.lowest)}</td>
              <td style={R}>{money(p.highest)}</td>
            </tr>
          ))}
        </tbody>
      </Box>
    </TableScroll>
  );
}
