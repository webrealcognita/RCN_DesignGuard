import Box from "@mui/material/Box";
import NextLink from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import AppButton from "@/components/ui/AppButton";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import type { DgStateGuideCounts, DgStateGuideRule, DgStateGuideSummary } from "@/lib/dgTypes";
import { ruleHref, stateGuideHref, stateGuidePdfUrl } from "@/lib/dgStateGuides";
import { Tag } from "./StatusTag";

const link = { color: "inherit", textDecoration: "none", "&:hover": { textDecoration: "underline", color: "var(--link)" } } as const;
const muted = { fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" } as const;
const mono = { fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" } as const;

export const countsLine = (c: DgStateGuideCounts) =>
  c.rules === 0 ? "No rules yet" : `${c.rules} rules · ${c.validated} validated · ${c.draft} draft${c.stale ? ` · ${c.stale} to re-verify` : ""}`;

export function PdfButton({ state, size = "medium" }: { state: string; size?: "small" | "medium" }) {
  return (
    <AppButton size={size} component="a" href={stateGuidePdfUrl(state)} startIcon={<Icon name="download" size={size === "small" ? 14 : 16} />}>
      Download PDF
    </AppButton>
  );
}

/** The eight states and territories, each with its rule counts and PDF. */
export function StateGuideList({ guides }: { guides: DgStateGuideSummary[] }) {
  return (
    <TableScroll minWidth={720} label="State guides">
      <Box component="table" sx={tableSx}>
        <thead>
          <tr>
            <th>State</th>
            <th>Rule library</th>
            <th>Rules</th>
            <th style={{ width: 1 }} />
          </tr>
        </thead>
        <tbody>
          {guides.map((g) => (
            <tr key={g.state} data-state={g.state}>
              <td>
                <Box sx={mono}>{g.state}</Box>
                <Box component={NextLink} href={stateGuideHref(g.state)} sx={{ ...link, fontWeight: 600, color: "var(--heading)" }}>{g.name}</Box>
              </td>
              <td>
                {g.library ? (
                  <>
                    <Box>{g.library.name ?? g.library.id}</Box>
                    <Box sx={muted}>{[g.library.version && `version ${g.library.version}`, g.library.status].filter(Boolean).join(" · ")}</Box>
                  </>
                ) : (
                  <Box sx={muted}>No rule library yet</Box>
                )}
              </td>
              <td>{countsLine(g.counts)}</td>
              <td><PdfButton state={g.state} size="small" /></td>
            </tr>
          ))}
        </tbody>
      </Box>
    </TableScroll>
  );
}

function StatusCell({ r }: { r: DgStateGuideRule }) {
  return (
    <>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        {r.status === "validated" ? <Tag tone="pass">Validated</Tag> : r.status === "stale" ? <Tag tone="verify">Re-verify</Tag> : <Tag tone="neutral">Draft</Tag>}
        {r.open_version && <Tag tone="review">Change pending</Tag>}
      </Box>
      <Box sx={{ ...muted, mt: 0.5 }}>{r.status_text}</Box>
    </>
  );
}

function Requirement({ r }: { r: DgStateGuideRule }) {
  return (
    <>
      <Box>{r.requirement}</Box>
      {r.table && r.table_key === "value_table" && (
        <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2.25, ...muted }}>
          {r.table.map((t) => (
            <li key={t.key}>
              {t.key}: <b>{t.text}</b>
              {t.verify && ` (short of it: VERIFY${t.firm != null ? `; under ${t.firm}${r.unit ? ` ${r.unit}` : ""} is a shortfall` : ""})`}
            </li>
          ))}
        </Box>
      )}
      {r.table && r.table_key !== "value_table" && (
        <Box sx={{ mt: 0.5, display: "flex", flexWrap: "wrap", gap: "2px 12px", ...muted }}>
          {r.table.map((t) => (
            <Box component="span" key={t.key} sx={{ whiteSpace: "nowrap" }}>{t.key}: <b>{t.text}</b></Box>
          ))}
        </Box>
      )}
      {r.on_breach_verify && <Box sx={{ ...muted, mt: 0.5 }}>Short of this figure: VERIFY (the requirement depends on data not on the drawings).</Box>}
    </>
  );
}

/** A guide's rules: figure, where it applies, clause and source, review status; each rule links to its page for corrections. */
export function StateGuideRules({ rules, empty, linkRules = true }: { rules: DgStateGuideRule[]; empty: string; linkRules?: boolean }) {
  if (rules.length === 0) return <EmptyState icon="rules" title="No rules yet" body={empty} />;
  return (
    <TableScroll minWidth={900} label="Rules">
      <Box component="table" sx={tableSx}>
        <thead>
          <tr>
            <th>Rule</th>
            <th>Requirement</th>
            <th>Applies to</th>
            <th>Clause · source</th>
            <th style={{ width: 1 }}>Status</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r) => (
            <tr key={`${r.library_id}-${r.id}`} data-rule={r.id}>
              <td>
                <Box sx={mono}>{r.id}</Box>
                {linkRules ? <Box component={NextLink} href={ruleHref(r.library_id, r.id)} sx={{ ...link, display: "block", fontWeight: 600, color: "var(--heading)" }}>{r.title}</Box> : <Box sx={{ fontWeight: 600, color: "var(--heading)" }}>{r.title}</Box>}
                {r.measure_label && <Box sx={muted}>{r.measure_label}</Box>}
              </td>
              <td><Requirement r={r} /></td>
              <td>{r.applies}</td>
              <td>
                <Box>{r.clause ?? "No clause recorded"}</Box>
                <Box sx={{ ...muted, mt: 0.5 }}>
                  {r.source ? (
                    r.source.url ? <Box component="a" href={r.source.url} target="_blank" rel="noreferrer" sx={link}>{r.source.title} ({r.source.edition})</Box> : `${r.source.title} (${r.source.edition})`
                  ) : "Source not linked"}
                  {r.source && r.source.status !== "current" && ` · ${r.source.status}`}
                </Box>
              </td>
              <td style={{ minWidth: 170 }}><StatusCell r={r} /></td>
            </tr>
          ))}
        </tbody>
      </Box>
    </TableScroll>
  );
}
