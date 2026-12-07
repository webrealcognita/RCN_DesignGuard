import Box from "@mui/material/Box";
import type { ReactNode } from "react";

export type Fact = { label: string; value: ReactNode };

/** Label/value pairs in a grid that wraps cleanly (auto-fit, 160px minimum). */
export default function FactGrid({ items, min = 160 }: { items: Fact[]; min?: number }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0, display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`,
        columnGap: 3, rowGap: 2.5,
      }}
    >
      {items.map((f) => (
        <Box key={f.label} sx={{ minWidth: 0, display: "grid", gap: 0.5, alignContent: "start" }}>
          <Box component="dt" sx={{ fontSize: 12.5, fontWeight: 600, letterSpacing: ".01em", color: "var(--muted)", lineHeight: 1.4 }}>
            {f.label}
          </Box>
          <Box
            component="dd"
            sx={{ m: 0, fontSize: 15, fontWeight: 600, color: "var(--text)", lineHeight: 1.45, overflowWrap: "anywhere", fontVariantNumeric: "tabular-nums" }}
          >
            {f.value}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
