"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";

export type Segment<K extends string> = { key: K; label: string; count?: number };

/** Pill segments (All / Draft / ...) as toggle buttons; exactly one is active. */
export default function Segments<K extends string>({
  label, segments, value, onChange,
}: {
  label: string;
  segments: Segment<K>[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <Box role="group" aria-label={label} sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
      {segments.map((s) => {
        const on = s.key === value;
        return (
          <ButtonBase
            key={s.key}
            onClick={() => onChange(s.key)}
            aria-pressed={on}
            sx={{
              height: 36, px: 1.75, gap: 0.75, borderRadius: 999, fontSize: 13.5, fontWeight: 700, whiteSpace: "nowrap", flex: "none",
              color: on ? "var(--link)" : "var(--text)",
              bgcolor: on ? "color-mix(in srgb, var(--link) 10%, transparent)" : "var(--surface)",
              boxShadow: `inset 0 0 0 1px ${on ? "color-mix(in srgb, var(--link) 45%, transparent)" : "var(--border-strong)"}`,
              transition: "background-color .15s var(--ease), box-shadow .15s var(--ease), color .15s var(--ease)",
              "&:hover": { bgcolor: "color-mix(in srgb, var(--link) 7%, var(--surface))" },
              "&.Mui-focusVisible": { outline: "2px solid var(--teal)", outlineOffset: 2 },
            }}
          >
            {s.label}
            {s.count !== undefined && <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 800 }}>{s.count}</Box>}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
