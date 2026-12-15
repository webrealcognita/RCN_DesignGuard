"use client";

import OutlinedInput from "@mui/material/OutlinedInput";
import { useCallback, useEffect, useState } from "react";
import { numText } from "@/components/estimating/shared";
import { FormField, fieldSx } from "@/components/ui/fields";
import { parseNum } from "@/lib/estFormat";
import type { CheckStatus, DesignStatus } from "@/lib/l2hTypes";

/**
 * Calls the Land-to-Home proxy (`/api/land-to-home/<path>`, or a full `/api/...` path) and returns the JSON,
 * or null with `error` set to the engine's plain-sentence message.
 */
export function useL2hCall() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const call = useCallback(async <T,>(path: string, body?: unknown, method = "POST", tag = path): Promise<T | null> => {
    setBusy(tag);
    setError(null);
    try {
      const url = path.startsWith("/api/") ? path : `/api/land-to-home/${path}`;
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
      setError("Land-to-Home could not be reached. Check the connection and try again.");
      return null;
    } finally {
      setBusy(null);
    }
  }, []);
  return { call, busy, error, setError };
}

/** A number box: keeps the typed text, reports the number (null when blank) or `bad` when it is not a number. */
export function NumField({ id, label, value, onChange, onBad, disabled, hint }: {
  id: string; label: string; value: number | null | undefined; onChange: (n: number | null) => void;
  onBad: (id: string, bad: boolean) => void; disabled?: boolean; hint?: string;
}) {
  const [text, setText] = useState(numText(value));
  useEffect(() => {
    setText((t) => (parseNum(t) === (value ?? null) ? t : numText(value)));
  }, [value]);
  const bad = parseNum(text) === undefined;
  return (
    <FormField id={id} label={label} hint={bad ? "Type a number." : hint}>
      <OutlinedInput
        id={id} value={text} disabled={disabled} error={bad} inputProps={{ inputMode: "decimal", maxLength: 20 }}
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const n = parseNum(t);
          onBad(id, n === undefined);
          if (n !== undefined) onChange(n);
        }}
        sx={fieldSx}
      />
    </FormField>
  );
}

export const DESIGN_COLOR: Record<DesignStatus, string> = {
  FITS: "var(--pass)", OVER_BUDGET: "var(--review)", RETAINING_REVIEW: "var(--review)", NOT_SUITABLE: "var(--fail)",
};
export const CHECK_COLOR: Record<CheckStatus, string> = {
  PASS: "var(--pass)", FAIL: "var(--fail)", REVIEW: "var(--review)", VERIFY: "var(--verify)",
};
export const CHECK_TEXT: Record<CheckStatus, string> = {
  PASS: "Meets the limit", FAIL: "Breach (validated rule)", REVIEW: "Review", VERIFY: "Verify",
};

export const grid = (min = 220) => ({ display: "grid", gap: 2, gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))` });
