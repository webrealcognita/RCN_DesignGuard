import Box from "@mui/material/Box";
import { STATUS_COLOR } from "@/lib/qgFormat";
import { LANES } from "@/lib/qgSteps";
import type { RoundSummary } from "@/lib/qgTypes";
import RoundCard from "./RoundCard";

/** Open rounds in lanes by stage. Phones scroll the lanes sideways inside the board (never the page); wider screens
 * wrap them into 2 or 3 columns, and only screens wide enough for six readable lanes show them in one row. */
export default function PipelineBoard({ rounds }: { rounds: RoundSummary[] }) {
  return (
    <Box
      role="region"
      aria-label="Markup rounds by stage"
      tabIndex={0}
      sx={{
        overflowX: "auto", overscrollBehaviorX: "contain", scrollbarWidth: "thin", pb: 0.5, mx: -0.5, px: 0.5,
        "&:focus-visible": { outline: "2px solid var(--teal)", outlineOffset: 2, borderRadius: "12px" },
      }}
    >
      <Box
        sx={{
          display: "grid", gap: 1.5,
          gridTemplateColumns: { xs: `repeat(${LANES.length}, 232px)`, sm: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 1fr))" },
          "@media (min-width: 1760px)": { gridTemplateColumns: `repeat(${LANES.length}, minmax(0, 1fr))` },
        }}
      >
        {LANES.map((lane) => {
          const items = rounds.filter((r) => lane.statuses.includes(r.status));
          const color = STATUS_COLOR[lane.statuses[0]];
          return (
            <Box
              key={lane.key}
              component="section"
              aria-label={`${lane.label}: ${items.length}`}
              sx={{ display: "grid", gap: 1.25, alignContent: "start", p: 1.25, minWidth: 0, borderRadius: "14px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 0.5, pt: 0.25, minWidth: 0 }}>
                <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: color, flex: "none" }} />
                <Box component="h3" sx={{ m: 0, fontSize: 13, fontWeight: 750, color: "var(--heading)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {lane.label}
                </Box>
                <Box component="span" sx={{ flex: "none", minWidth: 22, height: 22, px: 0.75, display: "grid", placeItems: "center", borderRadius: 999, fontSize: 12, fontWeight: 800, color: "var(--heading)", bgcolor: "var(--surface)", boxShadow: "inset 0 0 0 1px var(--border)", fontVariantNumeric: "tabular-nums" }}>
                  {items.length}
                </Box>
              </Box>
              {items.length === 0 ? (
                <Box sx={{ px: 1, py: 2.5, textAlign: "center", fontSize: 12.5, color: "var(--muted)", borderRadius: "10px", border: "1px dashed var(--border-strong)" }}>
                  Nothing here
                </Box>
              ) : (
                items.map((r) => <RoundCard key={r.id} round={r} />)
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
