import Box from "@mui/material/Box";
import Icon from "@/components/ui/Icon";
import { STAGES, stageIndex, stageState } from "@/lib/qgSteps";
import type { RoundStatus } from "@/lib/qgTypes";
import ProgressBar from "./ProgressBar";

/** The seven gates: done, current, to do. Phones get one line ("Stage 3 of 7 · Drafting") and a bar. */
export default function RoundStepper({ status, readyToVerify }: { status: RoundStatus; readyToVerify: boolean }) {
  const cur = stageIndex(status, readyToVerify);
  const doneCount = status === "CLOSED" ? STAGES.length : cur;
  return (
    <Box component="nav" aria-label="Quality Gate stages">
      <Box sx={{ display: { xs: "grid", md: "none" }, gap: 1 }}>
        <Box sx={{ fontSize: 13.5, fontWeight: 700, color: "var(--heading)" }}>
          {status === "CLOSED" ? "All seven gates complete" : `Stage ${cur + 1} of ${STAGES.length} · ${STAGES[cur].label}`}
        </Box>
        <ProgressBar done={doneCount} total={STAGES.length} label="stages complete" />
      </Box>
      <Box component="ol" sx={{ display: { xs: "none", md: "grid" }, gridTemplateColumns: `repeat(${STAGES.length}, minmax(0, 1fr))`, m: 0, p: 0, listStyle: "none" }}>
        {STAGES.map((st, i) => {
          const state = stageState(status, i, readyToVerify);
          const color = state === "todo" ? "var(--border-strong)" : "var(--teal)";
          return (
            <Box
              component="li"
              key={st.key}
              aria-current={state === "current" ? "step" : undefined}
              sx={{ position: "relative", display: "grid", justifyItems: "center", gap: 1, textAlign: "center", px: 0.5 }}
            >
              {i > 0 && (
                <Box aria-hidden sx={{ position: "absolute", top: 15, right: "50%", width: "100%", height: 2, zIndex: 0,
                  bgcolor: stageState(status, i - 1, readyToVerify) === "done" ? "var(--teal)" : "var(--border)" }} />
              )}
              <Box
                aria-hidden
                sx={{
                  position: "relative", zIndex: 1, width: 32, height: 32, borderRadius: "50%", display: "grid", placeItems: "center",
                  fontSize: 13, fontWeight: 800, fontVariantNumeric: "tabular-nums",
                  color: state === "done" ? "#fff" : state === "current" ? "var(--teal)" : "var(--muted)",
                  bgcolor: state === "done" ? "var(--teal)" : "var(--surface)",
                  border: `2px solid ${color}`,
                  boxShadow: state === "current" ? "0 0 0 5px color-mix(in srgb, var(--teal) 16%, transparent)" : "none",
                }}
              >
                {state === "done" ? <Icon name="check" size={16} strokeWidth={2.6} /> : i + 1}
              </Box>
              <Box sx={{ fontSize: 12.5, lineHeight: 1.3, fontWeight: state === "current" ? 750 : 600, color: state === "todo" ? "var(--muted)" : "var(--heading)" }}>
                {st.label}
                <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                  {state === "done" ? " (done)" : state === "current" ? " (current)" : ""}
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
