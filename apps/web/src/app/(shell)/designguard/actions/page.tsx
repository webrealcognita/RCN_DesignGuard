import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import ActionsBoard, { type BoardAction } from "@/components/designguard/ActionsBoard";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import type { DgAction, DgProjectRow } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard actions · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function ActionsPage() {
  const s = await requireSession("/designguard/actions");
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  const user = actingUser(s);
  const status = await designguardStatus(user);
  const header = (
    <PageHeader title="Tracked actions" subtitle="Corrective actions raised from findings. A reviewer signs each one off before it closes." />
  );
  if (!status.ok) {
    return (
      <Box>
        {header}
        <EngineStatusAlert status={status} />
      </Box>
    );
  }

  let actions: BoardAction[] | null = null;
  try {
    const [list, projects] = await Promise.all([
      engineJson<DgAction[]>("/api/actions", user),
      engineJson<DgProjectRow[]>("/api/projects", user),
    ]);
    // Standalone projects (no job) belong to the engine's own UI, not to the platform.
    const jobs = new Map(projects.filter((p) => p.job_ref).map((p) => [p.id, p.job_ref as string]));
    actions = list
      .filter((a) => a.project_id && jobs.has(a.project_id))
      .map((a) => ({ ...a, job_ref: jobs.get(a.project_id as string) as string }));
  } catch (e) {
    console.error("DesignGuard actions load failed", e);
  }

  return (
    <Box>
      {header}
      {actions ? (
        <ActionsBoard initial={actions} canAssess={can(s, "designguard.assess")} canSignoff={can(s, "designguard.action.signoff")} />
      ) : (
        <Alert severity="error">Could not load the tracked actions. Try again shortly.</Alert>
      )}
    </Box>
  );
}
