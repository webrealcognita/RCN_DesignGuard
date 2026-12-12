import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import MeasuresPanel from "@/components/qualitygate/MeasuresPanel";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { getMeasures } from "@/lib/qg";
import { parseClient, parsePeriod } from "@/lib/qgMeasures";
import type { PilotMeasures } from "@/lib/qgTypes";

export const metadata = { title: "Pilot measures · Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function QgMeasuresPage({ searchParams }: { searchParams: { days?: string | string[]; client?: string | string[] } }) {
  const s = await requireSession("/quality-gate/measures");
  if (!can(s, "qg.view")) return <NoAccess permission="qg.view" />;

  let data: PilotMeasures | null = null;
  try {
    data = await getMeasures(actingUser(s), parsePeriod(searchParams.days), parseClient(searchParams.client));
  } catch (e) {
    console.error("Quality Gate measures load failed", e);
  }
  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader
        eyebrow="RCN AI Quality Gate"
        title="Pilot measures"
        subtitle="What a drafting-team pilot is judged by: the AI on the synthetic test set, and the process on pilot rounds."
        actions={
          <>
            <AppButton component={Link} href="/quality-gate" startIcon={<Icon name="back" size={18} />}>
              Markup rounds
            </AppButton>
            <AppButton component={Link} href="/quality-gate/accuracy" startIcon={<Icon name="shieldCheck" size={18} />}>
              AI accuracy
            </AppButton>
          </>
        }
      />
      {data ? (
        <MeasuresPanel data={data} canSetTargets={can(s, "qg.lead")} />
      ) : (
        <Alert severity="warning">
          Quality Gate engine not reachable. Try again in a minute, or ask an administrator to check the engine.
        </Alert>
      )}
    </Box>
  );
}
