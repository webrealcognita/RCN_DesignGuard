import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/permissions";

export const metadata = { title: "Quality Gate · RCN Platform" };
export const dynamic = "force-dynamic";

export default async function QualityGatePage() {
  const s = await requireSession("/quality-gate");
  if (!can(s, "qg.view")) return <NoAccess permission="qg.view" />;
  return (
    <Box>
      <PageHeader title="Quality Gate" />
      <Typography color="text.secondary">Quality Gate moves into the platform in step 3.</Typography>
    </Box>
  );
}
