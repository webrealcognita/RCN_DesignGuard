import Box from "@mui/material/Box";
import type { ReactNode } from "react";
import { CARD_PAD } from "./SectionCard";

const edge = { xs: 20, sm: 24 } as const;

/** Table look shared by every card table: quiet header, row rules, cells aligned to the card padding. */
export const tableSx = {
  width: "100%",
  borderCollapse: "separate",
  borderSpacing: 0,
  fontVariantNumeric: "tabular-nums",
  "& th, & td": { px: 1.5, py: 1.5, textAlign: "left", verticalAlign: "top", borderBottom: "1px solid var(--row)", fontSize: 14, lineHeight: 1.5 },
  "& thead th": {
    py: 1.25, fontSize: 12, fontWeight: 650, letterSpacing: ".04em", color: "var(--muted)", whiteSpace: "nowrap",
    bgcolor: "var(--subtle)", borderTop: "1px solid var(--row)",
  },
  "& th:first-of-type, & td:first-of-type": { pl: { xs: `${edge.xs}px`, sm: `${edge.sm}px` } },
  "& th:last-of-type, & td:last-of-type": { pr: { xs: `${edge.xs}px`, sm: `${edge.sm}px` } },
  "& tbody tr": { transition: "background-color .15s var(--ease)" },
  "& tbody tr:hover td": { bgcolor: "color-mix(in srgb, var(--link) 4%, transparent)" },
  "& tbody tr:last-of-type td": { borderBottom: 0 },
} as const;

/** Table cells shown from the `sm` breakpoint up (hidden on phones, where `phoneOnly` content summarises them). */
export const smUpCell = { display: { xs: "none", sm: "table-cell" } } as const;
export const phoneOnly = { display: { xs: "block", sm: "none" } } as const;
/** For the cell that becomes the first visible column on phones (when earlier columns use smUpCell). */
export const firstOnPhone = { pl: { xs: `${edge.xs}px !important`, sm: "12px !important" } } as const;

/**
 * A table that runs to the card's edges and scrolls sideways inside the card when the screen is narrower than
 * `minWidth` (the page itself never scrolls sideways). `minWidth` may differ per breakpoint, e.g. `{ xs: 0, sm: 720 }`.
 */
export default function TableScroll({
  minWidth = 640, children, label,
}: {
  minWidth?: number | { xs?: number; sm?: number; md?: number };
  children: ReactNode;
  label?: string;
}) {
  return (
    <Box
      role={label ? "region" : undefined}
      aria-label={label}
      tabIndex={label ? 0 : undefined}
      sx={{
        mx: { xs: -CARD_PAD.xs, sm: -CARD_PAD.sm }, overflowX: "auto", overscrollBehaviorX: "contain",
        scrollbarWidth: "thin",
        "&:focus-visible": { outline: "2px solid var(--teal)", outlineOffset: -2 },
        "& > table": { minWidth },
      }}
    >
      {children}
    </Box>
  );
}
