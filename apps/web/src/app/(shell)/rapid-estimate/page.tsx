import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { RapidTable } from "@/components/estimating/EstimateRows";
import NewEstimateForm from "@/components/estimating/NewEstimateForm";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { listRapid } from "@/lib/est";
import type { RapidSummary } from "@/lib/estTypes";
import { listJobs } from "@/lib/jobs";
import { can } from "@/lib/permissions";

export const metadata = { title: "AI Rapid Estimate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RapidEstimatePage({ searchParams }: { searchParams: { job?: string } }) {
  const s = await requireSession("/rapid-estimate");
  if (!can(s, "est.view")) return <NoAccess permission="est.view" />;
  const canEdit = can(s, "est.edit");
  let items: RapidSummary[] | null = null;
  try {
    items = await listRapid(actingUser(s));
  } catch (e) {
    console.error("Concept estimates load failed", e);
  }
  const jobs = canEdit ? (await listJobs(undefined, 500)).map((j) => ({ jobRef: j.jobRef, title: j.title, client: j.client, state: j.state })) : [];
  return (
    <Box>
      <PageHeader
        eyebrow="AI Rapid Estimate" title="Concept estimates"
        subtitle="Compare up to 12 design options from a few headline figures, before the drawings are measured."
        actions={<AppButton component={Link} href="/estimating" startIcon={<Icon name="report" size={18} />}>Measured estimates</AppButton>}
      />
      {!items ? (
        <Alert severity="warning">AI Estimating engine not reachable. Try again in a minute.</Alert>
      ) : (
        <Box sx={{ display: "grid", gap: 3 }}>
          {canEdit && (
            <SectionCard title="Start a concept estimate">
              <NewEstimateForm jobs={jobs} initialJob={searchParams.job} kind="rapid" />
            </SectionCard>
          )}
          <SectionCard title="All concept estimates">
            {items.length === 0 ? <EmptyState icon="ruler" title="No concept estimates yet" /> : <RapidTable items={items} />}
          </SectionCard>
        </Box>
      )}
    </Box>
  );
}
