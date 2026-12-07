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
import type { DgLibrary, DgLibraryRule, DgMeta } from "@/lib/dgTypes";
import Segments from "./Segments";
import { Tag } from "./StatusTag";

type Seg = "all" | "draft" | "validated" | "open";

const layerLabel = (l: string | null) => (l ? l.charAt(0).toUpperCase() + l.slice(1) : "Unlayered");
// Library versions are free text ("2", "v2-training", "training-1"): only bare numbers get a "v".
const versionLabel = (v: string | number | null | undefined) => (v == null ? null : /^\d/.test(String(v)) ? `v${v}` : String(v));
const muted = { fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" } as const;

const statusTag = (r: DgLibraryRule) => (
  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
    {r.validated ? <Tag tone="pass">Validated</Tag> : <Tag tone="neutral">Draft</Tag>}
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

/** Every rule the engine has loaded, filterable by validation status and layer. Each links to its review page. */
export default function RuleLibrary({ rules, meta }: { rules: DgLibraryRule[]; meta: DgMeta }) {
  const [seg, setSeg] = useState<Seg>("all");
  const [layer, setLayer] = useState("all");
  const layers = useMemo(() => [...new Set(rules.map((r) => r.layer ?? ""))].sort(), [rules]);
  const validated = rules.filter((r) => r.validated).length;
  const pending = rules.filter((r) => r.open_version != null).length;
  const inSeg = (r: DgLibraryRule) =>
    seg === "all" || (seg === "open" ? r.open_version != null : (seg === "validated") === r.validated);
  const shown = rules.filter(
    (r) => inSeg(r) && (layer === "all" || (r.layer ?? "") === layer),
  );
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Box component="section" aria-label="Rule totals" sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" }}>
        <KpiTile label="Rules loaded" value={rules.length} />
        <KpiTile label="Validated" value={validated} hint="Can raise a FAIL" tone="PASS" />
        <KpiTile label="Draft · awaiting reviewer" value={rules.length - validated} hint="Can only raise REVIEW" tone="REVIEW" />
      </Box>
      <SectionCard
        title="Rules"
        subtitle="Draft rules can only raise REVIEW, never FAIL."
        actions={
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
            <Segments
              label="Filter rules by status"
              value={seg}
              onChange={setSeg}
              segments={[
                { key: "all", label: "All", count: rules.length },
                { key: "draft", label: "Draft", count: rules.length - validated },
                { key: "validated", label: "Validated", count: validated },
                { key: "open", label: "Open change", count: pending },
              ]}
            />
            <Select
              value={layer}
              onChange={(e) => setLayer(e.target.value)}
              SelectDisplayProps={{ "aria-label": "Layer" }}
              MenuProps={menuProps}
              sx={{ ...fieldSx, height: 36, width: 180, fontSize: 14, borderRadius: "999px" }}
            >
              <MenuItem value="all">All layers</MenuItem>
              {layers.map((l) => (
                <MenuItem key={l} value={l}>{layerLabel(l || null)}</MenuItem>
              ))}
            </Select>
          </Box>
        }
      >
        {shown.length === 0 ? (
          <EmptyState icon="rules" title="No rules in this view" body="Try another status or layer." />
        ) : (
          <TableScroll minWidth={{ xs: 0, sm: 680 }} label="Rules">
            <Box component="table" sx={tableSx}>
              <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
                <tr>
                  <th>Rule</th>
                  <th>Clause / source</th>
                  <th>Layer · library</th>
                  <th style={{ width: 1 }}>Status</th>
                </tr>
              </Box>
              <tbody>
                {shown.map((r) => (
                  <tr key={`${r.library}-${r.id}`} data-status={r.validated ? "validated" : "draft"}>
                    <td>
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                        <Box component={NextLink} href={ruleHref(r)} sx={{ ...link, fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" }}>{r.id}</Box>
                        <Box sx={phoneOnly}>{statusTag(r)}</Box>
                      </Box>
                      <Box component={NextLink} href={ruleHref(r)} sx={{ ...link, display: "block", fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{r.title}</Box>
                      <Box sx={{ ...phoneOnly, mt: 1, display: { xs: "grid", sm: "none" }, gap: 0.75 }}>
                        <Clause r={r} />
                        <Library r={r} />
                      </Box>
                    </td>
                    <Box component="td" sx={smUpCell}><Clause r={r} /></Box>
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
