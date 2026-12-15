import Box from "@mui/material/Box";
import type { ReactNode } from "react";
import Icon, { type IconName } from "@/components/ui/Icon";

/**
 * Page title block: eyebrow (e.g. job ref), title, subtitle (with an optional leading icon, e.g. a pin before an
 * address); actions sit right and wrap below on phones. A hairline separates the header from the page body.
 */
export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  subtitleIcon,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  subtitleIcon?: IconName;
  actions?: ReactNode;
}) {
  return (
    <Box
      component="header"
      sx={{
        mb: { xs: 3, sm: 4 }, pb: { xs: 2.5, sm: 3 }, borderBottom: "1px solid var(--border)",
        display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", columnGap: 4, rowGap: 2.5,
      }}
    >
      <Box sx={{ minWidth: 0, flex: "1 1 320px" }}>
        {eyebrow && (
          <Box
            sx={{
              mb: 1.25, fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, letterSpacing: ".08em", lineHeight: 1.2,
              textTransform: "uppercase", color: "var(--link)",
            }}
          >
            {eyebrow}
          </Box>
        )}
        <Box
          component="h1"
          sx={{
            m: 0, fontSize: { xs: 26, sm: 32, md: 36 }, fontWeight: 800, letterSpacing: "-.015em", wordSpacing: ".04em", lineHeight: 1.14,
            color: "var(--heading)", textWrap: "balance", overflowWrap: "anywhere",
          }}
        >
          {title}
        </Box>
        {subtitle && (
          <Box
            component="p"
            sx={{
              m: 0, mt: 1.25, fontSize: 15.5, lineHeight: 1.55, color: "var(--muted)", maxWidth: "80ch",
              ...(subtitleIcon && { display: "flex", alignItems: "center", gap: 0.875 }),
            }}
          >
            {subtitleIcon && (
              <Box component="span" sx={{ display: "inline-flex", color: "var(--link)", opacity: 0.8 }}>
                <Icon name={subtitleIcon} size={17} />
              </Box>
            )}
            {subtitleIcon ? <Box component="span" sx={{ minWidth: 0 }}>{subtitle}</Box> : subtitle}
          </Box>
        )}
      </Box>
      {actions && (
        <Box
          sx={{
            display: "flex", flexWrap: "wrap", gap: 1, flex: { xs: "1 1 100%", sm: "none" }, maxWidth: "100%",
            // Phones: the buttons share the row, two to a line, instead of a ragged stack.
            "& > .MuiButton-root": { flex: { xs: "1 1 calc(50% - 4px)", sm: "none" } },
          }}
        >
          {actions}
        </Box>
      )}
    </Box>
  );
}
