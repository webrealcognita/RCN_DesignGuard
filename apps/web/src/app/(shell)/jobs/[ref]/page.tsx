import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import DesignGuardPanel from "@/components/designguard/DesignGuardPanel";
import PageHeader from "@/components/PageHeader";
import { requireSession } from "@/lib/auth/session";
import { getJobProject, type DgProject } from "@/lib/designguard";
import { actingUser, designguardStatus } from "@/lib/engine";
import { getJob } from "@/lib/jobs";
import { jobRefFromParam } from "@/lib/jobRef";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const mono = { fontFamily: "monospace" } as const;

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography>{value}</Typography>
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

  return (
    <Box>
      <PageHeader eyebrow={job.jobRef} title={job.title} subtitle={`${job.address}, ${job.suburb} ${job.state} ${job.postcode}`} />
      <Stack direction="row" flexWrap="wrap" gap={4} sx={{ mb: 3 }}>
        <Fact label="Customer" value={job.customer} />
        <Fact label="Client" value={job.client ?? "—"} />
        <Fact label="State" value={job.state} />
        <Fact label="Lot" value={job.lot ?? "—"} />
        <Fact label="Status" value={job.status} />
      </Stack>
      {job.revisionOf && (
        <Typography sx={{ mb: 2 }}>
          Revision of{" "}
          <Link component={NextLink} href={`/jobs/${job.revisionOf}`} sx={mono}>{job.revisionOf}</Link>
          {job.revisionKind && <Chip size="small" label={job.revisionKind} sx={{ ml: 1 }} />}
        </Typography>
      )}
      {job.revisions.length > 0 && (
        <Box sx={{ mb: 3 }}>
          <Typography variant="h6" component="h2" fontWeight={700}>Revisions</Typography>
          <Stack component="ul" sx={{ listStyle: "none", p: 0, m: 0 }} gap={0.5}>
            {job.revisions.map((r) => (
              <li key={r.jobRef}>
                <Link component={NextLink} href={`/jobs/${r.jobRef}`} sx={mono}>{r.jobRef}</Link>
                <Chip size="small" label={r.revisionKind} sx={{ ml: 1 }} />
              </li>
            ))}
          </Stack>
        </Box>
      )}
      {status && <EngineStatusAlert status={status} jobState={job.state} />}
      {showDg && (
        <DesignGuardPanel
          jobRef={job.jobRef}
          files={(project?.files ?? []).map((f) => ({ id: f.id, name: f.name, pages: f.pages }))}
          results={project?.results ?? null}
          loadError={loadError}
          canAssess={can(s, "designguard.assess")}
        />
      )}
    </Box>
  );
}
