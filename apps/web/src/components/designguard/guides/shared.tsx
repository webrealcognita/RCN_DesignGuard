"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Dialog from "@mui/material/Dialog";
import MenuItem from "@mui/material/MenuItem";
import OutlinedInput from "@mui/material/OutlinedInput";
import Select from "@mui/material/Select";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition, type ReactNode } from "react";
import AppButton from "@/components/ui/AppButton";
import { FormField, menuProps, wrapSelectSx } from "@/components/ui/fields";
import Icon, { type IconName } from "@/components/ui/Icon";

function Chevron({ className }: { className?: string }) {
  return (
    <Box component="span" className={className} sx={{ display: "grid", pointerEvents: "none" }}>
      <Icon name="chevronDown" size={18} />
    </Box>
  );
}

export type Opt = { value: string; label: string };

/** Outlined select matching the DesignGuard details form. */
export function GuideSelect({
  id, label, value, options, onChange, disabled, compact,
}: {
  id: string;
  label: string;
  value: string;
  options: Opt[];
  onChange: (v: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const select = (
    <Select
      labelId={`${id}-label`}
      SelectDisplayProps={{ id, "aria-label": compact ? label : undefined } as object}
      value={value}
      displayEmpty
      disabled={disabled}
      onChange={(e) => onChange(String(e.target.value))}
      input={<OutlinedInput sx={compact ? { ...wrapSelectSx, minHeight: 36, fontSize: 14 } : wrapSelectSx} />}
      MenuProps={menuProps}
      IconComponent={Chevron}
    >
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>{o.label || "None"}</MenuItem>
      ))}
    </Select>
  );
  return compact ? select : <FormField id={id} label={label}>{select}</FormField>;
}

/**
 * Runs a write call and keeps the control busy until `router.refresh()` has landed, so the screen never shows
 * stale data after a click. `run` resolves with a readable error or null.
 */
export function useGuideAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [local, setLocal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (fn: () => Promise<string | null>, after?: () => void): Promise<boolean> => {
      setLocal(true);
      setError(null);
      const err = await fn();
      if (err) {
        setError(err);
        setLocal(false);
        return false;
      }
      start(() => {
        after?.();
        router.refresh();
      });
      setLocal(false);
      return true;
    },
    [router],
  );
  return { run, busy: local || pending, error, setError };
}

/** Confirmation naming the signed-in user as the reviewer; no name is typed. */
export function ConfirmDialog({
  open, title, body, confirmLabel, userName, danger, busy, error, icon = "shieldCheck", onClose, onConfirm,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  userName?: string;
  danger?: boolean;
  busy: boolean;
  error: string | null;
  icon?: IconName;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const tone = danger ? "fail" : "teal";
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      aria-labelledby="guide-confirm-title"
      PaperProps={{
        sx: {
          m: 2, width: "min(480px, calc(100% - 32px))", borderRadius: "16px", bgcolor: "var(--surface)", backgroundImage: "none",
          border: "1px solid var(--border)", boxShadow: "0 30px 70px rgba(7,23,28,.28)", p: { xs: 2.5, sm: 3 },
        },
      }}
    >
      <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
        <Box
          sx={{
            width: 40, height: 40, flex: "none", borderRadius: "12px", display: "grid", placeItems: "center",
            color: `var(--${tone})`, bgcolor: `color-mix(in srgb, var(--${tone}) 12%, transparent)`,
          }}
        >
          <Icon name={danger ? "trash" : icon} size={20} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Box component="h2" id="guide-confirm-title" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>
            {title}
          </Box>
          <Box component="p" sx={{ m: 0, mt: 0.75, fontSize: 14, lineHeight: 1.55, color: "var(--muted)" }}>{body}</Box>
          {userName && (
            <Box component="p" sx={{ m: 0, mt: 1.5, fontSize: 14, lineHeight: 1.55, color: "var(--text)" }}>
              This is recorded against <Box component="b">{userName}</Box>, the signed-in reviewer.
            </Box>
          )}
        </Box>
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        <AppButton variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={busy}>{confirmLabel}</AppButton>
      </Box>
    </Dialog>
  );
}
