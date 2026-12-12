import Box from "@mui/material/Box";
import type { ReactNode } from "react";

/** Small label chip; `color` is a CSS variable (the chip is tinted from it). */
export default function Chip({ children, color = "var(--muted)", title }: { children: ReactNode; color?: string; title?: string }) {
  return (
    <Box
      component="span"
      title={title}
      sx={{
        display: "inline-flex", alignItems: "center", gap: 0.5, height: 22, px: 1, borderRadius: 999, flex: "none",
        fontSize: 11.5, fontWeight: 700, letterSpacing: ".01em", whiteSpace: "nowrap", color,
        bgcolor: `color-mix(in srgb, ${color} 10%, var(--surface))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 22%, transparent)`,
      }}
    >
      {children}
    </Box>
  );
}
