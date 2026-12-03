import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

export default function PageHeader({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
}) {
  return (
    <Box sx={{ mb: 3 }}>
      {eyebrow && (
        <Typography variant="overline" color="text.secondary" sx={{ fontFamily: "monospace" }}>
          {eyebrow}
        </Typography>
      )}
      <Typography variant="h4" component="h1" fontWeight={800}>
        {title}
      </Typography>
      {subtitle && <Typography color="text.secondary">{subtitle}</Typography>}
    </Box>
  );
}
