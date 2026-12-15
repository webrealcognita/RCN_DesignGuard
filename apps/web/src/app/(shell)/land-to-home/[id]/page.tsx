import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import AssessmentWorkspace from "@/components/landtohome/AssessmentWorkspace";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { listLibraries } from "@/lib/est";
import { listJobs } from "@/lib/jobs";
import { getAssessment, getL2hAiStatus, getL2hMeta, listRanges } from "@/lib/l2h";
import { can } from "@/lib/permissions";

export const metadata = { title: "Lot assessment · Land-to-Home · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function AssessmentPage({ params }: { params: { id: string } }) {
  const s = await requireSession(`/land-to-home/${params.id}`);
  if (!can(s, "l2h.view")) return <NoAccess permission="l2h.view" />;
  const user = actingUser(s);
  let a, meta, ranges, ai;
  try {
    [a, meta, ranges, ai] = await Promise.all([getAssessment(user, params.id), getL2hMeta(user), listRanges(user), getL2hAiStatus(user)]);
  } catch (e) {
    console.error("Lot assessment load failed", e);
    return <Alert severity="warning">Land-to-Home engine not reachable. Try again in a minute.</Alert>;
  }
  if (!a) notFound();
  let libraries: { id: string; name: string; client: string; version: number }[] | null = null;
  if (can(s, "est.view")) {
    try {
      libraries = (await listLibraries(user)).filter((l) => l.status === "REVIEWED")
        .map((l) => ({ id: l.id, name: [l.client, l.region].filter(Boolean).join(" · "), client: "", version: l.version }));
    } catch (e) {
      console.error("Rate libraries load failed", e);
    }
  }
  const jobs = can(s, "l2h.edit") && can(s, "jobs.view") && !a.job_ref && !a.training
    ? (await listJobs(undefined, 500)).map((j) => ({ jobRef: j.jobRef, title: j.title }))
    : [];
  return (
    <Box>
      <PageHeader
        eyebrow={a.job_ref ? `${a.job_ref} · Land-to-Home` : "Land-to-Home"} title={a.title}
        subtitle={[a.client, a.doc.lot.address, a.doc.lot.state].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {a.job_ref && <AppButton component={Link} href={`/jobs/${a.job_ref}`} startIcon={<Icon name="back" size={18} />}>Job</AppButton>}
            <AppButton component={Link} href="/land-to-home" startIcon={<Icon name="layers" size={18} />}>All lot assessments</AppButton>
          </>
        }
      />
      <AssessmentWorkspace
        initial={a} meta={meta} ranges={ranges} libraries={libraries} jobs={jobs} ai={ai}
        can={{
          edit: can(s, "l2h.edit"), designguard: can(s, "designguard.view"),
          rapid: can(s, "l2h.edit") && can(s, "est.edit"), createJob: can(s, "l2h.edit") && can(s, "jobs.create"),
        }}
      />
    </Box>
  );
}
