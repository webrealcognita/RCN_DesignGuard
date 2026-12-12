"use client";

import Box from "@mui/material/Box";
import { useRef, type KeyboardEvent } from "react";
import { phoneSpan } from "@/components/designguard/SectionTabs";

export type TabDef = { key: string; label: string; count?: number; dot?: boolean };

/** Tab strip (WAI-ARIA tabs, arrow keys move); phones get a grid of pills so every label shows in full. */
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
    <Box
      role="tablist"
      aria-label="Round sections"
      sx={{
        gap: 0.5, scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" },
        display: { xs: "grid", md: "flex" }, gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
        p: { xs: 0.5, md: 0 }, borderRadius: { xs: "14px", md: 0 }, bgcolor: { xs: "var(--subtle)", md: "transparent" },
        border: { xs: "1px solid var(--border)", md: 0 }, borderBottom: { md: "1px solid var(--border)" }, overflowX: { md: "auto" },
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
              flex: "none", gridColumn: { xs: `span ${phoneSpan(tabs.length, i)}`, md: "auto" }, px: { xs: 1, md: 1.75 }, height: { xs: 40, md: 46 },
              display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 0.75, cursor: "pointer", font: "inherit",
              fontSize: { xs: 13, md: 14.5 }, fontWeight: on ? 750 : 600, whiteSpace: { xs: "normal", md: "nowrap" }, lineHeight: 1.2, textAlign: "center",
              color: on ? "var(--heading)" : "var(--muted)", bgcolor: { xs: on ? "var(--surface)" : "transparent", md: "transparent" },
              border: 0, borderRadius: { xs: "10px", md: 0 }, mb: { md: "-1px" }, borderBottom: { xs: 0, md: "2px solid" },
              borderBottomColor: { md: on ? "var(--teal)" : "transparent" },
              boxShadow: { xs: on ? "0 1px 2px rgba(15,23,42,.08), inset 0 0 0 1px var(--border)" : "none", md: "none" },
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
  );
}
