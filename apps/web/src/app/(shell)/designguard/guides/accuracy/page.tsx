import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import NextLink from "next/link";
import BackLink from "@/components/designguard/guides/BackLink";
import { Tag } from "@/components/designguard/StatusTag";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import KpiTile, { kpiGridSx } from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { requireSession } from "@/lib/auth/session";
import { engineJson } from "@/lib/designguard";
import { pct } from "@/lib/dgAccuracy";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import type { DgGuidesAccuracy } from "@/lib/dgTypes";

export const metadata = { title: "Guide accuracy · RDMS Modules" };
export const dynamic = "force-dynamic";

const num = { textAlign: "right !important" } as const;
const SUBTITLE =
  "How well DesignGuard read and checked each guide, measured against the reviewer's own work: the rows they confirmed and the figures they decided. No separate answer key.";

export default async function GuideAccuracyPage() {
  const s = await requireSession("/designguard/guides/accuracy");
  if (!can(s, "designguard.view")) return <NoAccess permission="designguard.view" />;

  let data: DgGuidesAccuracy | null = null;
  try {
    data = await engineJson<DgGuidesAccuracy>("/api/guides/accuracy", actingUser(s));
  } catch (e) {
    console.error("DesignGuard guide accuracy load failed", e);
  }

  return (
    <Box sx={{ minWidth: 0 }}>
      <BackLink href="/designguard/guides">Compliance guides</BackLink>
      <PageHeader eyebrow="Compliance guides" title="Guide accuracy" subtitle={SUBTITLE} />
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
        {!data ? (
          <Alert severity="error">Could not load guide accuracy. DesignGuard may be unreachable. Refresh in a minute.</Alert>
        ) : (
          <Overview data={data} />
        )}
      </Box>
    </Box>
  );
}

function Overview({ data }: { data: DgGuidesAccuracy }) {
  const t = data.total;
  const scored = data.guides.filter((g) => g.reading).sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
  const states = Object.entries(data.states).sort(([a], [b]) => a.localeCompare(b));
  return (
    <>
      <Box sx={kpiGridSx(4)}>
        <KpiTile
          label="Read correctly"
          value={pct(t.correct, t.cells)}
          hint={t.cells ? `${t.correct.toLocaleString()} of ${t.cells.toLocaleString()} values` : "No guide confirmed yet"}
          tone={t.cells && t.correct === t.cells ? "PASS" : "neutral"}
        />
        <KpiTile label="Guides scored" value={`${t.scored} of ${t.guides}`} hint="Scored once a reviewer confirms the rows" />
        <KpiTile
          label="False matches"
          value={t.false_match}
          hint="WA: said “Matches R-Codes”, reviewer corrected it"
          tone={t.false_match ? "FAIL" : t.decided ? "PASS" : "neutral"}
        />
        <KpiTile label="Differences caught" value={t.caught} hint={`WA: of ${t.decided} decided figures`} />
      </Box>

      <SectionCard title="By state" subtitle="Only WA guides are checked against a reference (the R-Codes); other states are scored on reading only.">
        <TableScroll minWidth={620} label="Accuracy by state">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr>
                <th>State</th><Box component="th" sx={num}>Guides</Box><Box component="th" sx={num}>Rows confirmed</Box>
                <Box component="th" sx={num}>Values</Box><Box component="th" sx={num}>Read correctly</Box>
                <Box component="th" sx={num}>False matches</Box>
              </tr>
            </thead>
            <tbody>
              {states.map(([st, v]) => (
                <tr key={st}>
                  <td><b>{st || "—"}</b></td>
                  <Box component="td" sx={num}>{v.guides}</Box>
                  <Box component="td" sx={num}>{v.confirmed}</Box>
                  <Box component="td" sx={num}>{v.cells.toLocaleString()}</Box>
                  <Box component="td" sx={num}>{v.cells ? pct(v.correct, v.cells) : "Not scored yet"}</Box>
                  <Box component="td" sx={num}>{st === "WA" ? v.false_match : "—"}</Box>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      </SectionCard>

      <SectionCard title="Guides scored" subtitle="Open a guide to see each value DesignGuard misread and each figure the check got wrong.">
        {scored.length === 0 ? (
          <EmptyState
            icon="info"
            title="No guide scored yet"
            body="A guide is scored when a reviewer confirms its rows against the PDF. Confirming is the answer key: every value the reviewer changes counts as misread."
          />
        ) : (
          <TableScroll minWidth={820} label="Guides scored">
            <Box component="table" sx={tableSx}>
              <thead>
                <tr>
                  <th>Guide</th><th>State</th><Box component="th" sx={num}>Read correctly</Box>
                  <Box component="th" sx={num}>Misread</Box><Box component="th" sx={num}>Rows removed</Box>
                  <Box component="th" sx={num}>Tables not read</Box><th>Check (WA)</th>
                </tr>
              </thead>
              <tbody>
                {scored.map((g) => {
                  const rd = g.reading!;
                  const ck = g.checking;
                  return (
                    <tr key={g.id}>
                      <Box component="td" sx={{ minWidth: 220 }}>
                        <Box component={NextLink} href={`/designguard/guides/${encodeURIComponent(g.id)}/accuracy`} sx={{ fontWeight: 700, color: "var(--link)" }}>
                          {g.name}
                        </Box>
                        <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>Rows confirmed by {g.rows_confirmed_by} · {g.rows_confirmed_on}</Box>
                      </Box>
                      <td>{g.state}</td>
                      <Box component="td" sx={num}>{pct(rd.correct, rd.cells)}</Box>
                      <Box component="td" sx={num}>{rd.misread}</Box>
                      <Box component="td" sx={num}>{rd.rows_removed}</Box>
                      <Box component="td" sx={num}>{rd.tables_not_read}</Box>
                      <td>
                        {!ck ? "—" : ck.false_match ? (
                          <Tag tone="fail">{ck.false_match} false match{ck.false_match > 1 ? "es" : ""}</Tag>
                        ) : ck.agreed + ck.caught + ck.variation ? (
                          <Tag tone="pass">No false match</Tag>
                        ) : (
                          <Tag tone="neutral">Not decided yet</Tag>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>
    </>
  );
}
