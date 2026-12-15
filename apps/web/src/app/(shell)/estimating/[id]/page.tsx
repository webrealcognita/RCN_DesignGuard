import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import EstimateWorkspace, { type DgFile } from "@/components/estimating/EstimateWorkspace";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { getJobProject } from "@/lib/designguard";
import { actingUser } from "@/lib/engine";
import { getEstAiStatus, getEstimate, getMetaInfo, listLibraries } from "@/lib/est";
import { KIND_LABEL } from "@/lib/estFormat";
import { can } from "@/lib/permissions";

export const metadata = { title: "Estimate · AI Estimating · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function EstimatePage({ params, searchParams }: { params: { id: string }; searchParams: { tab?: string } }) {
  const s = await requireSession(`/estimating/${params.id}`);
  if (!can(s, "est.view")) return <NoAccess permission="est.view" />;
  const user = actingUser(s);

  let est;
  try {
    est = await getEstimate(user, params.id);
  } catch (e) {
    console.error("Estimate load failed", e);
    return <Alert severity="warning">AI Estimating engine not reachable. Try again in a minute.</Alert>;
  }
  if (!est) notFound();

  const canDg = can(s, "designguard.view");
  const [info, libraries, ai, project] = await Promise.all([
    getMetaInfo(user),
    listLibraries(user).catch(() => []),
    getEstAiStatus(user),
    canDg ? getJobProject(est.job_ref, user).catch(() => null) : Promise.resolve(null),
  ]);
  const files: DgFile[] = (project?.files ?? []).map((f) => ({ id: f.id, name: f.name, pages: f.pages }));

  return (
    <Box>
      <PageHeader
        eyebrow={`${est.job_ref} · ${KIND_LABEL[est.kind]} estimate`}
        title={est.title}
        subtitle={[est.doc.meta.client, est.doc.meta.project, `Rev ${est.revision}`].filter(Boolean).join(" · ")}
        actions={
          <>
            <AppButton component={Link} href={`/jobs/${est.job_ref}`} startIcon={<Icon name="back" size={18} />}>Job</AppButton>
            <AppButton component={Link} href="/estimating" startIcon={<Icon name="layers" size={18} />}>All estimates</AppButton>
          </>
        }
      />
      <EstimateWorkspace
        initial={est} info={info} libraries={libraries} files={files} aiStatus={ai}
        canEdit={can(s, "est.edit")} canReview={can(s, "est.review")} canDesignGuard={canDg} userId={user.id}
        startTab={searchParams.tab}
      />
    </Box>
  );
}
