"use client";

import Box from "@mui/material/Box";
import { useEffect, useRef, type MouseEvent } from "react";
import Icon from "@/components/ui/Icon";
import { OUTCOME_TONE } from "@/lib/dgFormat";
import { STEPS, type StepKey, type StepState } from "@/lib/dgSteps";
import type { Outcome } from "@/lib/dgTypes";

const GRAD_DONE = "linear-gradient(135deg, #2DD67F, #00A59E)";
const GRAD_CURRENT = "linear-gradient(135deg, #0D998E, #006A63)";

/**
 * The five assessment steps as links (`?step=<key>`): number or tick, label, sub-label. Plain clicks switch steps
 * in place through `onSelect`; the links still work in a new tab. Below ~1000px the sub-labels go, below ~760px
 * only the current step keeps its label and the bar scrolls sideways.
 */
export default function Stepper({
  state, current, outcome, onSelect,
}: {
  state: StepState;
  current: StepKey;
  outcome?: Outcome | null;
  onSelect: (step: StepKey) => void;
}) {
  const list = useRef<HTMLOListElement>(null);

  // Centre the current step inside the bar when it scrolls sideways (phones). Only the bar scrolls, never the page.
  useEffect(() => {
    const ol = list.current;
    const el = ol?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!ol || !el || ol.scrollWidth <= ol.clientWidth) return;
    ol.scrollTo({ left: el.offsetLeft - (ol.clientWidth - el.offsetWidth) / 2 });
  }, [current]);

  const click = (k: StepKey) => (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onSelect(k);
  };

  return (
    <Box
      component="nav"
      aria-label="Assessment steps"
      sx={{
        containerType: "inline-size", containerName: "steps", minWidth: 0,
        bgcolor: "var(--surface)", border: "1px solid var(--border)", borderRadius: "16px",
        boxShadow: "0 1px 2px rgba(7,23,28,.04)",
      }}
    >
      <Box
        component="ol"
        ref={list}
        sx={{
          position: "relative", listStyle: "none", m: 0, p: 1, display: "flex", alignItems: "center", overflowX: "auto", scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          "@container steps (max-width: 760px)": { p: 0.75 },
        }}
      >
        {STEPS.map(({ key, label }, i) => {
          const cur = key === current;
          const done = state.done[key];
          const reached = done || cur;
          const sub = state.sub[key];
          const subColor = key === "results" && outcome ? `var(--${OUTCOME_TONE[outcome]})` : cur ? "var(--link)" : "var(--muted)";
          return (
            <Box
              component="li"
              key={key}
              data-reached={reached || undefined}
              sx={{
                display: "flex", alignItems: "center", flex: i === 0 ? "none" : "1 0 auto", minWidth: 0,
                ...(i > 0 && {
                  "&::before": {
                    content: '""', flex: "1 1 24px", minWidth: 16, height: 2, mx: 0.75, borderRadius: 2,
                    background: reached ? GRAD_DONE : "var(--border)",
                    transition: "background .4s var(--ease)",
                  },
                  "@container steps (max-width: 760px)": { "&::before": { minWidth: 10, mx: 0.5 } },
                }),
              }}
            >
              <Box
                component="a"
                href={`?step=${key}`}
                onClick={click(key)}
                aria-current={cur ? "step" : undefined}
                aria-label={`${label}: ${sub}`}
                title={`${label}: ${sub}`}
                sx={{
                  flex: "none", display: "flex", alignItems: "center", gap: 1.25, py: 1, pl: 1, pr: 1.75, borderRadius: "12px",
                  color: "var(--muted)", textDecoration: "none", cursor: "pointer", scrollSnapAlign: "center",
                  transition: "background-color .2s var(--ease), box-shadow .2s var(--ease), transform .2s var(--ease)",
                  "&:hover": { bgcolor: "var(--subtle)" },
                  "&:active": { transform: "scale(.98)" },
                  "&:focus-visible": { outline: "none", boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 35%, transparent)" },
                  ...(cur && {
                    bgcolor: "color-mix(in srgb, var(--link) 8%, transparent)",
                    boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--link) 28%, transparent)",
                    "&:hover": { bgcolor: "color-mix(in srgb, var(--link) 11%, transparent)" },
                  }),
                  "@container steps (max-width: 760px)": { py: 0.5, pl: 0.5, pr: cur ? 1.25 : 0.5, gap: 1 },
                }}
              >
                <Box
                  component="span"
                  aria-hidden
                  sx={{
                    flex: "none", width: 32, height: 32, borderRadius: "50%", display: "grid", placeItems: "center",
                    fontSize: 13, fontWeight: 750, fontVariantNumeric: "tabular-nums",
                    color: "var(--muted)", bgcolor: "var(--subtle)", border: "1.5px solid var(--border-strong)",
                    transition: "background .25s var(--ease), border-color .25s var(--ease), color .25s var(--ease), box-shadow .25s var(--ease)",
                    ...(done && !cur && { color: "#fff", borderColor: "transparent", background: GRAD_DONE, boxShadow: "0 4px 10px rgba(0,165,158,.25)" }),
                    ...(cur && {
                      color: "#fff", borderColor: "transparent", background: GRAD_CURRENT,
                      boxShadow: "0 0 0 4px color-mix(in srgb, var(--link) 18%, transparent), 0 6px 14px rgba(0,119,111,.3)",
                    }),
                    "@container steps (max-width: 760px)": { width: 28, height: 28, fontSize: 12 },
                  }}
                >
                  {done && !cur ? <Icon name="check" size={16} strokeWidth={2.8} /> : i + 1}
                </Box>
                <Box
                  component="span"
                  sx={{
                    display: "grid", gap: "1px", whiteSpace: "nowrap", textAlign: "left",
                    "@container steps (max-width: 760px)": { display: cur ? "grid" : "none" },
                  }}
                >
                  <Box component="span" sx={{ fontSize: 14, lineHeight: 1.3, fontWeight: cur ? 750 : 650, color: cur ? "var(--heading)" : "var(--text)" }}>
                    {label}
                  </Box>
                  <Box
                    component="span"
                    sx={{
                      fontSize: 11.5, lineHeight: 1.3, fontWeight: 550, color: subColor,
                      "@container steps (max-width: 1000px)": { display: "none" },
                    }}
                  >
                    {sub}
                  </Box>
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
