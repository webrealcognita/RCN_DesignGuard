"use client";

import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useCallback, useState, type ReactNode } from "react";
import { fieldSx } from "@/components/ui/fields";
import { tableSx } from "@/components/ui/TableScroll";

export { GuideSelect as EstSelect } from "@/components/designguard/guides/shared";

const cellSx = { ...fieldSx, height: 34, fontSize: 13.5, "& input": { py: 0.5, px: 1 } };

/**
 * Calls the AI Estimating proxy (`/api/estimating/<path>`, or a full `/api/...` path) and returns the JSON,
 * or null with `error` set to the engine's plain-sentence message.
 */
export function useEstCall() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const call = useCallback(async <T,>(path: string, body?: unknown, method = "POST", tag = path): Promise<T | null> => {
    setBusy(tag);
    setError(null);
    try {
      const url = path.startsWith("/api/") ? path : `/api/estimating/${path}`;
      const res = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const out = (await res.json().catch(() => ({}))) as T & { error?: string };
      if (!res.ok) {
        setError(out.error ?? "That did not work. Try again.");
        return null;
      }
      return out;
    } catch {
      setError("AI Estimating could not be reached. Check the connection and try again.");
      return null;
    } finally {
      setBusy(null);
    }
  }, []);
  return { call, busy, error, setError };
}

/** Compact text box for a table cell. */
export function CellInput({
  label, value, onChange, disabled, width = 96, align = "right", maxLength = 300,
}: {
  label: string; value: string; onChange: (v: string) => void; disabled?: boolean; width?: number | string;
  align?: "left" | "right"; maxLength?: number;
}) {
  return (
    <OutlinedInput
      value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
      inputProps={{ "aria-label": label, maxLength, style: { textAlign: align } }}
      sx={{ ...cellSx, width, minWidth: typeof width === "number" ? width : undefined }}
    />
  );
}

export function Tick({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Checkbox
      size="small" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
      inputProps={{ "aria-label": label }} sx={{ p: 0.5 }}
    />
  );
}

/** Card table with inputs in its cells: tighter rows, cells centred. */
export const denseTableSx = {
  ...tableSx,
  "& th, & td": { ...tableSx["& th, & td"], py: 0.75, verticalAlign: "middle" },
} as const;

/** Text for a number in an input: "" for nothing. */
export const numText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

/** Simple tab bar (buttons with tab roles); the panel is rendered by the caller. */
export function TabBar<K extends string>({ tabs, value, onChange, label }: {
  tabs: { key: K; label: string; badge?: ReactNode }[]; value: K; onChange: (k: K) => void; label: string;
}) {
  return (
    <Box
      role="tablist" aria-label={label}
      sx={{ display: "flex", gap: 0.5, overflowX: "auto", borderBottom: "1px solid var(--border)", mb: 2.5, pb: "1px" }}
    >
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <Box
            key={t.key} component="button" type="button" role="tab" aria-selected={on} id={`tab-${t.key}`}
            aria-controls={`panel-${t.key}`} onClick={() => onChange(t.key)}
            sx={{
              display: "inline-flex", alignItems: "center", gap: 0.75, border: 0, bgcolor: "transparent", cursor: "pointer",
              px: 1.5, py: 1.25, fontSize: 14, fontWeight: on ? 700 : 600, whiteSpace: "nowrap", font: "inherit",
              color: on ? "var(--heading)" : "var(--muted)", mb: "-2px",
              borderBottom: on ? "2px solid var(--teal)" : "2px solid transparent",
              "&:hover": { color: "var(--heading)" },
              "&:focus-visible": { outline: "none", boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 35%, transparent)", borderRadius: "8px" },
            }}
          >
            {t.label}
            {t.badge}
          </Box>
        );
      })}
    </Box>
  );
}

export function Count({ n, tone = "var(--review)" }: { n: number; tone?: string }) {
  if (!n) return null;
  return (
    <Box
      component="span"
      sx={{
        minWidth: 20, height: 20, px: 0.75, borderRadius: 999, display: "inline-grid", placeItems: "center", fontSize: 11.5,
        fontWeight: 800, color: tone, bgcolor: `color-mix(in srgb, ${tone} 12%, var(--surface))`,
      }}
    >
      {n}
    </Box>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Box sx={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.5 }}>{children}</Box>;
}

export function Row({ children, gap = 1.25 }: { children: ReactNode; gap?: number }) {
  return <Box sx={{ display: "flex", gap, flexWrap: "wrap", alignItems: "center" }}>{children}</Box>;
}
