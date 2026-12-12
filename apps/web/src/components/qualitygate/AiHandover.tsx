"use client";

import Box from "@mui/material/Box";
import StatusTag from "@/components/designguard/StatusTag";
import { handoverControls } from "@/lib/qgAi";
import AiNotePanel from "./AiNotePanel";
import type { PanelProps } from "./types";

const h4 = { m: 0, fontSize: 13.5, fontWeight: 800, color: "var(--heading)" } as const;

/**
 * AI Team Leader handover: a summary, one line per open check (C# as in the completion report) and handover notes.
 * The Team Leader asks for it; it never changes a check result or the Team Leader's decision.
 */
export default function AiHandover({ round, perms, act }: PanelProps) {
  const h = round.ai.notes.handover?.payload;
  return (
    <AiNotePanel
      kind="handover"
      title="AI Team Leader handover"
      caption="AI suggestion — a person decides. It never changes a check result or approves the round."
      generateLabel="Generate handover"
      empty="No AI handover yet."
      ctl={handoverControls(round, perms)}
      round={round}
      act={act}
    >
      {h && (
        <>
          <Box sx={{ fontSize: 13.5, lineHeight: 1.55, color: "var(--text)", overflowWrap: "anywhere" }}>{h.summary}</Box>
          {h.risks.length > 0 && (
            <Box sx={{ display: "grid", gap: 0.75 }}>
              <Box component="h4" sx={h4}>Open checks</Box>
              <Box component="ul" aria-label="Open checks" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 0.75 }}>
                {h.risks.map((r, i) => (
                  <Box component="li" key={`${r.check_ref}-${i}`} sx={{ display: "flex", alignItems: "flex-start", gap: 1, p: 1.25, borderRadius: "10px", bgcolor: "var(--surface)", border: "1px solid var(--border)", minWidth: 0 }}>
                    <StatusTag status={r.result} />
                    <Box sx={{ minWidth: 0, fontSize: 13.5, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                      <Box component="span" sx={{ fontWeight: 750, color: "var(--heading)" }}>{r.check_ref} · {r.title}</Box>
                      <Box component="span" sx={{ display: "block", color: "var(--text)" }}>{r.action}</Box>
                    </Box>
                  </Box>
                ))}
              </Box>
            </Box>
          )}
          {h.handover.length > 0 && (
            <Box sx={{ display: "grid", gap: 0.5 }}>
              <Box component="h4" sx={h4}>Handover</Box>
              <Box component="ul" sx={{ m: 0, pl: 2.25, fontSize: 13.5, lineHeight: 1.55, color: "var(--text)", overflowWrap: "anywhere" }}>
                {h.handover.map((line, i) => <li key={i}>{line}</li>)}
              </Box>
            </Box>
          )}
        </>
      )}
    </AiNotePanel>
  );
}
