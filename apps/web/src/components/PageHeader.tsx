import Box from "@mui/material/Box";
import type { ReactNode } from "react";

/** Page title block: eyebrow (e.g. job ref), title, subtitle; actions sit right and wrap below on phones. */
export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Box
      component="header"
      sx={{ mb: 3, display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", columnGap: 3, rowGap: 2 }}
    >
      <Box sx={{ minWidth: 0, flex: "1 1 320px" }}>
        {eyebrow && (
          <Box
            sx={{
              mb: 0.75, fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, letterSpacing: ".08em", color: "var(--link)",
              textTransform: "uppercase",
            }}
          >
            {eyebrow}
          </Box>
        )}
        <Box
          component="h1"
          sx={{
            m: 0, fontSize: { xs: 26, sm: 30 }, fontWeight: 800, letterSpacing: "-.025em", lineHeight: 1.15, color: "var(--heading)",
            overflowWrap: "anywhere",
          }}
        >
          {title}
        </Box>
        {subtitle && (
          <Box component="p" sx={{ m: 0, mt: 0.75, fontSize: 15, lineHeight: 1.5, color: "var(--muted)", maxWidth: "80ch" }}>
            {subtitle}
          </Box>
        )}
      </Box>
      {actions && <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, flex: "none", maxWidth: "100%" }}>{actions}</Box>}
    </Box>
  );
}
