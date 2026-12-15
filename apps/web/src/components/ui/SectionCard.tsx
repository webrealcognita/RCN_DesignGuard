import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";
import type { ReactNode } from "react";

/** Card padding, shared with tables that bleed to the card edge (TableScroll). */
export const CARD_PAD = { xs: 2.5, sm: 3 } as const;

export const cardSx = {
  bgcolor: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: "14px",
  boxShadow: "var(--shadow)",
  minWidth: 0,
} as const;

const slug = (t: ReactNode) =>
  typeof t === "string" ? `sec-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}` : undefined;

/** A page section: card with a title row (title left, actions right, centred on the title block) and 20-24px padding. */
export default function SectionCard({
  title, subtitle, actions, children, id, sx,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  id?: string;
  sx?: SxProps<Theme>;
}) {
  const headingId = id ? `${id}-title` : slug(title);
  return (
    <Box component="section" aria-labelledby={headingId} id={id} sx={[cardSx, { p: CARD_PAD }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <Box
        sx={{
          display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
          columnGap: 2, rowGap: 1.5, mb: children ? 2.5 : 0,
        }}
      >
        <Box sx={{ minWidth: 0, flex: "1 1 260px" }}>
          <Box
            component="h2"
            id={headingId}
            sx={{ m: 0, fontSize: 18, fontWeight: 800, letterSpacing: "-.01em", lineHeight: 1.3, color: "var(--heading)" }}
          >
            {title}
          </Box>
          {subtitle && (
            <Box component="p" sx={{ m: 0, mt: 0.5, fontSize: 13.5, lineHeight: 1.5, color: "var(--muted)", maxWidth: "75ch" }}>
              {subtitle}
            </Box>
          )}
        </Box>
        {actions && (
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, flex: "none", maxWidth: "100%" }}>{actions}</Box>
        )}
      </Box>
      {children}
    </Box>
  );
}
