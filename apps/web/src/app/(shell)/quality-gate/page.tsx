import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import AiStatusNotice from "@/components/qualitygate/AiStatusNotice";
import GateSteps from "@/components/qualitygate/GateSteps";
import PipelineBoard from "@/components/qualitygate/PipelineBoard";
import QgStatusTag from "@/components/qualitygate/QgStatusTag";
import RdmsSyncCard from "@/components/qualitygate/RdmsSyncCard";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { getAiStatus, getMetrics, getRdmsStatus, listRounds } from "@/lib/qg";
import { ago, hours } from "@/lib/qgFormat";
import { roundLabel } from "@/lib/qgSteps";
import type { AiStatus, QgMetrics, RdmsStatus, RoundSummary } from "@/lib/qgTypes";

export const metadata = { title: "Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function QualityGatePage() {
  const s = await requireSession("/quality-gate");
  if (!can(s, "qg.view")) return <NoAccess permission="qg.view" />;
  const user = actingUser(s);
  const canIntake = can(s, "qg.intake");

  const header = (
    <PageHeader
      eyebrow="RCN AI Quality Gate"
      title="Markup rounds"
      subtitle="Client redlines to signed-off drawings, with every gate on record."
      actions={
        <>
          <AppButton component={Link} href="/quality-gate/accuracy" startIcon={<Icon name="shieldCheck" size={18} />}>
            AI accuracy
          </AppButton>
          <AppButton component={Link} href="/quality-gate/knowledge" startIcon={<Icon name="rules" size={18} />}>
            Knowledge base
          </AppButton>
          <AppButton component={Link} href="/quality-gate/measures" startIcon={<Icon name="report" size={18} />}>
            Pilot measures
          </AppButton>
          {canIntake && (
            <AppButton variant="primary" component={Link} href="/quality-gate/new" startIcon={<Icon name="upload" size={18} />}>
              New markup round
            </AppButton>
          )}
        </>
      }
    />
  );

  let rounds: RoundSummary[] | null = null;
  let metrics: QgMetrics | null = null;
  let aiStatus: AiStatus | null = null;
  let rdms: RdmsStatus | null = null;
  try {
    [rounds, metrics, aiStatus, rdms] = await Promise.all([listRounds(user), getMetrics(user), getAiStatus(user), getRdmsStatus(user)]);
  } catch (e) {
    console.error("Quality Gate home load failed", e);
  }
  if (!rounds || !metrics) {
    return (
      <Box>
        {header}
        <Alert severity="warning">
          Quality Gate engine not reachable. Try again in a minute, or ask an administrator to check the engine.
        </Alert>
      </Box>
    );
  }

  const open = rounds.filter((r) => r.status !== "CLOSED");
  const closed = rounds
    .filter((r) => r.status === "CLOSED")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 6);

  return (
    <Box>
      {header}
      <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
        <Box component="section" aria-label="Totals" sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))" }}>
          <KpiTile label="Open rounds" value={metrics.active} hint={`${metrics.closed_30d} closed in the last 30 days`} />
          <KpiTile label="Awaiting client" value={metrics.awaiting_client} hint="Change lists out for approval" tone="VERIFY" />
          <KpiTile label="In drafting" value={metrics.drafting} hint="Approved and being drafted" />
          <KpiTile label="Awaiting sign-off" value={metrics.awaiting_signoff} hint="Team Leader or QA/QC to decide" tone="REVIEW" />
          <KpiTile label="Time captured" value={hours(metrics.minutes_captured)} hint="Drafting time queued for RDMS" />
        </Box>

        <SectionCard
          title="Pipeline"
          subtitle="Every open round, by the stage it waits in. Open a card to work on it."
        >
          {open.length === 0 ? (
            <EmptyState
              icon="layers"
              title="No open markup rounds"
              body={canIntake
                ? "Start a round when a client sends redlines: upload their markups and the gate takes it from intake to sign-off."
                : "Rounds appear here once intake has logged the client's markups."}
              action={canIntake && (
                <AppButton variant="primary" component={Link} href="/quality-gate/new" startIcon={<Icon name="upload" size={18} />}>
                  New markup round
                </AppButton>
              )}
            />
          ) : (
            <PipelineBoard rounds={open} />
          )}
        </SectionCard>

        <Box sx={{ display: "grid", gap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 3fr) minmax(0, 2fr)" } }}>
          <SectionCard title="How the gate works" subtitle="Seven gates. A round only moves on when its gate is met, and each step is recorded.">
            <GateSteps />
          </SectionCard>
          <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
            <SectionCard title="Recently closed">
              {closed.length === 0 ? (
                <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No closed rounds yet.</Box>
              ) : (
                <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 0.5 }}>
                  {closed.map((r) => (
                    <Box component="li" key={r.id} sx={{ minWidth: 0 }}>
                      <Box
                        component={Link}
                        href={`/quality-gate/rounds/${r.id}`}
                        sx={{
                          display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: 1.5, px: 1.25, py: 1,
                          mx: -1.25, borderRadius: "10px", textDecoration: "none", color: "inherit",
                          "&:hover": { bgcolor: "var(--subtle)" },
                        }}
                      >
                        <Box sx={{ minWidth: 0 }}>
                          <Box sx={{ fontSize: 13.5, fontWeight: 700, color: "var(--heading)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {r.job_name}
                          </Box>
                          <Box sx={{ fontSize: 12, color: "var(--muted)", fontFamily: "var(--mono)" }}>{roundLabel(r)}</Box>
                        </Box>
                        <Box sx={{ display: "grid", justifyItems: "end", gap: 0.5 }}>
                          <QgStatusTag status={r.status} size="small" />
                          <Box sx={{ fontSize: 11.5, color: "var(--muted)" }}>{ago(r.updated_at)}</Box>
                        </Box>
                      </Box>
                    </Box>
                  ))}
                </Box>
              )}
            </SectionCard>
            <RdmsSyncCard initial={rdms} canLead={can(s, "qg.lead")} />
            <AiStatusNotice status={aiStatus} />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
