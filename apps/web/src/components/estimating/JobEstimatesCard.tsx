import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { EstimateTable, RapidTable } from "@/components/estimating/EstimateRows";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { roundsAfterApproval } from "@/lib/estLinks";
import type { EstimateSummary, RapidSummary } from "@/lib/estTypes";
import type { RoundSummary } from "@/lib/qgTypes";

/** The job's estimates and concept estimates, with a warning when a markup round closed after an approval. */
export default function JobEstimatesCard({ jobRef, estimates, rapid, rounds, canStart }: {
  jobRef: string; estimates: EstimateSummary[] | null; rapid: RapidSummary[] | null; rounds: RoundSummary[] | null; canStart: boolean;
}) {
  const stale = (estimates ?? [])
    .filter((e) => e.status === "APPROVED")
    .map((e) => ({ e, after: roundsAfterApproval(e.approved_at, rounds ?? []) }))
    .filter((x) => x.after.length > 0);
  const hasMaster = (estimates ?? []).some((e) => e.kind === "MASTER" && !e.training);
  return (
    <SectionCard
      title="Estimates" subtitle="Measured estimates and early concept estimates for this job."
      actions={canStart && (
        <>
          <AppButton component={Link} href={`/rapid-estimate?job=${jobRef}`} startIcon={<Icon name="ruler" size={18} />}>Concept estimate</AppButton>
          {!hasMaster && (
            <AppButton variant="primary" component={Link} href={`/estimating?job=${jobRef}`} startIcon={<Icon name="report" size={18} />}>Start estimate</AppButton>
          )}
        </>
      )}
    >
      {estimates === null ? (
        <Alert severity="warning">AI Estimating engine not reachable. Try again in a minute.</Alert>
      ) : (
        <Box sx={{ display: "grid", gap: 2 }}>
          {stale.map(({ e, after }) => (
            <Alert key={e.id} severity="warning">
              Markup round{after.length > 1 ? "s" : ""} R{after.join(", R")} closed after &quot;{e.title}&quot; was approved.
              Check the revised drawings and record the changes in a{" "}
              <Link href={`/estimating/${e.id}`}>sales or production estimate</Link>.
            </Alert>
          ))}
          {estimates.length === 0 && (rapid ?? []).length === 0 ? (
            <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No estimates for this job yet.</Box>
          ) : (
            <>
              {estimates.length > 0 && <EstimateTable items={estimates} showJob={false} />}
              {(rapid ?? []).length > 0 && <RapidTable items={rapid ?? []} showJob={false} />}
            </>
          )}
        </Box>
      )}
    </SectionCard>
  );
}
