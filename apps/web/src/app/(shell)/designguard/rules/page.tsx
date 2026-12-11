import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import RuleLibrary from "@/components/designguard/RuleLibrary";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import type { DgLibraryRule, DgMeta, DgSource } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard rule library · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const s = await requireSession("/designguard/rules");
  if (!can(s, "designguard.library.view")) return <NoAccess permission="designguard.library.view" />;

  const user = actingUser(s);
  const status = await designguardStatus(user);
  const header = (
    <PageHeader title="Rule library" subtitle="Every rule the engine can apply, with its source, edition, last check and whether a reviewer has validated it." />
  );
  if (!status.ok) {
    return (
      <Box>
        {header}
        <EngineStatusAlert status={status} />
      </Box>
    );
  }

  let data: { rules: DgLibraryRule[]; meta: DgMeta; sources: DgSource[] } | null = null;
  try {
    const [rules, meta, sources] = await Promise.all([
      engineJson<DgLibraryRule[]>("/api/rules", user), engineJson<DgMeta>("/api/meta", user), engineJson<DgSource[]>("/api/sources", user),
    ]);
    data = { rules, meta, sources };
  } catch (e) {
    console.error("DesignGuard rule library load failed", e);
  }
  return (
    <Box>
      {header}
      {data ? <RuleLibrary rules={data.rules} meta={data.meta} sources={data.sources} canEdit={can(s, "designguard.rules.edit")} /> : <Alert severity="error">Could not load the rule library. Try again shortly.</Alert>}
    </Box>
  );
}
