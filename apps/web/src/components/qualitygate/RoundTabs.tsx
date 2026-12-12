"use client";

import Box from "@mui/material/Box";
import { useRef, type KeyboardEvent } from "react";
import { phoneSpan } from "@/components/designguard/SectionTabs";

export type TabDef = { key: string; label: string; count?: number; dot?: boolean };

/** Underline strip once the card is wide enough for every label (container query: the width left depends on the
 * sidebar as well as the screen); narrower, a grid of pills, so no tab is ever scrolled out of sight. */
const STRIP = "@container (min-width: 900px)";
export default function RoundTabs({ tabs, current, onChange }: { tabs: TabDef[]; current: string; onChange: (k: string) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = (i + d + tabs.length) % tabs.length;
    onChange(tabs[j].key);
    refs.current[j]?.focus();
  };
  return (
    <Box sx={{ containerType: "inline-size" }}>
      <Box
        role="tablist"
        aria-label="Round sections"
        sx={{
          display: "grid", gap: 0.5, gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
          p: 0.5, borderRadius: "14px", bgcolor: "var(--subtle)", border: "1px solid var(--border)",
          [STRIP]: { display: "flex", p: 0, borderRadius: 0, bgcolor: "transparent", border: 0, borderBottom: "1px solid var(--border)" },
        }}
      >
        {tabs.map((t, i) => {
          const on = t.key === current;
          return (
            <Box
              key={t.key}
              component="button"
              type="button"
              role="tab"
              id={`qg-tab-${t.key}`}
              aria-selected={on}
              aria-controls={`qg-panel-${t.key}`}
              tabIndex={on ? 0 : -1}
              ref={(el: HTMLButtonElement | null) => { refs.current[i] = el; }}
              onClick={() => onChange(t.key)}
              onKeyDown={(e: KeyboardEvent) => onKey(e, i)}
              sx={{
                flex: "none", gridColumn: `span ${phoneSpan(tabs.length, i)}`, px: 1, height: 40,
                display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 0.75, cursor: "pointer", font: "inherit",
                fontSize: 13, fontWeight: on ? 750 : 600, whiteSpace: "normal", lineHeight: 1.2, textAlign: "center",
                color: on ? "var(--heading)" : "var(--muted)", bgcolor: on ? "var(--surface)" : "transparent",
                border: 0, borderRadius: "10px",
                boxShadow: on ? "0 1px 2px rgba(15,23,42,.08), inset 0 0 0 1px var(--border)" : "none",
                [STRIP]: {
                  gridColumn: "auto", px: 1.75, height: 46, fontSize: 14.5, whiteSpace: "nowrap", bgcolor: "transparent", borderRadius: 0,
                  mb: "-1px", borderBottom: "2px solid", borderBottomColor: on ? "var(--teal)" : "transparent", boxShadow: "none",
                },
                transition: "color .15s var(--ease), border-color .15s var(--ease)",
                "&:hover": { color: "var(--heading)" }, "&:focus-visible": { outline: "2px solid var(--teal)", outlineOffset: -2, borderRadius: "6px" },
              }}
            >
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <Box component="span" sx={{ display: { xs: "none", sm: "inline-grid" }, placeItems: "center", minWidth: 20, height: 20, px: 0.625, borderRadius: 999, fontSize: 11.5, fontWeight: 800, color: on ? "#fff" : "var(--muted)", bgcolor: on ? "var(--teal)" : "var(--chip)", fontVariantNumeric: "tabular-nums" }}>
                  {t.count}
                </Box>
              )}
              {t.dot && <Box component="span" aria-label="needs attention" sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: "var(--verify)", flex: "none" }} />}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
