import Box from "@mui/material/Box";
import { STATUS_COLOR } from "@/lib/qgFormat";
import { STATUS_LABEL } from "@/lib/qgSteps";
import type { RoundStatus } from "@/lib/qgTypes";

/** Round status pill: a dot in the colour of whoever holds the round, then the plain-language status. */
export default function QgStatusTag({ status, size = "medium" }: { status: RoundStatus; size?: "small" | "medium" }) {
  const color = STATUS_COLOR[status];
  const small = size === "small";
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex", alignItems: "center", gap: 0.875, height: small ? 22 : 26, px: small ? 1 : 1.25,
        borderRadius: 999, flex: "none", whiteSpace: "nowrap", fontSize: small ? 11.5 : 12.5, fontWeight: 700,
        letterSpacing: ".01em", lineHeight: 1, color: "var(--heading)",
        bgcolor: `color-mix(in srgb, ${color} 9%, var(--surface))`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 26%, transparent)`,
      }}
    >
      <Box
        component="span"
        aria-hidden
        sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: color, boxShadow: `0 0 0 3px color-mix(in srgb, ${color} 18%, transparent)` }}
      />
      {STATUS_LABEL[status]}
    </Box>
  );
}
