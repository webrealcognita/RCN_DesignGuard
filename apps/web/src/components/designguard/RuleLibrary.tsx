"use client";

import Box from "@mui/material/Box";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import NextLink from "next/link";
import { useMemo, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import { fieldSx, menuProps } from "@/components/ui/fields";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { formatStamp, libraryStatusNote, plural } from "@/lib/dgFormat";
import { filterRules, inSegment, libraryStates, sourceLine, type RuleSeg } from "@/lib/dgRules";
import type { DgLibrary, DgLibraryRule, DgMeta, DgSource } from "@/lib/dgTypes";
import NewRuleForm from "./NewRuleForm";
import Segments from "./Segments";
import { Tag } from "./StatusTag";
import AppButton from "@/components/ui/AppButton";

const layerLabel = (l: string | null) => (l ? l.charAt(0).toUpperCase() + l.slice(1) : "Unlayered");
// Library versions are free text ("2", "v2-training", "training-1"): only bare numbers get a "v".
const versionLabel = (v: string | number | null | undefined) => (v == null ? null : /^\d/.test(String(v)) ? `v${v}` : String(v));
const muted = { fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" } as const;

const statusTag = (r: DgLibraryRule) => (
  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
    {r.validated ? <Tag tone="pass">Validated</Tag> : <Tag tone="neutral">Draft</Tag>}
    {r.stale && <Tag tone="verify" title={r.stale_reason ?? undefined}>Stale</Tag>}
    {r.archived && <Tag tone="neutral">Archived</Tag>}
    {r.open_version != null && <Tag tone="review">Change pending</Tag>}
  </Box>
);

const ruleHref = (r: DgLibraryRule) => `/designguard/rules/${encodeURIComponent(r.library_id)}/${encodeURIComponent(r.id)}`;
const link = { color: "inherit", textDecoration: "none", "&:hover": { textDecoration: "underline", color: "var(--link)" } } as const;

function Clause({ r }: { r: DgLibraryRule }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ overflowWrap: "anywhere" }}>{r.clause ?? "No clause"}</Box>
      {r.source && <Box sx={muted}>{r.source}</Box>}
      {r.value_by && <Box sx={muted}>Limit by {r.value_by.key}</Box>}
    </Box>
  );
}

/** The register entry the rule cites, its edition and whether the source has been replaced. */
function Source({ r }: { r: DgLibraryRule }) {
  if (!r.source_ref && !r.source_id) return <Box sx={muted}>No source recorded</Box>;
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ overflowWrap: "anywhere" }}>{sourceLine(r.source_ref, r.source_id)}</Box>
      {r.edition && <Box sx={muted}>Edition used: {r.edition}</Box>}
      {r.source_ref?.status === "superseded" && <Box sx={{ ...muted, color: "var(--verify)", fontWeight: 600 }}>Source replaced</Box>}
    </Box>
  );
}

function Verified({ r }: { r: DgLibraryRule }) {
  if (!r.last_verified_on) return <Box sx={muted}>Not verified</Box>;
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box>{formatStamp(r.last_verified_on)}</Box>
      {r.last_verified_by && <Box sx={muted}>{r.last_verified_by}</Box>}
    </Box>
  );
}

function Library({ r }: { r: DgLibraryRule }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ overflowWrap: "anywhere" }}>
        <Box component="span" sx={{ fontWeight: 600, color: "var(--heading)" }}>{layerLabel(r.layer)}</Box> · {r.library}
      </Box>
      <Box sx={muted}>{[r.library_status, versionLabel(r.library_version)].filter(Boolean).join(" · ")}</Box>
    </Box>
  );
}

