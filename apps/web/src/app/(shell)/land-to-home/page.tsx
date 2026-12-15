import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import AssessmentTable from "@/components/landtohome/AssessmentTable";
import NewAssessmentForm from "@/components/landtohome/NewAssessmentForm";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { listJobs } from "@/lib/jobs";
import { listAssessments } from "@/lib/l2h";
import type { AssessmentSummary } from "@/lib/l2hTypes";
import { can } from "@/lib/permissions";

export const metadata = { title: "Land-to-Home · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function LandToHomePage({ searchParams }: { searchParams: { job?: string } }) {
  const s = await requireSession("/land-to-home");
  if (!can(s, "l2h.view")) return <NoAccess permission="l2h.view" />;
  const canEdit = can(s, "l2h.edit");
  let items: AssessmentSummary[] | null = null;
  try {
    items = await listAssessments(actingUser(s));
  } catch (e) {
    console.error("Lot assessments load failed", e);
  }
  const jobs = canEdit && can(s, "jobs.view")
    ? (await listJobs(undefined, 500)).map((j) => ({ jobRef: j.jobRef, title: j.title, client: j.client }))
    : [];
  return (
    <Box>
      <PageHeader
        eyebrow="Land-to-Home" title="Lot assessments"
        subtitle="Which house designs fit a lot, what the site will cost, and whether a floor plan meets the lot's limits. Preliminary feasibility, checked by people."
        actions={
          <>
            <AppButton component={Link} href="/land-to-home/ranges" startIcon={<Icon name="layers" size={18} />}>Product ranges</AppButton>
            <AppButton component={Link} href="/land-to-home/batch" startIcon={<Icon name="ruler" size={18} />}>Estate batch</AppButton>
          </>
        }
      />
      {!items ? (
        <Alert severity="warning">Land-to-Home engine not reachable. Try again in a minute.</Alert>
      ) : (
        <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
          {canEdit && (
            <SectionCard title="Start a lot assessment">
              <NewAssessmentForm jobs={jobs} initialJob={searchParams.job} />
            </SectionCard>
          )}
          <SectionCard title="All lot assessments">
            {items.length === 0 ? <EmptyState icon="pin" title="No lot assessments yet" /> : <AssessmentTable items={items} />}
          </SectionCard>
        </Box>
      )}
    </Box>
  );
}
