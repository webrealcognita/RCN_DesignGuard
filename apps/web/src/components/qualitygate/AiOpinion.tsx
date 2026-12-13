import Box from "@mui/material/Box";
import { checkProgress, isRunning, opinionLabel } from "@/lib/qgAi";
import { ago } from "@/lib/qgFormat";
import type { AiRun, QgCheck } from "@/lib/qgTypes";
import Chip from "./Chip";
import KnowledgeRefs from "./KnowledgeRefs";

const COLOR = { PASS: "var(--pass)", FAIL: "var(--fail)", REVIEW: "var(--review)", SKIPPED: "var(--muted)" } as const;

/** The AI's opinion of one change check. Advice only: the check's own result and QA evidence stay as they are. */
export default function AiOpinion({ check, checks, run }: { check: QgCheck; checks: QgCheck[]; run: AiRun | null }) {
  const progress = run && isRunning(run) ? checkProgress(run, checks, check.id) : null;
  if (!check.ai_result && !progress) return null;
  const lines = (check.ai_evidence ?? "").split("\n").filter(Boolean);
  const box = { display: "grid", gap: 0.5, p: 1.25, borderRadius: "10px", bgcolor: "var(--subtle)", border: "1px dashed var(--border)", fontSize: 13, lineHeight: 1.5, minWidth: 0 } as const;
  if (!check.ai_result) return <Box sx={{ ...box, color: "var(--muted)" }}>{progress}</Box>;
  return (
    <Box sx={box}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
        <Chip color={COLOR[check.ai_result]}>{opinionLabel(check.ai_result)}</Chip>
        {check.ai_at && <Box component="span" suppressHydrationWarning sx={{ fontSize: 12, color: "var(--muted)" }}>{ago(check.ai_at)}</Box>}
      </Box>
      {check.ai_explanation && <Box sx={{ color: "var(--text)", overflowWrap: "anywhere" }}>{check.ai_explanation}</Box>}
      {lines.length > 0 && (
        <Box component="ul" sx={{ m: 0, pl: 2.25, color: "var(--muted)", overflowWrap: "anywhere" }}>
          {lines.map((l, i) => <li key={i}>{l}</li>)}
        </Box>
      )}
      {check.ai_compared && <Box sx={{ fontSize: 12, color: "var(--muted)", overflowWrap: "anywhere" }}>Compared: {check.ai_compared}</Box>}
      <KnowledgeRefs refs={check.ai_knowledge} />
    </Box>
  );
}
