import Box from "@mui/material/Box";
import InputAdornment from "@mui/material/InputAdornment";
import OutlinedInput from "@mui/material/OutlinedInput";
import NextLink from "next/link";
import NewJobPanel from "@/components/NewJobPanel";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { Tag } from "@/components/designguard/StatusTag";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { fieldSx } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { requireSession } from "@/lib/auth/session";
import { plural } from "@/lib/dgFormat";
import { listJobs, type JobRow } from "@/lib/jobs";
import { can } from "@/lib/permissions";

export const metadata = { title: "Jobs · RDMS Modules" };
export const dynamic = "force-dynamic";

const PAGE = 50;
const kindLabel = (k: string) => k.charAt(0).toUpperCase() + k.slice(1);
const refSx = { fontFamily: "var(--mono)", fontWeight: 600, fontSize: 13.5, color: "var(--link)" } as const;

/** Phones: one card per job; the whole card opens the job. */
function JobCards({ jobs }: { jobs: JobRow[] }) {
  return (
    <Box component="ul" aria-label="Jobs" sx={{ display: { xs: "grid", sm: "none" }, gap: 1.25, listStyle: "none", m: 0, p: 0 }}>
      {jobs.map((j) => (
        <li key={j.jobRef}>
          <Box
            component={NextLink}
            href={`/jobs/${j.jobRef}`}
            sx={{
              display: "grid", gap: 0.5, p: 2, borderRadius: "12px", textDecoration: "none", color: "var(--text)",
              border: "1px solid var(--border)", bgcolor: "var(--subtle)",
              "&:active": { bgcolor: "color-mix(in srgb, var(--link) 6%, var(--subtle))" },
              "&:focus-visible": { outline: "none", boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 35%, transparent)" },
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
              <Box component="span" sx={refSx}>{j.jobRef}</Box>
              {j.revisionKind && <Tag tone="neutral">{kindLabel(j.revisionKind)}</Tag>}
              <Box component="span" sx={{ ml: "auto", fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>{j.state}</Box>
            </Box>
            <Box component="span" sx={{ fontWeight: 650, color: "var(--heading)" }}>{j.title}</Box>
            <Box component="span" sx={{ fontSize: 13, color: "var(--muted)" }}>{`${j.address}, ${j.suburb}`}</Box>
            <Box component="span" sx={{ fontSize: 13, color: "var(--muted)" }}>{[j.customer, j.client].filter(Boolean).join(" · ")}</Box>
          </Box>
        </li>
      ))}
    </Box>
  );
}

/** Tablet and desktop: the job table (only the job ref is a link). */
function JobTable({ jobs }: { jobs: JobRow[] }) {
  return (
    <Box sx={{ display: { xs: "none", sm: "block" } }}>
      <TableScroll minWidth={920} label="Jobs table">
        <Box component="table" sx={tableSx}>
          <thead>
            <tr>
              {["Job ref", "Title", "Address", "Customer", "Client", "State", "Updated"].map((h) => (
                <th key={h} scope="col">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.jobRef}>
                <Box component="td" sx={{ whiteSpace: "nowrap" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Box
                      component={NextLink}
                      href={`/jobs/${j.jobRef}`}
                      sx={{ ...refSx, textDecoration: "none", "&:hover": { textDecoration: "underline", color: "var(--link-hover)" } }}
                    >
                      {j.jobRef}
                    </Box>
                    {j.revisionKind && <Tag tone="neutral">{kindLabel(j.revisionKind)}</Tag>}
                  </Box>
                </Box>
                <Box component="td" sx={{ fontWeight: 600, color: "var(--heading)" }}>{j.title}</Box>
                <td>{`${j.address}, ${j.suburb}`}</td>
                <td>{j.customer}</td>
                <td>{j.client ?? <Box component="span" sx={{ color: "var(--muted)" }}>Not set</Box>}</td>
                <td>{j.state}</td>
                <Box component="td" sx={{ whiteSpace: "nowrap", color: "var(--muted)" }}>{j.updatedAt.toLocaleDateString("en-AU")}</Box>
              </tr>
            ))}
          </tbody>
        </Box>
      </TableScroll>
    </Box>
  );
}

const SUBTITLE = "RDMS jobs. Open one to see its details, revisions and DesignGuard assessment.";

export default async function JobsPage({ searchParams }: { searchParams: { q?: string | string[] } }) {
  const s = await requireSession("/jobs");
  if (!can(s, "jobs.view")) return <NoAccess permission="jobs.view" />;

  const q = (Array.isArray(searchParams.q) ? searchParams.q[0] : searchParams.q)?.trim() ?? "";
  const jobs = await listJobs(q, PAGE);

  return (
    <Box>
      {can(s, "jobs.create") ? <NewJobPanel title="Jobs" subtitle={SUBTITLE} /> : <PageHeader title="Jobs" subtitle={SUBTITLE} />}
      <SectionCard
        title={q ? `Jobs matching “${q}”` : "All jobs"}
        subtitle={jobs.length === PAGE ? `Showing the first ${PAGE}. Refine the search to narrow the list.` : plural(jobs.length, "job")}
      >
        <Box component="form" method="get" action="/jobs" role="search" sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 2.5, maxWidth: 620 }}>
          <OutlinedInput
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Job ref, title, address, customer"
            inputProps={{ "aria-label": "Filter jobs" }}
            startAdornment={
              <InputAdornment position="start" sx={{ color: "var(--muted)" }}>
                <Icon name="search" size={18} />
              </InputAdornment>
            }
            sx={{ ...fieldSx, flex: "1 1 160px" }}
          />
          <AppButton type="submit">Search</AppButton>
          {q && <AppButton component={NextLink} href="/jobs">Clear</AppButton>}
        </Box>
        {jobs.length === 0 ? (
          <EmptyState
            icon="search"
            title={q ? `No jobs match “${q}”.` : "No jobs yet."}
            body={q ? "Try a job ref, part of the address, the suburb or the customer name." : "Jobs appear here once they are created in RDMS."}
          />
        ) : (
          <>
            <JobCards jobs={jobs} />
            <JobTable jobs={jobs} />
          </>
        )}
      </SectionCard>
    </Box>
  );
}
