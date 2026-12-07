import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import NextLink from "next/link";
import { GuidesHeader } from "@/components/designguard/guides/GuideUpload";
import GuidesTable from "@/components/designguard/guides/GuidesTable";
import { Tag } from "@/components/designguard/StatusTag";
import NoAccess from "@/components/NoAccess";
import AppButton from "@/components/ui/AppButton";
import { cardSx, CARD_PAD } from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import type { DgGuideSummary, DgMeta, DgReference } from "@/lib/dgTypes";

export const metadata = { title: "Compliance guides · RDMS Modules" };
export const dynamic = "force-dynamic";

const STEPS = [
  ["1 · DesignGuard checks", "Each figure is compared with the R-Codes table for its density code."],
  ["2 · Results", "Matches, differs, source needed or needs judgement, with table and page."],
  ["3 · Human verification", "A named reviewer accepts or corrects each figure, then publishes."],
];

export default async function GuidesPage() {
  const s = await requireSession("/designguard/guides");
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;
  const user = actingUser(s);

  let data: { guides: DgGuideSummary[]; ref: DgReference; states: Record<string, string> } | null = null;
  try {
    const [guides, ref, meta] = await Promise.all([
      engineJson<DgGuideSummary[]>("/api/guides", user),
      engineJson<DgReference>("/api/reference/wa-rcodes", user),
      engineJson<DgMeta>("/api/meta", user),
    ]);
    data = { guides, ref, states: meta.states };
  } catch (e) {
    console.error("DesignGuard guides load failed", e);
  }

  const canUpload = can(s, "designguard.guide.verify");
  if (!data) {
    return (
      <Box>
        <GuidesHeader canUpload={false} states={{}} />
        <Alert severity="error">
          Could not load the compliance guides. DesignGuard may be starting or unreachable. Refresh in a minute, or ask an administrator if it keeps happening.
        </Alert>
      </Box>
    );
  }
  const { guides, ref, states } = data;
  const lib = ref.library;

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Box>
        <GuidesHeader canUpload={canUpload} states={states} />
      </Box>

      <Box
        component="ol"
        sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" } }}
      >
        {STEPS.map(([t, b]) => (
          <Box component="li" key={t} sx={{ ...cardSx, p: 2.5 }}>
            <Box sx={{ fontSize: 15, fontWeight: 800, color: "var(--heading)" }}>{t}</Box>
            <Box sx={{ mt: 0.5, fontSize: 13.5, lineHeight: 1.5, color: "var(--muted)" }}>{b}</Box>
          </Box>
        ))}
      </Box>

      <Box component="section" aria-label="R-Codes reference" sx={{ ...cardSx, p: CARD_PAD, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
        <Box sx={{ minWidth: 0, flex: "1 1 320px" }}>
          <Box component="h2" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>{lib.name}</Box>
          <Box sx={{ mt: 0.5, fontSize: 13.5, color: "var(--muted)", lineHeight: 1.5 }}>{lib.edition}</Box>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
          {ref.verified ? (
            <Tag tone="pass">Verified by {lib.verified_by} · {lib.verified_on}</Tag>
          ) : (
            <Tag tone="verify">Not verified</Tag>
          )}
          <AppButton component={NextLink} href="/designguard/guides/reference">View reference values</AppButton>
        </Box>
      </Box>

      <GuidesTable guides={guides} />
    </Box>
  );
}
