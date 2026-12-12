import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import AccuracyPanel from "@/components/qualitygate/AccuracyPanel";
import AiStatusNotice from "@/components/qualitygate/AiStatusNotice";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { getAccuracyRun, getAiStatus, listAccuracyRuns } from "@/lib/qg";
import type { AccuracyRun, AiStatus } from "@/lib/qgTypes";

export const metadata = { title: "AI accuracy · Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function QgAccuracyPage() {
  const s = await requireSession("/quality-gate/accuracy");
  if (!can(s, "qg.view")) return <NoAccess permission="qg.view" />;
  const user = actingUser(s);

  const header = (
    <PageHeader
      eyebrow="RCN AI Quality Gate"
      title="AI accuracy (synthetic test set)"
      subtitle="Scores the AI on fictional markups with a known answer key. The gate needs no silent misses and no false passes."
      actions={
        <AppButton component={Link} href="/quality-gate" startIcon={<Icon name="back" size={18} />}>
          Markup rounds
        </AppButton>
      }
    />
  );

  let runs: AccuracyRun[] | null = null;
  let latest: AccuracyRun | null = null;
  let aiStatus: AiStatus | null = null;
  try {
    [runs, aiStatus] = await Promise.all([listAccuracyRuns(user), getAiStatus(user)]);
    latest = runs.length ? await getAccuracyRun(user, runs[0].id) : null;
  } catch (e) {
    console.error("Quality Gate accuracy load failed", e);
  }
  return (
    <Box sx={{ minWidth: 0 }}>
      {header}
      {runs ? (
        <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
          <AiStatusNotice status={aiStatus} />
          <AccuracyPanel runs={runs} latest={latest} canRun={can(s, "qg.accuracy.run")} />
        </Box>
      ) : (
        <Alert severity="warning">
          Quality Gate engine not reachable. Try again in a minute, or ask an administrator to check the engine.
        </Alert>
      )}
    </Box>
  );
}
