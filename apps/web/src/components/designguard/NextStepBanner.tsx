"use client";

import Box from "@mui/material/Box";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";

/**
 * "What to do now" strip under a stepper: the step it belongs to, one instruction and, when the user is elsewhere,
 * a button that takes them there.
 */
export default function NextStepBanner({
  title, text, actionLabel, onAction,
}: {
  title: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Box
      role="status"
      aria-label="Next step"
      sx={{
        display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 2, rowGap: 1.25, px: { xs: 2, sm: 2.5 }, py: 1.75,
        borderRadius: "14px", border: "1px solid color-mix(in srgb, var(--link) 28%, transparent)",
        bgcolor: "color-mix(in srgb, var(--link) 7%, var(--surface))",
      }}
    >
      <Box sx={{ flex: "none", width: 36, height: 36, borderRadius: "10px", display: "grid", placeItems: "center", color: "#fff", background: "linear-gradient(135deg, #0D998E, #006A63)" }}>
        <Icon name="arrow" size={18} strokeWidth={2.4} />
      </Box>
      <Box sx={{ flex: "1 1 280px", minWidth: 0 }}>
        <Box sx={{ fontSize: 14.5, fontWeight: 750, color: "var(--heading)" }}>Next: {title}</Box>
        <Box sx={{ fontSize: 13.5, color: "var(--text)", mt: 0.25 }}>{text}</Box>
      </Box>
      {actionLabel && onAction && (
        <AppButton variant="primary" size="small" onClick={onAction} endIcon={<Icon name="arrow" size={16} strokeWidth={2.2} />}>
          {actionLabel}
        </AppButton>
      )}
    </Box>
  );
}
