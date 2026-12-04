import Box from "@mui/material/Box";
import type { ReactNode } from "react";
import type { Status } from "@/lib/dgTypes";

export type Tone = Status | "neutral";

/** Colour variable for a status tone (FAIL/REVIEW/VERIFY/PASS), or the heading colour for neutral. */
export const toneVar = (tone: Tone) => (tone === "neutral" ? "var(--heading)" : `var(--${tone.toLowerCase()})`);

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
        minWidth: 0, display: "grid", gap: 0.75, alignContent: "start", p: 2.25, borderRadius: "12px",
        bgcolor: "var(--subtle)", border: "1px solid var(--border)",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: 13, fontWeight: 600, color: "var(--muted)", minWidth: 0 }}>
        {tone !== "neutral" && <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: color, flex: "none" }} />}
        <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</Box>
      </Box>
      <Box sx={{ fontSize: 28, fontWeight: 800, letterSpacing: "-.02em", lineHeight: 1.1, color, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>
        {value}
      </Box>
      {hint && <Box sx={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--muted)" }}>{hint}</Box>}
    </Box>
  );
}
