import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { requireSession } from "@/lib/auth/session";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard · RCN Platform" };
export const dynamic = "force-dynamic";

export default async function DesignGuardPage() {
  const s = await requireSession("/designguard");
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  const status = await designguardStatus(actingUser(s));

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader title="DesignGuard" />
      <Box sx={{ mb: 2 }}>
        <EngineStatusAlert status={status} />
      </Box>
      {status.ok && (
        <TableContainer component={Paper} variant="outlined" sx={{ mb: 2 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>State</TableCell>
                <TableCell>Council libraries</TableCell>
                <TableCell>Estate libraries</TableCell>
                <TableCell>State rules</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {Object.entries(status.states).map(([state, v]) => (
                <TableRow key={state}>
                  <TableCell>{state}</TableCell>
                  <TableCell>{v.councils}</TableCell>
                  <TableCell>{v.estates}</TableCell>
                  <TableCell>{v.stateRules ? "Yes" : "No"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Typography variant="body2" color="text.secondary">
        DesignGuard screens move into the platform in step 2.
      </Typography>
    </Box>
  );
}
