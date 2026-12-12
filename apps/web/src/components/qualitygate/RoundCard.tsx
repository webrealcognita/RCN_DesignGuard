import Box from "@mui/material/Box";
import Link from "next/link";
import Icon from "@/components/ui/Icon";
import { ago, dueState, formatDate, todayIso } from "@/lib/qgFormat";
import type { RoundSummary } from "@/lib/qgTypes";
import ProgressBar from "./ProgressBar";

const DUE_COLOR = { overdue: "var(--fail)", soon: "var(--verify)", ok: "var(--muted)", none: "var(--muted)" } as const;

/** One markup round on the pipeline board: job, client, progress through the change register, due date. */
export default function RoundCard({ round, today = todayIso() }: { round: RoundSummary; today?: string }) {
  const due = dueState(round.due_date, today);
  return (
    <Box
      component={Link}
      href={`/quality-gate/rounds/${round.id}`}
      sx={{
        display: "grid", gap: 1.25, p: 1.75, minWidth: 0, borderRadius: "12px", textDecoration: "none", color: "inherit",
        bgcolor: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 1px 2px rgba(7,23,28,.04)",
        transition: "transform .15s var(--ease), box-shadow .2s var(--ease), border-color .2s var(--ease)",
        "&:hover": { transform: "translateY(-1px)", borderColor: "var(--tile-hover)", boxShadow: "0 10px 24px -12px rgba(7,23,28,.22)" },
        "&:focus-visible": { outline: "2px solid var(--teal)", outlineOffset: 2 },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1, minWidth: 0 }}>
        <Box sx={{ fontFamily: "var(--mono)", fontSize: 12, fontWeight: 600, letterSpacing: ".04em", color: "var(--link)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {round.job_ref}
        </Box>
        <Box sx={{ flex: "none", fontSize: 11.5, fontWeight: 800, color: "var(--muted)", px: 0.75, py: 0.25, borderRadius: "6px", bgcolor: "var(--chip)" }}>
          R{round.round_no}
        </Box>
      </Box>
      <Box sx={{ display: "grid", gap: 0.25, minWidth: 0 }}>
        <Box sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1.35, color: "var(--heading)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" }}>
          {round.job_name}
        </Box>
        <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{round.client}</Box>
      </Box>
      {round.task_count > 0 && (
        <Box sx={{ display: "grid", gap: 0.5 }}>
          <ProgressBar done={round.done_count} total={round.task_count} />
          <Box sx={{ fontSize: 11.5, color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
            {round.done_count}/{round.task_count} changes done
          </Box>
        </Box>
      )}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, fontSize: 11.5, color: "var(--muted)", minWidth: 0 }}>
        <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, color: DUE_COLOR[due], fontWeight: due === "overdue" || due === "soon" ? 700 : 500, whiteSpace: "nowrap" }}>
          {due !== "none" && <Icon name="info" size={13} />}
          {due === "none" ? "No due date" : due === "overdue" ? `Overdue · ${formatDate(round.due_date)}` : `Due ${formatDate(round.due_date)}`}
        </Box>
        <Box component="span" sx={{ whiteSpace: "nowrap" }}>{ago(round.updated_at)}</Box>
      </Box>
    </Box>
  );
}
