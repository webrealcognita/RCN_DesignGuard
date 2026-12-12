import Box from "@mui/material/Box";
import { ago, eventText } from "@/lib/qgFormat";
import type { PanelProps } from "./types";

/** The round's history, newest first: who did what, when. */
export default function ActivityPanel({ round }: PanelProps) {
  if (round.events.length === 0) return <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No activity yet.</Box>;
  return (
    <Box component="ol" aria-label="Round history" sx={{ m: 0, p: 0, listStyle: "none", display: "grid" }}>
      {round.events.map((e, i) => {
        const text = eventText(e.kind);
        const startsWithActor = /^[A-Z]/.test(text);
        return (
          <Box component="li" key={e.id} sx={{ display: "grid", gridTemplateColumns: "16px minmax(0, 1fr)", columnGap: 1.5, position: "relative", pb: i === round.events.length - 1 ? 0 : 2 }}>
            {i < round.events.length - 1 && <Box aria-hidden sx={{ position: "absolute", left: 7, top: 14, bottom: 0, width: "2px", bgcolor: "var(--border)" }} />}
            <Box aria-hidden sx={{ mt: "4px", width: 12, height: 12, borderRadius: "50%", bgcolor: i === 0 ? "var(--teal)" : "var(--surface)", border: "2px solid", borderColor: i === 0 ? "var(--teal)" : "var(--border-strong)", zIndex: 1, ml: "1px" }} />
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ fontSize: 13.5, lineHeight: 1.45, color: "var(--text)", overflowWrap: "anywhere" }}>
                {startsWithActor ? text : (<><Box component="span" sx={{ fontWeight: 700, color: "var(--heading)" }}>{e.actor_name}</Box> {text}</>)}
              </Box>
              <Box sx={{ fontSize: 12, color: "var(--muted)" }}><span suppressHydrationWarning>{ago(e.ts)}</span></Box>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
