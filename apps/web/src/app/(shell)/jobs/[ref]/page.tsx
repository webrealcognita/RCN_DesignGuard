import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { requireSession } from "@/lib/auth/session";
import { actingUser, designguardStatus } from "@/lib/engine";
import { getJob } from "@/lib/jobs";
import { normaliseJobRef } from "@/lib/jobRef";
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

  const ref = normaliseJobRef(decodeURIComponent(params.ref));
  const job = ref ? await getJob(ref) : null;
  if (!job) notFound();

  const status = can(s, "designguard.view") ? await designguardStatus(actingUser(s)) : null;

  return (
    <Box sx={{ p: 3 }}>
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
      {status && <EngineStatusAlert status={status} jobPage />}
    </Box>
  );
}
