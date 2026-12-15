import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import BatchRunner from "@/components/landtohome/BatchRunner";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { listRanges } from "@/lib/l2h";
import type { RangeSummary } from "@/lib/l2hTypes";
import { can } from "@/lib/permissions";

export const metadata = { title: "Estate batch · Land-to-Home · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function BatchPage() {
  const s = await requireSession("/land-to-home/batch");
  if (!can(s, "l2h.view")) return <NoAccess permission="l2h.view" />;
  let ranges: RangeSummary[] | null = null;
  try {
    ranges = await listRanges(actingUser(s));
  } catch (e) {
    console.error("Product ranges load failed", e);
  }
  return (
    <Box>
      <PageHeader
        eyebrow="Land-to-Home" title="Estate batch"
        subtitle="Many lots against one product range at once, for land developers and estate releases. Preliminary only."
        actions={<AppButton component={Link} href="/land-to-home" startIcon={<Icon name="back" size={18} />}>Lot assessments</AppButton>}
      />
      {!ranges ? <Alert severity="warning">Land-to-Home engine not reachable. Try again in a minute.</Alert> : <BatchRunner ranges={ranges} canRun={can(s, "l2h.edit")} />}
    </Box>
  );
}