/** Council, estate and client libraries per state with their status and rule counts. */
function Libraries({ meta }: { meta: DgMeta }) {
  const lib = meta.libraries;
  const states = lib.states_configured ?? Object.keys(meta.states);
  const clients = Array.isArray(lib.clients) ? lib.clients : null;
  const groups = (st: string): [string, DgLibrary[]][] => {
    const clientLibs = clients ?? (lib.clients as Record<string, DgLibrary[]> | undefined)?.[st] ?? [];
    return [
      ["Councils", lib.councils?.[st] ?? []],
      ["Estates", lib.estates?.[st] ?? []],
      ["Clients", clientLibs],
    ];
  };
  return (
    <SectionCard title="Libraries" subtitle="Rule libraries loaded by the engine, by state.">
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>
        {states.map((st) => (
          <Box key={st} sx={{ minWidth: 0, display: "grid", gap: 1.5, alignContent: "start", p: 2, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
            <Box component="h3" sx={{ m: 0, fontSize: 15, fontWeight: 800, color: "var(--heading)" }}>{meta.states[st] ?? st}</Box>
            {groups(st).map(([title, libs]) => (
              <Box key={title} sx={{ display: "grid", gap: 0.75 }}>
                <Box sx={{ fontSize: 12, fontWeight: 650, letterSpacing: ".04em", color: "var(--muted)" }}>{title.toUpperCase()}</Box>
                {libs.length === 0 ? (
                  <Box sx={{ fontSize: 13, color: "var(--muted)" }}>None loaded</Box>
                ) : (
                  libs.map((l) => (
                    <Box key={l.id} sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1.5, fontSize: 13.5 }}>
                      <Box component="span" sx={{ minWidth: 0, overflowWrap: "anywhere", color: "var(--text)", fontWeight: 600 }}>
                        {l.name}
                        {libraryStatusNote(l) && <Box component="span" sx={{ ml: 0.75, fontWeight: 500, color: "var(--muted)" }}>({libraryStatusNote(l)})</Box>}
                      </Box>
                      <Box component="span" sx={{ flex: "none", color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>{plural(l.rule_count, "rule")}</Box>
                    </Box>
                  ))
                )}
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    </SectionCard>
  );
}

/** Every rule the engine has loaded, filterable by status, state and layer. Each links to its review page. */
export default function RuleLibrary({
  rules, meta, sources, canEdit,
}: { rules: DgLibraryRule[]; meta: DgMeta; sources: DgSource[]; canEdit: boolean }) {
  const [seg, setSeg] = useState<RuleSeg>("all");
  const [layer, setLayer] = useState("all");
  const [state, setState] = useState("all");
  const [adding, setAdding] = useState(false);
  const layers = useMemo(() => [...new Set(rules.map((r) => r.layer ?? ""))].sort(), [rules]);
  const states = useMemo(() => libraryStates(meta), [meta]);
  const stateKeys = useMemo(() => [...new Set(rules.map((r) => (r.layer === "national" ? "national" : states.get(r.library_id) ?? "other")))].sort(), [rules, states]);
  const stateLabel = (k: string) => (k === "national" ? "National" : k === "other" ? "Other" : meta.states[k] ?? k);
  const count = (s: RuleSeg) => rules.filter((r) => inSegment(r, s)).length;
  const validated = count("validated");
  const stale = count("stale");
  const shown = filterRules(rules, { seg, layer, state }, states);
  const segments: { key: RuleSeg; label: string; count: number }[] = [
    { key: "all", label: "All", count: rules.length },
    { key: "draft", label: "Draft", count: rules.length - validated },
    { key: "validated", label: "Validated", count: validated },
    { key: "open", label: "Open change", count: count("open") },
    { key: "stale", label: "Stale", count: stale },
    { key: "archived", label: "Archived", count: count("archived") },
  ];
  const selectSx = { ...fieldSx, height: 36, width: 180, fontSize: 14, borderRadius: "999px" };
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Box component="section" aria-label="Rule totals" sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" }}>
        <KpiTile label="Rules loaded" value={rules.length} />
        <KpiTile label="Validated" value={validated} hint="Can raise a FAIL" tone="PASS" />
        <KpiTile label="Draft · awaiting reviewer" value={rules.length - validated} hint="Can only raise REVIEW" tone="REVIEW" />
        <KpiTile label="Stale" value={stale} hint="Treated as draft until re-verified" tone="VERIFY" />
      </Box>
      {adding && canEdit && <NewRuleForm meta={meta} sources={sources} onClose={() => setAdding(false)} />}
      <SectionCard
        title="Rules"
        subtitle="Draft rules can only raise REVIEW, never FAIL. A stale rule is treated as a draft."
        actions={
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
            <Segments label="Filter rules by status" value={seg} onChange={setSeg} segments={segments} />
            <Select value={state} onChange={(e) => setState(e.target.value)} SelectDisplayProps={{ "aria-label": "State" }} MenuProps={menuProps} sx={selectSx}>
              <MenuItem value="all">All states</MenuItem>
              {stateKeys.map((k) => <MenuItem key={k} value={k}>{stateLabel(k)}</MenuItem>)}
            </Select>
            <Select value={layer} onChange={(e) => setLayer(e.target.value)} SelectDisplayProps={{ "aria-label": "Layer" }} MenuProps={menuProps} sx={selectSx}>
              <MenuItem value="all">All layers</MenuItem>
              {layers.map((l) => <MenuItem key={l} value={l}>{layerLabel(l || null)}</MenuItem>)}
            </Select>
            {canEdit && !adding && <AppButton size="small" variant="primary" onClick={() => setAdding(true)}>New rule</AppButton>}
          </Box>
        }
      >
        {shown.length === 0 ? (
          <EmptyState icon="rules" title="No rules in this view" body="Try another status, state or layer." />
        ) : (
          <TableScroll minWidth={{ xs: 0, sm: 860 }} label="Rules">
            <Box component="table" sx={tableSx}>
              <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
                <tr>
                  <th>Rule</th>
                  <th>Clause</th>
                  <th>Source · edition</th>
                  <th>Last verified</th>
                  <th>Layer · library</th>
                  <th style={{ width: 1 }}>Status</th>
                </tr>
              </Box>
              <tbody>
                {shown.map((r) => (
                  <tr key={`${r.library}-${r.id}`} data-status={r.validated ? "validated" : "draft"}>
                    <td>
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                        <Box sx={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" }}>{r.id}</Box>
                        <Box sx={phoneOnly}>{statusTag(r)}</Box>
                      </Box>
                      <Box component={NextLink} href={ruleHref(r)} sx={{ ...link, display: "block", fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{r.title}</Box>
                      <Box sx={{ ...phoneOnly, mt: 1, display: { xs: "grid", sm: "none" }, gap: 0.75 }}>
                        <Clause r={r} />
                        <Source r={r} />
                        <Verified r={r} />
                        <Library r={r} />
                      </Box>
                    </td>
                    <Box component="td" sx={smUpCell}><Clause r={r} /></Box>
                    <Box component="td" sx={smUpCell}><Source r={r} /></Box>
                    <Box component="td" sx={smUpCell}><Verified r={r} /></Box>
                    <Box component="td" sx={smUpCell}><Library r={r} /></Box>
                    <Box component="td" sx={{ ...smUpCell, whiteSpace: "nowrap" }}>
                      {statusTag(r)}
                      {r.validated && (
                        <Box sx={{ mt: 0.5, fontSize: 12.5, color: "var(--muted)" }}>
                          {[r.validated_by, r.validated_on ? formatStamp(r.validated_on) : null].filter(Boolean).join(" · ")}
                        </Box>
                      )}
                    </Box>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>
      <Libraries meta={meta} />
    </Box>
  );
}
