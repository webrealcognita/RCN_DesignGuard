import Box from "@mui/material/Box";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import DeleteJobButton from "@/components/DeleteJobButton";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import DesignGuardPanel from "@/components/designguard/DesignGuardPanel";
import JobEstimatesCard from "@/components/estimating/JobEstimatesCard";
import JobAssessmentsCard from "@/components/landtohome/JobAssessmentsCard";
import PageHeader from "@/components/PageHeader";
import JobRoundsCard from "@/components/qualitygate/JobRoundsCard";
import FactGrid from "@/components/ui/FactGrid";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { getJobProject, type DgProject } from "@/lib/designguard";
import { actingUser, designguardStatus } from "@/lib/engine";
import { listEstimates, listRapid } from "@/lib/est";
import type { EstimateSummary, RapidSummary } from "@/lib/estTypes";
import { getJob } from "@/lib/jobs";
import { listAssessments } from "@/lib/l2h";
import type { AssessmentSummary } from "@/lib/l2hTypes";
import { jobRefFromParam } from "@/lib/jobRef";
import { can } from "@/lib/permissions";
import { listRounds } from "@/lib/qg";
import type { RoundSummary } from "@/lib/qgTypes";

export const dynamic = "force-dynamic";

const capitalise = (k: string) => k.charAt(0).toUpperCase() + k.slice(1);

function JobLink({ jobRef, kind, note }: { jobRef: string; kind?: string | null; note?: string }) {
  return (
    <Box
      component={NextLink}
      href={`/jobs/${jobRef}`}
      sx={{
        display: "flex", alignItems: "center", gap: 1.5, minWidth: 0, p: 1.5, pr: 2, borderRadius: "12px", textDecoration: "none",
        border: "1px solid var(--border)", bgcolor: "var(--subtle)", color: "var(--text)",
        transition: "border-color .2s var(--ease), background-color .2s var(--ease), transform .2s var(--ease)",
        "&:hover": { borderColor: "color-mix(in srgb, var(--link) 45%, var(--border))", bgcolor: "color-mix(in srgb, var(--link) 5%, var(--subtle))" },
        "&:hover .arrow": { transform: "translateX(3px)", color: "var(--link)" },
        "&:focus-visible": { outline: "none", boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 35%, transparent)" },
      }}
    >
      <Box sx={{ display: "grid", placeItems: "center", width: 36, height: 36, borderRadius: "10px", flex: "none", color: "var(--link)", bgcolor: "var(--teal-soft)" }}>
        <Icon name="layers" size={18} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Box sx={{ fontFamily: "var(--mono)", fontWeight: 600, fontSize: 14, color: "var(--link)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {jobRef}
        </Box>
        <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{kind ? capitalise(kind) : note}</Box>
      </Box>
      <Box className="arrow" sx={{ display: "grid", color: "var(--muted)", transition: "transform .2s var(--ease), color .2s var(--ease)" }}>
        <Icon name="arrow" size={16} />
      </Box>
    </Box>
  );
}

export default async function JobPage({ params }: { params: { ref: string } }) {
  const s = await requireSession(`/jobs/${params.ref}`);
  if (!can(s, "jobs.view")) return <NoAccess permission="jobs.view" />;

  const ref = jobRefFromParam(params.ref);
  const job = ref ? await getJob(ref) : null;
  if (!job) notFound();

  const showDg = can(s, "designguard.view");
  const status = showDg ? await designguardStatus(actingUser(s)) : null;
  let project: DgProject | null = null;
  let loadError = false;
  if (status?.ok) {
    try {
      project = await getJobProject(job.jobRef, actingUser(s));
    } catch (e) {
      console.error("DesignGuard project load failed", e);
      loadError = true;
    }
  }
  const related = !!job.revisionOf || job.revisions.length > 0;
  const showQg = can(s, "qg.view");
  let rounds: RoundSummary[] | null = null;
  if (showQg) {
    try {
      rounds = await listRounds(actingUser(s), job.jobRef);
    } catch (e) {
      console.error("Quality Gate rounds load failed", e);
    }
  }
  const showEst = can(s, "est.view");
  let estimates: EstimateSummary[] | null = null;
  let rapid: RapidSummary[] | null = null;
  if (showEst) {
    try {
      [estimates, rapid] = await Promise.all([listEstimates(actingUser(s), job.jobRef), listRapid(actingUser(s), job.jobRef)]);
    } catch (e) {
      console.error("AI Estimating load failed", e);
    }
  }
  const showL2h = can(s, "l2h.view");
  let assessments: AssessmentSummary[] | null = null;
  if (showL2h) {
    try {
      assessments = await listAssessments(actingUser(s), job.jobRef);
    } catch (e) {
      console.error("Land-to-Home load failed", e);
    }
  }

  return (
    <Box>
      <PageHeader
        eyebrow={job.jobRef} title={job.title} subtitle={`${job.address}, ${job.suburb} ${job.state} ${job.postcode}`} subtitleIcon="pin"
        actions={can(s, "jobs.delete") ? <DeleteJobButton jobRef={job.jobRef} title={job.title} userName={s.name} /> : undefined}
      />
      <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
        <SectionCard title="Job details">
          <FactGrid
            items={[
              { label: "Customer", value: job.customer },
              { label: "Client", value: job.client ?? "Not set" },
              { label: "State", value: job.state },
              { label: "Lot", value: job.lot ?? "Not set" },
              { label: "Status", value: capitalise(job.status) },
            ]}
          />
        </SectionCard>

        {related && (
          <SectionCard
            title="Revisions"
            subtitle={
              job.revisionOf
                ? `This job is ${job.revisionKind ? `${/^[aeiou]/.test(job.revisionKind) ? "an" : "a"} ${job.revisionKind}` : "a revision"} of ${job.revisionOf}.`
                : "Later revisions of this job."
            }
          >
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))", gap: 1.25 }}>
              {job.revisionOf && <JobLink jobRef={job.revisionOf} note="Original job" />}
              {job.revisions.map((r) => (
                <JobLink key={r.jobRef} jobRef={r.jobRef} kind={r.revisionKind} />
              ))}
            </Box>
          </SectionCard>
        )}

        {showDg && status && (
          <DesignGuardPanel
            jobRef={job.jobRef}
            files={(project?.files ?? []).map((f) => ({ id: f.id, name: f.name, pages: f.pages }))}
            results={project?.results ?? null}
            loadError={loadError}
            notice={<EngineStatusAlert status={status} jobState={job.state} />}
            unavailable={!status.ok}
          />
        )}

        {showQg && <JobRoundsCard jobRef={job.jobRef} rounds={rounds} canStart={can(s, "qg.intake")} />}

        {showEst && (
          <JobEstimatesCard jobRef={job.jobRef} estimates={estimates} rapid={rapid} rounds={rounds} canStart={can(s, "est.edit")} />
        )}

        {showL2h && <JobAssessmentsCard jobRef={job.jobRef} items={assessments} canStart={can(s, "l2h.edit")} />}
      </Box>
    </Box>
  );
}
