import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import SyncButton from "@/components/intelligence/SyncButton";
import Chip from "@/components/qualitygate/Chip";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { fieldSx } from "@/components/ui/fields";
import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { actingUser } from "@/lib/engine";
import {
  getIntelOverview, INTEL_CATEGORIES, INTEL_KINDS, INTEL_STATUSES, searchIntel,
  type IntelEntry, type IntelOverview, type IntelSearch, type IntelStatus, type SearchFilters,
} from "@/lib/intel";
import { MODULE_LABELS } from "@/lib/moduleActions";
import { can } from "@/lib/permissions";

export const metadata = { title: "AI Intelligence Engine · RDMS Modules" };
export const dynamic = "force-dynamic";

const STATUS_TEXT: Record<IntelStatus, { label: string; color: string }> = {
  REVIEWED: { label: "Reviewed", color: "var(--pass)" },
  DRAFT: { label: "Draft", color: "var(--review)" },
  STALE: { label: "Needs review", color: "var(--fail)" },
  RETIRED: { label: "Retired", color: "var(--muted)" },
};
const CATEGORY_TEXT = { technical: "Technical knowledge", client: "Client-specific standards", workflow: "Workflow intelligence" };
const KIND_TEXT = { RULE: "Rule", SOURCE: "Official source", GUIDE: "Compliance guide", KNOWLEDGE: "Knowledge entry", RATE_LIBRARY: "Rate library", PRODUCT_RANGE: "Product range" };
const MODULE_TEXT: Record<string, string> = {
  designguard: "DesignGuard", quality_gate: "Quality Gate", estimating: "AI Estimating", land_to_home: "Land-to-Home",
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }) : "Never");

type Params = { [k in keyof SearchFilters]?: string };

export default async function IntelligencePage({ searchParams }: { searchParams: Params }) {
  const s = await requireSession("/intelligence");
  if (!can(s, "intel.view")) return <NoAccess permission="intel.view" />;
  const user = actingUser(s);
  const f: SearchFilters = { q: searchParams.q, client: searchParams.client, category: searchParams.category,
    kind: searchParams.kind, status: searchParams.status };
  const filtered = Object.values(f).some((v) => v && v.trim());

  let overview: IntelOverview | null = null;
  let found: IntelSearch | null = null;
  try {
    [overview, found] = await Promise.all([getIntelOverview(user), searchIntel(user, f)]);
  } catch (e) {
    console.error("AI Intelligence Engine load failed", e);
  }
  const activity = can(s, "audit.view") ? await recentActivity() : null;

  return (
    <Box sx={{ minWidth: 0, display: "grid", gap: 3 }}>
      <PageHeader
        eyebrow="RCN AI Intelligence Engine"
        title="Shared knowledge"
        subtitle="Rules, sources, guides, client standards, procedures, past errors, rate libraries and product ranges from every module, in one place with one review status. Each module stays where knowledge is written and reviewed."
        actions={can(s, "intel.sync") && overview ? <SyncButton syncing={overview.syncing} /> : undefined}
      />
      {!overview || !found ? (
        <Alert severity="warning">AI Intelligence Engine not reachable. Try again in a minute, or ask an administrator to check the engine.</Alert>
      ) : (
        <>
          <Alert severity="info">
            Only <strong>Reviewed</strong> entries are treated as fact, and AI on a job gets only reviewed entries that are general or belong to
            that job&apos;s client. Drafts, entries needing review and fictional training content are shown here for reviewers, never used as fact.
          </Alert>
          <Overview o={overview} />
          <SearchCard f={f} found={found} filtered={filtered} />
          <ModulesCard o={overview} />
          {activity && <ActivityCard rows={activity} />}
        </>
      )}
    </Box>
  );
}

