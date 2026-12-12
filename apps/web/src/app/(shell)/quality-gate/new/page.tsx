import Box from "@mui/material/Box";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import NewRoundForm from "@/components/qualitygate/NewRoundForm";
import { requireSession } from "@/lib/auth/session";
import { listJobs } from "@/lib/jobs";
import { normaliseJobRef } from "@/lib/jobRef";
import { can } from "@/lib/permissions";
import { actingUser } from "@/lib/engine";
import { getAiStatus } from "@/lib/qg";

export const metadata = { title: "New markup round · Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function NewRoundPage({ searchParams }: { searchParams: { job?: string } }) {
  const s = await requireSession("/quality-gate/new");
  if (!can(s, "qg.intake")) return <NoAccess permission="qg.intake" />;
  const aiStatus = await getAiStatus(actingUser(s));
  const jobs = await listJobs(undefined, 500);
  const initialJob = searchParams.job ? normaliseJobRef(searchParams.job) ?? undefined : undefined;
  return (
    <Box>
      <PageHeader
        eyebrow="RCN AI Quality Gate"
        title="New markup round"
        subtitle="Log the client's redlines. The scan turns them into a change register for the client to approve."
      />
      <NewRoundForm
        initialJob={initialJob}
        aiStatus={aiStatus}
        jobs={jobs.map((j) => ({ jobRef: j.jobRef, title: j.title, customer: j.customer, state: j.state, address: j.address, suburb: j.suburb }))}
      />
    </Box>
  );
}
