import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import KbList from "@/components/qualitygate/KbList";
import RulePacksCard from "@/components/qualitygate/RulePacksCard";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { listKb, listRulePacks } from "@/lib/qg";
import type { KbEntry, RulePack } from "@/lib/qgTypes";

export const metadata = { title: "Knowledge base · Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function KnowledgePage() {
  const s = await requireSession("/quality-gate/knowledge");
  if (!can(s, "qg.view")) return <NoAccess permission="qg.view" />;
  const user = actingUser(s);

  let entries: KbEntry[] | null = null;
  let packs: RulePack[] | null = null;
  try {
    [entries, packs] = await Promise.all([listKb(user), listRulePacks(user)]);
  } catch (e) {
    console.error("Quality Gate knowledge load failed", e);
  }
  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader
        eyebrow="RCN AI Quality Gate"
        title="Knowledge base"
        subtitle="Client standards, regional requirements, procedures and past errors. The AI reads reviewed entries as reference only."
        actions={
          <>
            <AppButton component={Link} href="/quality-gate" startIcon={<Icon name="back" size={18} />}>
              Markup rounds
            </AppButton>
            {can(s, "qg.kb.edit") && (
              <AppButton variant="primary" component={Link} href="/quality-gate/knowledge/new" startIcon={<Icon name="rules" size={18} />}>
                New entry
              </AppButton>
            )}
          </>
        }
      />
      {entries ? (
        <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
          <KbList entries={entries} />
          <RulePacksCard packs={packs} />
        </Box>
      ) : (
        <Alert severity="warning">
          Quality Gate engine not reachable. Try again in a minute, or ask an administrator to check the engine.
        </Alert>
      )}
    </Box>
  );
}
