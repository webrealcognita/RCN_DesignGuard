import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import AccuracyReport from "@/components/designguard/AccuracyReport";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import type { DgGateRun } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard accuracy · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function AccuracyPage() {
  const s = await requireSession("/designguard/accuracy");
  if (!can(s, "designguard.library.view")) return <NoAccess permission="designguard.library.view" />;

  const user = actingUser(s);
  const status = await designguardStatus(user);
  const header = (
    <PageHeader
      title="Accuracy (Gate 2)"
      subtitle="Runs the fictional test set against the current rules. The gate needs zero false passes."
    />
  );
  if (!status.ok) {
    return (
      <Box>
        {header}
        <EngineStatusAlert status={status} />
      </Box>
    );
  }

  let data: { runs: DgGateRun[]; latest: DgGateRun | null } | null = null;
  try {
    const runs = await engineJson<DgGateRun[]>("/api/accuracy/runs", user);
    const latest = runs.length ? await engineJson<DgGateRun>(`/api/accuracy/runs/${runs[0].id}`, user) : null;
    data = { runs, latest };
  } catch (e) {
    console.error("DesignGuard accuracy load failed", e);
  }
  return (
    <Box sx={{ minWidth: 0 }}>
      {header}
      {data ? <AccuracyReport runs={data.runs} latest={data.latest} canRun={can(s, "designguard.accuracy.run")} /> : <Alert severity="error">Could not load the accuracy runs. Try again shortly.</Alert>}
    </Box>
  );
}
