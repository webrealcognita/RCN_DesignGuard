"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Dialog from "@mui/material/Dialog";
import type { ReactNode } from "react";
import AppButton from "@/components/ui/AppButton";
import Icon, { type IconName } from "@/components/ui/Icon";

/** Modal for one gate action: what it does, the fields it needs, who it is recorded against. */
export default function ActionDialog({
  open, title, body, children, confirmLabel, icon = "shieldCheck", danger, busy, error, userName, canConfirm = true, onClose, onConfirm,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  icon?: IconName;
  danger?: boolean;
  busy: boolean;
  error: string | null;
  userName?: string;
  canConfirm?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const tone = danger ? "fail" : "teal";
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      aria-labelledby="qg-dialog-title"
      PaperProps={{
        sx: {
          m: 2, width: "min(560px, calc(100% - 32px))", borderRadius: "16px", bgcolor: "var(--surface)", backgroundImage: "none",
          border: "1px solid var(--border)", boxShadow: "0 30px 70px rgba(7,23,28,.28)", p: { xs: 2.5, sm: 3 },
        },
      }}
    >
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); if (canConfirm) onConfirm(); }}>
        <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
          <Box sx={{ width: 40, height: 40, flex: "none", borderRadius: "12px", display: "grid", placeItems: "center", color: `var(--${tone})`, bgcolor: `color-mix(in srgb, var(--${tone}) 12%, transparent)` }}>
            <Icon name={icon} size={20} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Box component="h2" id="qg-dialog-title" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>{title}</Box>
            <Box sx={{ mt: 0.75, fontSize: 14, lineHeight: 1.55, color: "var(--muted)" }}>{body}</Box>
          </Box>
        </Box>
        {children && <Box sx={{ mt: 2.5, display: "grid", gap: 2 }}>{children}</Box>}
        {userName && (
          <Box sx={{ mt: 2, fontSize: 13, color: "var(--muted)" }}>
            Recorded against <Box component="b" sx={{ color: "var(--text)" }}>{userName}</Box>.
          </Box>
        )}
        {error && <Alert severity="error" role="alert" sx={{ mt: 2 }}>{error}</Alert>}
        <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
          <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
          <AppButton type="submit" variant={danger ? "danger" : "primary"} loading={busy} disabled={!canConfirm}>{confirmLabel}</AppButton>
        </Box>
      </Box>
    </Dialog>
  );
}
