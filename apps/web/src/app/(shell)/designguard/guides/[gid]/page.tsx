import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import BackLink from "@/components/designguard/guides/BackLink";
import GuideView, { type GuideTab } from "@/components/designguard/guides/GuideView";
import NoAccess from "@/components/NoAccess";
import { requireSession } from "@/lib/auth/session";
import { EngineError, engineJson } from "@/lib/designguard";
import { comparesWithReference } from "@/lib/dgGuides";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import type { DgGuide, DgMeta, DgReference } from "@/lib/dgTypes";

export const metadata = { title: "Compliance guide · RDMS Modules" };
export const dynamic = "force-dynamic";

const TABS: GuideTab[] = ["rows", "results", "publish"];

export default async function GuidePage({ params, searchParams }: { params: { gid: string }; searchParams: { tab?: string } }) {
  const s = await requireSession(`/designguard/guides/${params.gid}`);
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;
  const user = actingUser(s);

  let error: string | null = null;
  let data: { g: DgGuide; ref: DgReference; states: Record<string, string> } | null = null;
  try {
    const [g, ref, meta] = await Promise.all([
      engineJson<DgGuide>(`/api/guides/${encodeURIComponent(params.gid)}`, user),
      engineJson<DgReference>("/api/reference/wa-rcodes", user),
      engineJson<DgMeta>("/api/meta", user),
    ]);
    data = { g, ref, states: meta.states };
  } catch (e) {
    console.error("DesignGuard guide load failed", e);
    error = e instanceof EngineError && e.status === 404
      ? "This guide was not found. It may have been deleted."
      : "Could not load this guide. DesignGuard may be unreachable. Refresh in a minute.";
  }

  const tab = TABS.find((t) => t === searchParams.tab);
  return (
    <Box sx={{ minWidth: 0 }}>
      <BackLink href="/designguard/guides">Compliance guides</BackLink>
      {!data ? (
        <Alert severity="error">{error}</Alert>
      ) : (
        <GuideView
          g={data.g}
          states={data.states}
          keys={Array.from(new Set(data.ref.items.map((i) => i.key)))}
          refVerified={data.ref.verified || !comparesWithReference(data.g)}
          canVerify={can(s, "designguard.guide.verify")}
          canPublish={can(s, "designguard.guide.publish")}
          canViewLibrary={can(s, "designguard.library.view")}
          userName={s.name}
          initialTab={tab ?? (data.g.rows.some((r) => Object.keys(r.results ?? {}).length) ? "results" : "rows")}
        />
      )}
    </Box>
  );
}
