import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import SourcesRegister from "@/components/designguard/SourcesRegister";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import type { DgMeta, DgSource, DgSourceWatch } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard sources · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const s = await requireSession("/designguard/sources");
  if (!can(s, "designguard.library.view")) return <NoAccess permission="designguard.library.view" />;

  const user = actingUser(s);
  const status = await designguardStatus(user);
  const header = (
    <PageHeader
      title="Source register"
      subtitle="The official documents DesignGuard's rules come from, with their edition and whether each is still current."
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

  let data: { sources: DgSource[]; meta: DgMeta; watch: DgSourceWatch | null } | null = null;
  try {
    const [sources, meta, watch] = await Promise.all([
      engineJson<DgSource[]>("/api/sources", user),
      engineJson<DgMeta>("/api/meta", user),
      engineJson<DgSourceWatch>("/api/source-watch", user).catch(() => null),
    ]);
    data = { sources, meta, watch };
  } catch (e) {
    console.error("DesignGuard source register load failed", e);
  }
  return (
    <Box sx={{ minWidth: 0 }}>
      {header}
      {data ? (
        <SourcesRegister sources={data.sources} meta={data.meta} watch={data.watch} canEdit={can(s, "designguard.rules.edit")} canValidate={can(s, "designguard.rules.validate")} />
      ) : (
        <Alert severity="error">Could not load the source register. Try again shortly.</Alert>
      )}
    </Box>
  );
}
