import Box from "@mui/material/Box";
import type { ReactNode } from "react";
import type { Status } from "@/lib/dgTypes";

export type Tone = Status | "neutral";

/** Colour variable for a status tone (FAIL/REVIEW/VERIFY/PASS), or the heading colour for neutral. */
export const toneVar = (tone: Tone) => (tone === "neutral" ? "var(--heading)" : `var(--${tone.toLowerCase()})`);

/** Most tiles a row holds per breakpoint (phones 2, tablets 3, laptops 5, wide screens 7). */
const MAX_COLS = { xs: 2, sm: 3, lg: 5, xl: 7 } as const;

/** Columns that spread `n` tiles over the fewest rows, as evenly as possible (7 on a 5-wide row = 4 + 3, not 5 + 2). */
export function kpiCols(n: number, max: number): number {
  if (n <= 0) return 1;
  return Math.ceil(n / Math.ceil(n / max));
}

/**
 * Grid for a row of `n` KPI tiles: two per row on phones (an odd last tile takes the full row), then balanced rows so
 * no tile is left alone on a row of its own.
 */
export function kpiGridSx(n: number) {
  const cols = Object.fromEntries(Object.entries(MAX_COLS).map(([bp, max]) => [bp, `repeat(${kpiCols(n, max)}, minmax(0, 1fr))`]));
  return {
    display: "grid", gap: { xs: 1.5, sm: 2 }, gridTemplateColumns: cols,
    "& > :last-child:nth-child(odd)": { gridColumn: { xs: "1 / -1", sm: "auto" } },
  } as const;
}

/** One figure with its label and a short hint. */
export default function KpiTile({
  label, value, hint, tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
}) {
  const color = toneVar(tone);
  return (
    <Box
      sx={{
        minWidth: 0, display: "grid", gap: 0.75, alignContent: "start", p: { xs: 1.75, sm: 2.25 }, borderRadius: "12px",
        bgcolor: "var(--subtle)", border: "1px solid var(--border)",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: 13, fontWeight: 600, color: "var(--muted)", minWidth: 0 }}>
        {tone !== "neutral" && <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: color, flex: "none" }} />}
        <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</Box>
      </Box>
      <Box sx={{ fontSize: { xs: 24, sm: 28 }, fontWeight: 800, letterSpacing: "-.02em", lineHeight: 1.1, color, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>
        {value}
      </Box>
      {hint && <Box sx={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--muted)" }}>{hint}</Box>}
    </Box>
  );
}
