import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { StateGuideList } from "@/components/designguard/StateGuides";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import type { DgStateGuideSummary } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard state guides · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function StateGuidesPage() {
  const s = await requireSession("/designguard/state-guides");
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  const user = actingUser(s);
  const status = await designguardStatus(user);
  const header = (
    <PageHeader
      title="State guides"
      subtitle="One compliance guide per state and territory, generated from that state's rules. Correct a figure on its rule page; the guide and its PDF follow."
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

  let guides: DgStateGuideSummary[] | null = null;
  try {
    guides = await engineJson<DgStateGuideSummary[]>("/api/state-guides", user);
  } catch (e) {
    console.error("DesignGuard state guides load failed", e);
  }
  return (
    <Box sx={{ minWidth: 0 }}>
      {header}
      {guides ? (
        <SectionCard title="States and territories" subtitle="Draft rules are candidates until a qualified reviewer validates them. A guide is a first-pass check, not an approval.">
          <StateGuideList guides={guides} />
        </SectionCard>
      ) : (
        <Alert severity="error">Could not load the state guides. Try again shortly.</Alert>
      )}
    </Box>
  );
}