function Overview({ o }: { o: IntelOverview }) {
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" } }}>
      {INTEL_CATEGORIES.map((c) => {
        const n = o.by_category[c];
        const total = INTEL_STATUSES.reduce((a, k) => a + n[k], 0);
        return (
          <KpiTile key={c} label={CATEGORY_TEXT[c]} value={`${n.REVIEWED} of ${total} reviewed`}
            hint={`${n.DRAFT} draft · ${n.STALE} need review · ${n.RETIRED} retired`} tone={n.STALE ? "REVIEW" : "neutral"} />
        );
      })}
    </Box>
  );
}

const selectSx = { ...fieldSx, height: 40, px: 1.25, bgcolor: "var(--surface)", font: "inherit" };

function Select({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) {
  return (
    <Box component="label" sx={{ display: "grid", gap: 0.5, fontSize: 13, fontWeight: 600, color: "var(--muted)" }}>
      {label}
      <Box component="select" name={name} defaultValue={value ?? ""} sx={selectSx}>
        <option value="">All</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Box>
    </Box>
  );
}

function SearchCard({ f, found, filtered }: { f: SearchFilters; found: IntelSearch; filtered: boolean }) {
  return (
    <SectionCard title="Search" subtitle="Words, clause numbers or rule codes. Name a client to see only general entries and that client's own.">
      <Box component="form" method="get" role="search" sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "2fr 1fr 1fr 1fr 1fr auto" }, alignItems: "end", mb: 2.5 }}>
        <Box component="label" sx={{ display: "grid", gap: 0.5, fontSize: 13, fontWeight: 600, color: "var(--muted)" }}>
          Search for
          <Box component="input" type="search" name="q" defaultValue={f.q ?? ""} maxLength={200} placeholder="e.g. front setback, title block, R-Codes" sx={selectSx} />
        </Box>
        <Box component="label" sx={{ display: "grid", gap: 0.5, fontSize: 13, fontWeight: 600, color: "var(--muted)" }}>
          Client
          <Box component="input" name="client" defaultValue={f.client ?? ""} maxLength={150} placeholder="Any" sx={selectSx} />
        </Box>
        <Select name="category" label="Kind of knowledge" value={f.category} options={INTEL_CATEGORIES.map((c) => [c, CATEGORY_TEXT[c]])} />
        <Select name="kind" label="Type" value={f.kind} options={INTEL_KINDS.map((k) => [k, KIND_TEXT[k]])} />
        <Select name="status" label="Status" value={f.status} options={INTEL_STATUSES.map((k) => [k, STATUS_TEXT[k].label])} />
        <Box sx={{ display: "flex", gap: 1 }}>
          <AppButton type="submit" variant="primary">Search</AppButton>
          {filtered && <AppButton component={Link} href="/intelligence">Clear</AppButton>}
        </Box>
      </Box>
      {found.results.length ? (
        <>
          <Box sx={{ fontSize: 13, color: "var(--muted)", mb: 1 }}>
            {found.total === found.results.length ? `${found.total} entries` : `First ${found.results.length} of ${found.total} entries`}
          </Box>
          <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1.5 }}>
            {found.results.map((e) => <Result key={e.id} e={e} />)}
          </Box>
        </>
      ) : (
        <EmptyState icon="info" title={filtered ? "Nothing matches" : "Nothing collected yet"}
          body={filtered ? "Try fewer words, or clear the filters." : "The Engine collects from the modules every half hour, or when someone refreshes it."} />
      )}
    </SectionCard>
  );
}

function Result({ e }: { e: IntelEntry }) {
  const st = STATUS_TEXT[e.status];
  return (
    <Box component="li" sx={{ p: 1.75, borderRadius: "10px", border: "1px solid var(--border)", display: "grid", gap: 0.75, minWidth: 0 }}>
      <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
        <Chip color={st.color} title={e.status_note ?? undefined}>{st.label}</Chip>
        <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>
          {[KIND_TEXT[e.kind], MODULE_TEXT[e.module], e.client, e.region].filter(Boolean).join(" · ")}
        </Box>
      </Box>
      <Box sx={{ fontWeight: 700, overflowWrap: "anywhere" }}>
        {e.link ? <Link href={e.link} style={{ color: "var(--link)" }}>{e.title}</Link> : e.title}
      </Box>
      {e.body && <Box sx={{ fontSize: 14, color: "var(--text)", overflowWrap: "anywhere" }}>{e.body.length > 300 ? `${e.body.slice(0, 300)}…` : e.body}</Box>}
      <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>
        {[e.status_note, e.source && `Source: ${e.source}`, e.review_due && `Review by ${e.review_due}`].filter(Boolean).join(" · ")}
      </Box>
    </Box>
  );
}

