import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { notFound } from "next/navigation";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { countsLine, PdfButton, StateGuideRules } from "@/components/designguard/StateGuides";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import { isStateCode } from "@/lib/dgStateGuides";
import type { DgStateGuide } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { state: string } }) {
  return { title: `${params.state.toUpperCase()} state guide · RDMS Modules` };
}

export default async function StateGuidePage({ params }: { params: { state: string } }) {
  const state = params.state.toUpperCase();
  if (!isStateCode(state)) notFound();
  const s = await requireSession(`/designguard/state-guides/${state}`);
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  const user = actingUser(s);
  const status = await designguardStatus(user);
  if (!status.ok) {
    return (
      <Box>
        <PageHeader title={`${state} state guide`} />
        <EngineStatusAlert status={status} />
      </Box>
    );
  }

  let g: DgStateGuide | null = null;
  try {
    g = await engineJson<DgStateGuide>(`/api/state-guides/${state}`, user);
  } catch (e) {
    console.error("DesignGuard state guide load failed", e);
  }
  if (!g) {
    return (
      <Box>
        <PageHeader title={`${state} state guide`} />
        <Alert severity="error">Could not load this state guide. Try again shortly.</Alert>
      </Box>
    );
  }
  const lib = g.library;
  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader
        eyebrow="State guide"
        title={`${g.name} compliance guide`}
        subtitle={
          lib
            ? `Generated from ${lib.name ?? lib.id}${lib.version ? `, version ${lib.version}` : ""}. To correct a figure, open the rule and propose a change; a different person validates it.`
            : "No rule library for this state yet. Rules are added from the official documents, then reviewed."
        }
        actions={<PdfButton state={g.state} />}
      />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, gap: 2, mb: 3 }}>
        <KpiTile label="State rules" value={g.counts.rules} />
        <KpiTile label="Validated" value={g.counts.validated} tone="PASS" />
        <KpiTile label="Draft" value={g.counts.draft} />
        <KpiTile label="To re-verify" value={g.counts.stale} tone={g.counts.stale ? "VERIFY" : "neutral"} />
      </Box>
      <SectionCard title={`${g.name} rules`} subtitle={countsLine(g.counts)} sx={{ mb: 3 }}>
        <StateGuideRules rules={g.rules} linkRules={can(s, "designguard.library.view")} empty="No rules are configured for this state yet. They are added from the official documents, then reviewed." />
      </SectionCard>
      <SectionCard title="National rules (NCC)" subtitle="Apply in every state; check the state's NCC variations.">
        <StateGuideRules rules={g.national} linkRules={can(s, "designguard.library.view")} empty="No national rules are configured." />
      </SectionCard>
    </Box>
  );
}
