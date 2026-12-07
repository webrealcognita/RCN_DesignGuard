import Box from "@mui/material/Box";
import NextLink from "next/link";
import Icon from "@/components/ui/Icon";

/** Quiet "back" link above a page title. */
export default function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Box
      component={NextLink}
      href={href}
      sx={{
        display: "inline-flex", alignItems: "center", gap: 0.75, mb: 2, fontSize: 14, fontWeight: 650, color: "var(--link)",
        textDecoration: "none", "&:hover": { textDecoration: "underline" },
      }}
    >
      <Icon name="back" size={16} /> {children}
    </Box>
  );
}
