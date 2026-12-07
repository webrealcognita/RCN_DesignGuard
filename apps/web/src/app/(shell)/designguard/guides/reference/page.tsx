import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import BackLink from "@/components/designguard/guides/BackLink";
import ReferenceTable from "@/components/designguard/guides/ReferenceTable";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import type { DgReference } from "@/lib/dgTypes";

export const metadata = { title: "R-Codes reference · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function ReferencePage() {
  const s = await requireSession("/designguard/guides/reference");
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  let ref: DgReference | null = null;
  try {
    ref = await engineJson<DgReference>("/api/reference/wa-rcodes", actingUser(s));
  } catch (e) {
    console.error("DesignGuard reference load failed", e);
  }

  return (
    <Box sx={{ minWidth: 0 }}>
      <BackLink href="/designguard/guides">Compliance guides</BackLink>
      {!ref ? (
        <>
          <PageHeader eyebrow="WA compliance" title="R-Codes reference" />
          <Alert severity="error">Could not load the reference values. DesignGuard may be unreachable. Refresh in a minute.</Alert>
        </>
      ) : (
        <>
          <PageHeader
            eyebrow="WA compliance"
            title={ref.library.name}
            subtitle={`${ref.library.edition}. Values entered from the published R-Codes; a named reviewer verifies them once before any guide can be decided.`}
          />
          {(ref.library.links.length > 0 || ref.library.notes) && (
            <Box sx={{ mb: 3, fontSize: 14, color: "var(--muted)", lineHeight: 1.7 }}>
              {ref.library.links.map((l, i) => (
                <span key={l.url}>
                  {i > 0 && " · "}
                  <Box component="a" href={l.url} target="_blank" rel="noopener noreferrer" sx={{ color: "var(--link)" }}>{l.label || l.url}</Box>
                </span>
              ))}
              {ref.library.notes && <Box>{ref.library.notes}</Box>}
            </Box>
          )}
          <ReferenceTable reference={ref} canVerify={can(s, "designguard.guide.verify")} userName={s.name} />
        </>
      )}
    </Box>
  );
}
