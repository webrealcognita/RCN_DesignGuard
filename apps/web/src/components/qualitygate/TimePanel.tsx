import Box from "@mui/material/Box";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import { ago, hours } from "@/lib/qgFormat";
import { has, type PanelProps } from "./types";

/** Drafting time by change and person; each stopped timer is queued for RDMS (CSV export until the RDMS API is connected). */
export default function TimePanel({ round, perms }: PanelProps) {
  const seq = new Map(round.tasks.map((t) => [t.id, t.seq]));
  const total = round.time_entries.reduce((m, e) => m + (e.minutes ?? 0), 0);
  const people = new Set(round.time_entries.map((e) => e.user_name)).size;
  const entries = [...round.time_entries].sort((a, b) => b.started_at.localeCompare(a.started_at));
  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))" }}>
        <KpiTile label="Time captured" value={hours(total)} hint="Stopped timers on this round" />
        <KpiTile label="Entries" value={round.time_entries.length} hint={`${people} ${people === 1 ? "person" : "people"}`} />
        <KpiTile label="RDMS job id" value={round.rdms_job_id ?? "—"} hint="Time is queued against this id" />
      </Box>
      {has(perms, "qg.lead") && (
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5, p: 1.75, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
          <Box sx={{ flex: "1 1 260px", fontSize: 13.5, color: "var(--text)" }}>
            Time entries wait for RDMS. Export the queue as CSV until the RDMS connection is available; exported entries are marked.
          </Box>
          <AppButton size="small" component="a" href="/api/quality-gate/rdms/export.csv" startIcon={<Icon name="download" size={15} />}>
            Export RDMS CSV
          </AppButton>
        </Box>
      )}
      {entries.length === 0 ? (
        <EmptyState icon="info" title="No time recorded yet" body="Drafters start a timer on a change in the change register." />
      ) : (
        <Box component="ul" aria-label="Time entries" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 0.75 }}>
          {entries.map((e) => (
            <Box component="li" key={e.id} sx={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", alignItems: "center", gap: 1.5, px: 1.5, py: 1, borderRadius: "10px", border: "1px solid var(--border)", bgcolor: "var(--surface)" }}>
              <Box sx={{ fontSize: 12, fontWeight: 800, color: "var(--muted)", minWidth: 30 }}>#{seq.get(e.task_id) ?? "?"}</Box>
              <Box sx={{ minWidth: 0 }}>
                <Box sx={{ fontSize: 13.5, fontWeight: 650, color: "var(--heading)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.user_name}</Box>
                <Box sx={{ fontSize: 12, color: "var(--muted)" }}>Started <span suppressHydrationWarning>{ago(e.started_at)}</span></Box>
              </Box>
              <Box sx={{ fontSize: 13.5, fontWeight: 750, fontVariantNumeric: "tabular-nums", color: e.stopped_at ? "var(--heading)" : "var(--teal)" }}>
                {e.stopped_at ? `${e.minutes ?? 0} min` : "Running"}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
