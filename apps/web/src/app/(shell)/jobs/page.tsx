import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import NextLink from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { requireSession } from "@/lib/auth/session";
import { listJobs } from "@/lib/jobs";
import { can } from "@/lib/permissions";

export const metadata = { title: "Jobs · RCN Platform" };
export const dynamic = "force-dynamic";

const PAGE = 50;
const mono = { fontFamily: "monospace" } as const;

export default async function JobsPage({ searchParams }: { searchParams: { q?: string | string[] } }) {
  const s = await requireSession("/jobs");
  if (!can(s, "jobs.view")) return <NoAccess permission="jobs.view" />;

  const q = (Array.isArray(searchParams.q) ? searchParams.q[0] : searchParams.q)?.trim() ?? "";
  const jobs = await listJobs(q, PAGE);

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader title="Jobs" />
      <Box component="form" method="get" action="/jobs" sx={{ display: "flex", gap: 1, mb: 2, maxWidth: 560 }}>
        <TextField
          name="q"
          defaultValue={q}
          size="small"
          fullWidth
          label="Search jobs"
          placeholder="Job ref, title, address, customer"
        />
        <Button type="submit" variant="contained">Search</Button>
      </Box>
      {jobs.length === 0 ? (
        <Typography color="text.secondary">{q ? `No jobs match "${q}".` : "No jobs yet."}</Typography>
      ) : (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                {["Job ref", "Title", "Address", "Customer", "Client", "State", "Updated"].map((h) => (
                  <TableCell key={h}>{h}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {jobs.map((j) => (
                <TableRow key={j.jobRef} hover>
                  <TableCell sx={mono}>
                    <Link component={NextLink} href={`/jobs/${j.jobRef}`} underline="hover">
                      {j.jobRef}
                    </Link>
                    {j.revisionKind && <Chip size="small" label={j.revisionKind} sx={{ ml: 1 }} />}
                  </TableCell>
                  <TableCell>{j.title}</TableCell>
                  <TableCell>{`${j.address}, ${j.suburb}`}</TableCell>
                  <TableCell>{j.customer}</TableCell>
                  <TableCell>{j.client ?? "—"}</TableCell>
                  <TableCell>{j.state}</TableCell>
                  <TableCell>{j.updatedAt.toLocaleDateString("en-AU")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {jobs.length === PAGE && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Showing the first 50. Refine the search.
        </Typography>
      )}
    </Box>
  );
}
