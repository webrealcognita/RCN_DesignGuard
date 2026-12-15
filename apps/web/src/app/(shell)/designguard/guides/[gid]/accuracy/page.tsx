import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import NextLink from "next/link";
import BackLink from "@/components/designguard/guides/BackLink";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import KpiTile, { kpiGridSx } from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { requireSession } from "@/lib/auth/session";
import { EngineError, engineJson } from "@/lib/designguard";
import { pct } from "@/lib/dgAccuracy";
import { keyLabel, unitSuffix } from "@/lib/dgGuides";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import type { DgGuideAccuracy } from "@/lib/dgTypes";

export const metadata = { title: "Guide accuracy · RDMS Modules" };
export const dynamic = "force-dynamic";

const rowName = (r: { item: string | null; sub: string | null }) => [r.item, r.sub].filter(Boolean).join(" · ") || "—";
const blank = (v: string | null) => (v && v.trim() ? v : <Box component="span" sx={{ color: "var(--muted)" }}>(blank)</Box>);

export default async function GuideAccuracyDetail({ params }: { params: { gid: string } }) {
  const s = await requireSession(`/designguard/guides/${params.gid}/accuracy`);
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  let a: DgGuideAccuracy | null = null;
  let error: string | null = null;
  try {
    a = await engineJson<DgGuideAccuracy>(`/api/guides/${encodeURIComponent(params.gid)}/accuracy`, actingUser(s));
  } catch (e) {
    console.error("DesignGuard guide accuracy load failed", e);
    error = e instanceof EngineError && e.status === 404
      ? "This guide was not found. It may have been deleted."
      : "Could not load this guide's accuracy. DesignGuard may be unreachable. Refresh in a minute.";
  }
  const guideHref = `/designguard/guides/${encodeURIComponent(params.gid)}`;

  return (
    <Box sx={{ minWidth: 0 }}>
      <BackLink href="/designguard/guides/accuracy">Guide accuracy</BackLink>
      <PageHeader
        eyebrow="Guide accuracy"
        title={a?.name ?? "Guide"}
        subtitle={a?.rows_confirmed_by ? `${a.state} · rows confirmed by ${a.rows_confirmed_by} on ${a.rows_confirmed_on}` : a?.state}
        actions={<AppButton component={NextLink} href={guideHref}>Open guide</AppButton>}
      />
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
        {error && <Alert severity="error">{error}</Alert>}
        {a && !a.reading && (
          <EmptyState
            icon="info"
            title="Not scored yet"
            body="This guide is scored once a reviewer confirms its rows against the PDF. Every value they change counts as misread."
            action={<AppButton component={NextLink} href={`${guideHref}?tab=rows`}>Confirm rows</AppButton>}
          />
        )}
        {a?.reading && <Detail a={a} />}
      </Box>
    </Box>
  );
}

function Detail({ a }: { a: DgGuideAccuracy }) {
  const rd = a.reading!;
  const ck = a.checking;
  return (
    <>
      <Box sx={kpiGridSx(ck ? 4 : 3)}>
        <KpiTile label="Read correctly" value={pct(rd.correct, rd.cells)} hint={`${rd.correct} of ${rd.cells} values`}
          tone={rd.correct === rd.cells ? "PASS" : "neutral"} />
        <KpiTile label="Rows removed" value={rd.rows_removed.length} hint={`Read as figure rows; ${rd.rows_read} rows read`} />
        <KpiTile label="Tables not read" value={rd.tables_not_read} hint="Missed rows can't be counted; these tables were skipped"
          tone={rd.tables_not_read ? "VERIFY" : "neutral"} />
        {ck && (
          <KpiTile label="False matches" value={ck.false_match} hint={`${ck.caught} differences caught · ${ck.undecided} undecided`}
            tone={ck.false_match ? "FAIL" : ck.agreed + ck.caught + ck.variation ? "PASS" : "neutral"} />
        )}
      </Box>
      {rd.reread && (
        <Alert severity="info">
          This guide was confirmed before DesignGuard kept its first reading, so its stored PDF was read again with today&apos;s reader.
        </Alert>
      )}

      {ck && (
        <SectionCard
          title="False matches"
          subtitle="DesignGuard said the figure matches the R-Codes; the reviewer corrected it. This is the error that matters most."
        >
          {ck.false_matches.length === 0 ? (
            <Box sx={{ color: "var(--muted)" }}>None. Every figure DesignGuard called a match was accepted, or is still undecided.</Box>
          ) : (
            <TableScroll minWidth={700} label="False matches">
              <Box component="table" sx={tableSx}>
                <thead><tr><th>Item</th><th>Code</th><th>Guide</th><th>R-Codes</th><th>Corrected to</th><th>By</th></tr></thead>
                <tbody>
                  {ck.false_matches.map((f) => (
                    <tr key={`${f.row_id}-${f.code}`}>
                      <td>{rowName(f)}</td><td>{f.code}</td>
                      <td>{f.guide ?? "—"}{f.guide != null && unitSuffix(f.unit ?? "")}</td>
                      <td>{f.rcodes ?? "—"}{f.rcodes != null && unitSuffix(f.unit ?? "")}</td>
                      <td><b>{f.corrected}</b></td><td>{f.by}</td>
                    </tr>
                  ))}
                </tbody>
              </Box>
            </TableScroll>
          )}
        </SectionCard>
      )}

      <SectionCard title="Values misread" subtitle="What DesignGuard read from the PDF, and what the reviewer confirmed.">
        {rd.misread.length === 0 ? (
          <Box sx={{ color: "var(--muted)" }}>None. Every value DesignGuard read was confirmed as read.</Box>
        ) : (
          <TableScroll minWidth={640} label="Values misread">
            <Box component="table" sx={tableSx}>
              <thead><tr><th>Item</th><th>Code</th><th>DesignGuard read</th><th>Reviewer confirmed</th></tr></thead>
              <tbody>
                {rd.misread.map((m) => (
                  <tr key={`${m.row_id}-${m.code}`}>
                    <td>{rowName(m)}</td><td>{m.code}</td><td>{blank(m.read)}</td><td><b>{blank(m.confirmed)}</b></td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>

      {(rd.rows_removed.length > 0 || rd.figures_relinked.length > 0) && (
        <SectionCard title="Rows the reviewer changed" subtitle="Rows removed as not figure rows, and rows linked to a different R-Codes figure.">
          <TableScroll minWidth={600} label="Rows the reviewer changed">
            <Box component="table" sx={tableSx}>
              <thead><tr><th>Row</th><th>Change</th></tr></thead>
              <tbody>
                {rd.rows_removed.map((r) => (
                  <tr key={`rm-${r.row_id}`}><td>{rowName(r)}</td><td>Removed</td></tr>
                ))}
                {rd.figures_relinked.map((r) => (
                  <tr key={`rl-${r.row_id}`}>
                    <td>{rowName(r)}</td>
                    <td>R-Codes figure: {r.read ? keyLabel(r.read) : "none"} → <b>{r.confirmed ? keyLabel(r.confirmed) : "none"}</b></td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        </SectionCard>
      )}
    </>
  );
}