function ModulesCard({ o }: { o: IntelOverview }) {
  return (
    <SectionCard title="Where the knowledge comes from"
      subtitle={`Collected ${o.sync_minutes ? `every ${o.sync_minutes} minutes` : "on request"}. A module that cannot be reached keeps its last entries. Unreviewed or unchecked for ${o.review_days} days counts as needing review.`}>
      <TableScroll minWidth={620} label="Modules">
        <Box component="table" sx={tableSx}>
          <thead><tr><th>Module</th><th style={{ textAlign: "right" }}>Entries</th><th>Last collected</th><th>Problem</th></tr></thead>
          <tbody>
            {o.modules.map((m) => (
              <tr key={m.module}>
                <td>{MODULE_TEXT[m.module] ?? m.module}</td>
                <td style={{ textAlign: "right" }}>{m.entries}</td>
                <td>{m.connected ? when(m.last_ok_at) : "Not connected"}</td>
                <td style={{ color: m.error ? "var(--fail)" : undefined }}>{m.error ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </Box>
      </TableScroll>
      {o.clients.length > 0 && (
        <TableScroll minWidth={520} label="Client coverage">
          <Box component="table" sx={{ ...tableSx, mt: 2 }}>
            <thead><tr><th>Client</th>{INTEL_STATUSES.map((k) => <th key={k} style={{ textAlign: "right" }}>{STATUS_TEXT[k].label}</th>)}</tr></thead>
            <tbody>
              {o.clients.map((c) => (
                <tr key={c.client}>
                  <td><Link href={`/intelligence?client=${encodeURIComponent(c.client)}`} style={{ color: "var(--link)" }}>{c.client}</Link></td>
                  {INTEL_STATUSES.map((k) => <td key={k} style={{ textAlign: "right" }}>{c[k]}</td>)}
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      )}
    </SectionCard>
  );
}

type ActivityRow = { module: string; action: string; label: string; count: number };

/** Workflow data across modules: what people did in the last 30 days, from the shared audit trail. */
async function recentActivity(): Promise<ActivityRow[]> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const rows = await db.auditLog.groupBy({ by: ["action"], where: { at: { gte: since } }, _count: { _all: true } });
  const moduleOf = (a: string) => (a.startsWith("designguard.") ? "DesignGuard" : a.startsWith("qg.") ? "Quality Gate"
    : a.startsWith("est.") ? "AI Estimating" : a.startsWith("intel.") ? "AI Intelligence Engine" : a.startsWith("l2h.") ? "Land-to-Home" : "Platform");
  return rows
    .map((r) => ({ module: moduleOf(r.action), action: r.action, label: MODULE_LABELS[r.action] ?? r.action, count: r._count._all }))
    .sort((a, b) => a.module.localeCompare(b.module) || b.count - a.count);
}

function ActivityCard({ rows }: { rows: ActivityRow[] }) {
  return (
    <SectionCard title="Work across modules, last 30 days" subtitle="Counted from the shared audit trail, by action, never by person.">
      {rows.length ? (
        <TableScroll minWidth={520} label="Activity">
          <Box component="table" sx={tableSx}>
            <thead><tr><th>Module</th><th>Action</th><th style={{ textAlign: "right" }}>Times</th></tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.action}><td>{r.module}</td><td>{r.label}</td><td style={{ textAlign: "right" }}>{r.count}</td></tr>)}
            </tbody>
          </Box>
        </TableScroll>
      ) : (
        <EmptyState icon="info" title="No activity recorded in the last 30 days" />
      )}
    </SectionCard>
  );
}
