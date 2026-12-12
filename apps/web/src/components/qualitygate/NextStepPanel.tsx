"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import type { NextStep } from "@/lib/qgSteps";
import type { ChecklistItem } from "@/lib/qgTypes";

/** "What happens now": the next step, the action when it is yours, who acts when it is not, and the gate checklist. */
export default function NextStepPanel({
  step, checklist, busy, error, onAction,
}: {
  step: NextStep;
  checklist: ChecklistItem[];
  busy: boolean;
  error: string | null;
  onAction: () => void;
}) {
  return (
    <Box
      component="section"
      aria-label="Next step"
      sx={{
        display: "grid", gap: 2, p: { xs: 2, sm: 2.5 }, borderRadius: "14px", minWidth: 0,
        border: "1px solid color-mix(in srgb, var(--link) 28%, transparent)",
        background: "linear-gradient(135deg, color-mix(in srgb, var(--link) 9%, var(--surface)), var(--surface) 70%)",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 2, rowGap: 1.5 }}>
        <Box sx={{ flex: "none", width: 40, height: 40, borderRadius: "12px", display: "grid", placeItems: "center", color: "#fff", background: "linear-gradient(135deg, #0D998E, #006A63)" }}>
          <Icon name={step.waitingOn ? "info" : "arrow"} size={19} strokeWidth={2.3} />
        </Box>
        <Box sx={{ flex: "1 1 300px", minWidth: 0 }}>
          <Box sx={{ fontSize: 15.5, fontWeight: 800, color: "var(--heading)", letterSpacing: "-.005em" }}>{step.title}</Box>
          <Box sx={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--text)", mt: 0.25 }}>{step.body}</Box>
          {step.waitingOn && (
            <Box sx={{ mt: 0.75, fontSize: 12.5, fontWeight: 700, color: "var(--muted)" }}>Waiting on {step.waitingOn}</Box>
          )}
        </Box>
        {step.action && step.actionLabel && (
          <AppButton variant="primary" loading={busy} onClick={onAction} endIcon={<Icon name="arrow" size={16} strokeWidth={2.2} />}>
            {step.actionLabel}
          </AppButton>
        )}
      </Box>
      {checklist.length > 0 && (
        <Box component="ul" aria-label="What this gate needs" sx={{ m: 0, p: 0, listStyle: "none", display: "flex", flexWrap: "wrap", gap: 1 }}>
          {checklist.map((c) => (
            <Box
              component="li"
              key={c.key}
              sx={{
                display: "inline-flex", alignItems: "center", gap: 0.75, px: 1.25, py: 0.625, borderRadius: 999, fontSize: 12.5, fontWeight: 650,
                color: c.done ? "var(--pass)" : "var(--muted)",
                bgcolor: c.done ? "var(--pass-bg)" : "var(--subtle)",
                boxShadow: `inset 0 0 0 1px ${c.done ? "color-mix(in srgb, var(--pass) 22%, transparent)" : "var(--border)"}`,
              }}
            >
              <Icon name={c.done ? "checkCircle" : "info"} size={14} />
              {c.label}
              <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                {c.done ? " (done)" : " (to do)"}
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {error && <Alert severity="error" role="alert">{error}</Alert>}
    </Box>
  );
}
