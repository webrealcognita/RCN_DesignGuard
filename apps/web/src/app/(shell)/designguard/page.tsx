import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import EngineStatusAlert from "@/components/EngineStatusAlert";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import GradingLegend from "@/components/designguard/GradingLegend";
import RecentAssessments from "@/components/designguard/RecentAssessments";
import Icon from "@/components/ui/Icon";
import KpiTile, { kpiGridSx } from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import { homeTotals } from "@/lib/dgHome";
import { formatStamp } from "@/lib/dgFormat";
import type { DgAction, DgActivity, DgProjectRow } from "@/lib/dgTypes";
import { actingUser, designguardStatus } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard · RDMS Modules" };
export const dynamic = "force-dynamic";

type Data = { projects: DgProjectRow[]; actions: DgAction[]; activity: DgActivity[] };

export default async function DesignGuardPage() {
  const s = await requireSession("/designguard");
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  const user = actingUser(s);
  const status = await designguardStatus(user);
  const header = (
    <PageHeader
      title="Compliance overview"
      subtitle="Drawings checked against layered national → state → council → estate → client rules."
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

  let data: Data | null = null;
  try {
    const [projects, actions, activity] = await Promise.all([
      engineJson<DgProjectRow[]>("/api/projects", user),
      engineJson<DgAction[]>("/api/actions", user),
      engineJson<DgActivity[]>("/api/activity?limit=8", user),
    ]);
    // Standalone projects (no job) belong to the engine's own UI, not to the platform.
    const jobProjects = projects.filter((p) => p.job_ref);
    const ids = new Set(jobProjects.map((p) => p.id));
    data = {
      projects: jobProjects,
      actions: actions.filter((a) => a.project_id && ids.has(a.project_id)),
      activity: activity.filter((e) => !e.project_id || e.job_ref),
    };
  } catch (e) {
    console.error("DesignGuard overview load failed", e);
  }
  if (!data) {
    return (
      <Box>
        {header}
        <Alert severity="error">Could not load the overview. Try again shortly.</Alert>
      </Box>
    );
  }

  const t = homeTotals(data.projects, data.actions);
  const recent = data.projects
    .filter((p) => p.outcome !== null)
    .sort((a, b) => (b.assessed_at ?? b.created ?? "").localeCompare(a.assessed_at ?? a.created ?? ""));

  return (
    <Box>
      {header}
      <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
        <Box component="section" aria-label="Totals" sx={kpiGridSx(5)}>
          <KpiTile label="Jobs assessed" value={t.assessed} hint={`${t.notAssessed} not assessed yet`} />
          <KpiTile label="FAIL" value={t.fail} hint="Breaches of validated rules" tone="FAIL" />
          <KpiTile label="VERIFY" value={t.verify} hint="Missing or conflicting evidence" tone="VERIFY" />
          <KpiTile label="REVIEW" value={t.review} hint="Draft-rule breaches for a reviewer" tone="REVIEW" />
          <KpiTile label="Open actions" value={t.openActions} hint="Tracked actions not yet closed" />
        </Box>
        <Box sx={{ display: "grid", gap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", xl: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
          <RecentAssessments rows={recent} />
          <Box
            sx={{
              display: "grid", gap: 3, minWidth: 0, alignItems: "start",
              gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", xl: "minmax(0, 1fr)" },
            }}
          >
            <SectionCard title="Recent activity">
              {data.activity.length === 0 ? (
                <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No activity yet.</Box>
              ) : (
                <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.75 }}>
                  {data.activity.map((a, i) => (
                    <Box component="li" key={`${a.ts}-${i}`} sx={{ display: "grid", gap: 0.25, minWidth: 0 }}>
                      {/* Two lines each, so the column stays level with its neighbours; the full entry shows on hover. */}
                      <Box
                        title={`${a.actor} ${a.text}`}
                        sx={{
                          fontSize: 13.5, lineHeight: 1.45, color: "var(--text)", overflowWrap: "anywhere",
                          display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden",
                        }}
                      >
                        <Box component="span" sx={{ fontWeight: 700, color: "var(--heading)" }}>{a.actor}</Box> {a.text}
                      </Box>
                      <Box sx={{ fontSize: 12, color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>{formatStamp(a.ts)}</Box>
                    </Box>
                  ))}
                </Box>
              )}
            </SectionCard>
            <GradingLegend />
            <SectionCard title="On the roadmap">
              <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
                <Box sx={{ width: 36, height: 36, borderRadius: "10px", display: "grid", placeItems: "center", flex: "none", color: "var(--link)", bgcolor: "color-mix(in srgb, var(--link) 10%, transparent)" }}>
                  <Icon name="layers" size={20} />
                </Box>
                <Box sx={{ fontSize: 14, lineHeight: 1.5, color: "var(--text)" }}>
                  AI-assisted guideline reading — next stage, needs the AI gateway
                </Box>
              </Box>
            </SectionCard>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
