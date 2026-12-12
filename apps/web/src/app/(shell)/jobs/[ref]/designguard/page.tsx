import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import Workspace from "@/components/designguard/Workspace";
import AppButton from "@/components/ui/AppButton";
import FactGrid from "@/components/ui/FactGrid";
import Icon from "@/components/ui/Icon";
import { CARD_PAD, cardSx } from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { engineJson, getJobProject } from "@/lib/designguard";
import { libraryName } from "@/lib/dgFormat";
import { buildingClassLabel, buildingTypeLabel } from "@/lib/dgRules";
import type { DgMeta, DgProject, DgResolvedMeasure, DgRuleRow } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { getJob } from "@/lib/jobs";
import { jobRefFromParam } from "@/lib/jobRef";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard assessment · RDMS Modules" };
export const dynamic = "force-dynamic";

type Loaded =
  | { ok: true; project: DgProject | null; meta: DgMeta; rules: DgRuleRow[] | null; rulesError: boolean; measures: Record<string, DgResolvedMeasure> | null; measuresError: boolean }
  | { ok: false };

async function load(jobRef: string, user: ReturnType<typeof actingUser>): Promise<Loaded> {
  try {
    const [project, meta] = await Promise.all([getJobProject(jobRef, user), engineJson<DgMeta>("/api/meta", user)]);
    let rules: DgRuleRow[] | null = null;
    let rulesError = false;
    if (project) {
      try {
        rules = await engineJson<DgRuleRow[]>(`/api/projects/${encodeURIComponent(project.id)}/rules`, user);
      } catch (e) {
        console.error("DesignGuard rules load failed", e);
        rulesError = true;
      }
    }
    let measures: Record<string, DgResolvedMeasure> | null = null;
    let measuresError = false;
    if (project && project.files.length > 0) {
      try {
        measures = await engineJson<Record<string, DgResolvedMeasure>>(`/api/projects/${encodeURIComponent(project.id)}/measurements`, user);
      } catch (e) {
        console.error("DesignGuard measurements load failed", e);
        measuresError = true;
      }
    }
    return { ok: true, project, meta, rules, rulesError, measures, measuresError };
  } catch (e) {
    console.error("DesignGuard workspace load failed", e);
    return { ok: false };
  }
}

export default async function DesignGuardWorkspacePage({ params }: { params: { ref: string } }) {
  const s = await requireSession(`/jobs/${params.ref}/designguard`);
  if (!can(s, "jobs.view")) return <NoAccess permission="jobs.view" />;
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  const ref = jobRefFromParam(params.ref);
  const job = ref ? await getJob(ref) : null;
  if (!job) notFound();

  const user = actingUser(s);
  const status = await designguardStatus(user);
  const data = status.ok ? await load(job.jobRef, user) : null;

  const header = (
    <PageHeader
      eyebrow={job.jobRef}
      title="DesignGuard assessment"
      subtitle={`${job.address}, ${job.suburb} ${job.state} ${job.postcode}`} subtitleIcon="pin"
      actions={
        <AppButton component={NextLink} href={`/jobs/${job.jobRef}`} size="small" startIcon={<Icon name="back" size={16} />}>
          Back to job
        </AppButton>
      }
    />
  );

  if (!status.ok || !data) {
    return (
      <Box>
        {header}
        <EngineStatusAlert status={status} jobState={job.state} />
      </Box>
    );
  }
  if (!data.ok) {
    return (
      <Box>
        {header}
        <Alert severity="error">Could not load DesignGuard data. Try again shortly.</Alert>
      </Box>
    );
  }

  const { project, meta } = data;
  const lib = (k: "councils" | "estates" | "clients", id: string | undefined) => libraryName(meta, k, job.state, id);

  return (
    <Box>
      {header}
      <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
        <Box component="section" aria-label="Assessment summary" sx={{ ...cardSx, p: CARD_PAD }}>
          <FactGrid
            items={[
              { label: "Project", value: project?.name || job.title },
              { label: "State", value: job.state },
              { label: "Council", value: lib("councils", project?.council) },
              { label: "Estate", value: lib("estates", project?.estate) },
              { label: "Client", value: lib("clients", project?.client) },
              { label: "Building class", value: buildingClassLabel(project?.building_class) },
              { label: "Building type", value: buildingTypeLabel(project?.building_type) },
            ]}
          />
        </Box>
        <Workspace
          jobRef={job.jobRef}
          job={{ title: job.title, state: job.state, address: job.address, suburb: job.suburb, lot: job.lot }}
          project={project}
          meta={meta}
          rules={data.rules}
          rulesError={data.rulesError}
          measures={data.measures}
          measuresError={data.measuresError}
          canAssess={can(s, "designguard.assess")}
          canSignoff={can(s, "designguard.action.signoff")}
        />
      </Box>
    </Box>
  );
}
