import Box from "@mui/material/Box";
import type { ReactNode } from "react";
import Icon, { type IconName } from "./Icon";

/** Designed empty / not-yet state: icon, title, short explanation, optional next action. */
export default function EmptyState({
  icon = "info", title, body, action, role,
}: {
  icon?: IconName;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <Box
      role={role}
      sx={{
        display: "grid", justifyItems: "center", textAlign: "center", gap: 1, px: { xs: 1, sm: 3 }, py: { xs: 3.5, sm: 5 },
      }}
    >
      <Box
        sx={{
          width: 52, height: 52, mb: 1, borderRadius: "16px", display: "grid", placeItems: "center", color: "var(--link)",
          background: "linear-gradient(135deg, color-mix(in srgb, var(--link) 14%, transparent), color-mix(in srgb, var(--link) 5%, transparent))",
          boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--link) 18%, transparent)",
        }}
      >
        <Icon name={icon} size={24} />
      </Box>
      <Box component="h3" sx={{ m: 0, fontSize: 16.5, fontWeight: 750, letterSpacing: "-.005em", color: "var(--heading)" }}>
        {title}
      </Box>
      {body && (
        <Box component="p" sx={{ m: 0, maxWidth: "52ch", fontSize: 14, lineHeight: 1.55, color: "var(--muted)" }}>
          {body}
        </Box>
      )}
      {action && <Box sx={{ mt: 1.5, display: "flex", flexWrap: "wrap", gap: 1, justifyContent: "center" }}>{action}</Box>}
    </Box>
  );
}
