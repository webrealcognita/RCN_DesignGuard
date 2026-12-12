"use client";

import Box from "@mui/material/Box";
import Link from "next/link";
import { useState } from "react";
import { GuideSelect } from "@/components/designguard/guides/shared";
import EmptyState from "@/components/ui/EmptyState";
import SectionCard from "@/components/ui/SectionCard";
import { ago, formatDate } from "@/lib/qgFormat";
import {
  ALL_CLIENTS, clientOptions, filterEntries, KIND_LABEL, scopeText, STATE_COLOR, STATE_LABEL, type KbFilter,
} from "@/lib/qgKnowledge";
import { KB_KINDS, KB_STATES, type KbEntry, type KbKind, type KbState } from "@/lib/qgTypes";
import Chip from "./Chip";

const grid = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" } as const;

function Row({ e }: { e: KbEntry }) {
  return (
    <Box component="li" sx={{ display: "grid", gap: 0.75, p: 1.75, borderRadius: "12px", border: "1px solid var(--border)", bgcolor: "var(--surface)", minWidth: 0 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, minWidth: 0 }}>
        <Chip color={STATE_COLOR[e.state]}>{STATE_LABEL[e.state]}</Chip>
        <Box component={Link} href={`/quality-gate/knowledge/${e.id}`}
          sx={{ fontSize: 14.5, fontWeight: 700, color: "var(--link)", minWidth: 0, overflowWrap: "anywhere" }}>
          {e.title}
        </Box>
      </Box>
      <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>
        {KIND_LABEL[e.kind]} · {scopeText(e)} · version {e.version} · review by {formatDate(e.review_due)} · edited{" "}
        <span suppressHydrationWarning>{ago(e.updated_at)}</span> by {e.last_edited_by}
      </Box>
    </Box>
  );
}

/** Every entry with filters (kind, status, client); newest change first. */
export default function KbList({ entries }: { entries: KbEntry[] }) {
  const [f, setF] = useState<KbFilter>({ kind: "", state: "", client: "" });
  const shown = filterEntries(entries, f);
  const clients = clientOptions(entries);
  return (
    <SectionCard title="Entries" subtitle={`${entries.length} in all · ${entries.filter((e) => e.state === "REVIEWED").length} reviewed and in date`}>
      {entries.length === 0 ? (
        <EmptyState icon="rules" title="No knowledge entries yet"
          body="Add client standards, regional requirements, internal procedures and historical errors. The AI reads an entry only once someone other than its last editor has reviewed it." />
      ) : (
        <Box sx={{ display: "grid", gap: 2.5 }}>
          <Box sx={grid}>
            <GuideSelect id="kb-filter-kind" label="Kind" value={f.kind} onChange={(v) => setF({ ...f, kind: v as KbKind | "" })}
              options={[{ value: "", label: "All kinds" }, ...KB_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))]} />
            <GuideSelect id="kb-filter-state" label="Status" value={f.state} onChange={(v) => setF({ ...f, state: v as KbState | "" })}
              options={[{ value: "", label: "Any status" }, ...KB_STATES.map((s) => ({ value: s, label: STATE_LABEL[s] }))]} />
            <GuideSelect id="kb-filter-client" label="Client" value={f.client} onChange={(v) => setF({ ...f, client: v })}
              options={[{ value: "", label: "Any client" }, { value: ALL_CLIENTS, label: "For every client" },
                ...clients.map((c) => ({ value: c, label: c }))]} />
          </Box>
          {shown.length === 0 ? (
            <Box role="status" sx={{ fontSize: 13.5, color: "var(--muted)" }}>No entries match these filters.</Box>
          ) : (
            <Box component="ul" aria-label="Knowledge entries" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
              {shown.map((e) => <Row key={e.id} e={e} />)}
            </Box>
          )}
        </Box>
      )}
    </SectionCard>
  );
}
