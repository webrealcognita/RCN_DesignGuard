import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { ago } from "@/lib/qgFormat";
import type { RoundSummary } from "@/lib/qgTypes";
import QgStatusTag from "./QgStatusTag";

/** The job's markup rounds (Quality Gate) on the job page, with "Start markup round" for intake. */
export default function JobRoundsCard({
  jobRef, rounds, canStart,
}: {
  jobRef: string;
  rounds: RoundSummary[] | null;
  canStart: boolean;
}) {
  return (
    <SectionCard
      title="Quality Gate"
      subtitle="Client markup rounds for this job: change register, client approval, drafting and sign-off."
      actions={canStart && (
        <AppButton variant="primary" size="small" component={Link} href={`/quality-gate/new?job=${encodeURIComponent(jobRef)}`}
          startIcon={<Icon name="upload" size={16} />}>
          Start markup round
        </AppButton>
      )}
    >
      {rounds === null ? (
        <Alert severity="warning">Quality Gate engine not reachable. Job details are still available.</Alert>
      ) : rounds.length === 0 ? (
        <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No markup rounds yet.</Box>
      ) : (
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
          {rounds.map((r) => (
            <Box component="li" key={r.id} sx={{ minWidth: 0 }}>
              <Box
                component={Link}
                href={`/quality-gate/rounds/${r.id}`}
                sx={{
                  display: "grid", alignItems: "center", gap: { xs: 1, sm: 2 }, px: 1.75, py: 1.25, borderRadius: "12px",
                  gridTemplateColumns: { xs: "auto minmax(0, 1fr)", sm: "auto minmax(0, 1fr) auto auto" },
                  textDecoration: "none", color: "inherit", border: "1px solid var(--border)", bgcolor: "var(--subtle)",
                  transition: "border-color .2s var(--ease), background-color .2s var(--ease)",
                  "&:hover": { borderColor: "var(--tile-hover)", bgcolor: "var(--surface)" },
                }}
              >
                <Box sx={{ fontSize: 13, fontWeight: 800, color: "var(--heading)", px: 1, py: 0.5, borderRadius: "8px", bgcolor: "var(--chip)" }}>
                  R{r.round_no}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Box sx={{ fontSize: 13.5, fontWeight: 650, color: "var(--heading)" }}>
                    {r.task_count === 0 ? "No changes logged yet" : `${r.done_count} of ${r.task_count} changes done`}
                  </Box>
                  <Box sx={{ fontSize: 12, color: "var(--muted)" }}>Updated {ago(r.updated_at)}</Box>
                </Box>
                <Box sx={{ gridColumn: { xs: "2", sm: "auto" } }}><QgStatusTag status={r.status} size="small" /></Box>
                <Box sx={{ display: { xs: "none", sm: "grid" }, color: "var(--muted)" }}><Icon name="arrow" size={16} /></Box>
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </SectionCard>
  );
}
