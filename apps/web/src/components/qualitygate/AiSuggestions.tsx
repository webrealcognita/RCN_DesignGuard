"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { confidenceLabel, isRunning, notReadText, runProgress } from "@/lib/qgAi";
import type { AiSuggestion } from "@/lib/qgTypes";
import Chip from "./Chip";
import { has, type PanelProps } from "./types";

const CONF_COLOR = { High: "var(--pass)", Medium: "var(--review)", Low: "var(--muted)" } as const;

const decidedLine = (list: AiSuggestion[]): string => {
  const n = (s: AiSuggestion["status"]) => list.filter((x) => x.status === s).length;
  const parts = [
    n("ADDED") ? `${n("ADDED")} added` : "",
    n("DISMISSED") ? `${n("DISMISSED")} dismissed` : "",
    n("CLOSED") ? `${n("CLOSED")} closed` : "",
  ].filter(Boolean);
  return parts.join(", ");
};

/** Redlines the AI found that the rules scan did not. A person adds or dismisses each one; nothing joins the register on its own. */
export default function AiSuggestions({ round, perms, act }: PanelProps) {
  const ai = round.ai;
  const run = ai.runs.read;
  const running = isRunning(run);
  const pending = ai.suggestions.filter((s) => s.status === "PENDING");
  const decided = ai.suggestions.filter((s) => s.status !== "PENDING");
  if (ai.suggestions.length === 0 && !run) return null;

  const canDecide = round.status === "INTAKE_REVIEW" && has(perms, "qg.intake");
  const canRead = ai.available && canDecide && !running;
  const showError = !!act.error && (act.errorPath === "ai/read" || act.errorPath === "ai/stop:read" || act.errorPath?.startsWith("suggestions/"));
  const decide = (id: string, verb: "add" | "dismiss") => act.run(`suggestions/${id}/${verb}`);
  const notRead = notReadText(run);

  return (
    <Box component="section" aria-label="Suggested by AI" sx={{ display: "grid", gap: 1.25, p: 2, borderRadius: "12px", border: "1px dashed var(--border)", bgcolor: "var(--subtle)" }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
        <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
          <Box component="h3" sx={{ m: 0, fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>Suggested by AI</Box>
          <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>The AI may be wrong. Add only what you checked on the sheet.</Box>
        </Box>
        {running && (
          <AppButton size="small" loading={act.busy === "ai/stop:read"} onClick={() => act.run("ai/stop", { kind: "read" }, "POST", "ai/stop:read")}
            startIcon={<Icon name="x" size={15} />}>Stop</AppButton>
        )}
        {canRead && (
          <AppButton size="small" loading={act.busy === "ai/read"} onClick={() => act.run("ai/read")} startIcon={<Icon name="play" size={14} />}>
            Read again with AI
          </AppButton>
        )}
      </Box>

      {running && run && (
        <Box role="status" sx={{ fontSize: 13, color: "var(--text)" }}>
          {runProgress(run)}
          {run.done === 0 && (
            <Box component="span" sx={{ display: "block", fontSize: 12, color: "var(--muted)" }}>
              Waiting for the AI to finish another round may delay this.
            </Box>
          )}
        </Box>
      )}
      {notRead && <Alert severity="warning">{notRead}</Alert>}
      {run?.status === "FAILED" && <Alert severity="warning">The AI reading stopped: {run.error ?? "no reason given."}</Alert>}
      {showError && <Alert severity="error" role="alert">{act.error}</Alert>}

      {pending.length > 0 && (
        <Box component="ul" aria-label="Undecided AI suggestions" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
          {pending.map((s) => {
            const label = confidenceLabel(s.confidence);
            return (
              <Box component="li" key={s.id} sx={{ display: "grid", gap: 0.75, p: 1.5, borderRadius: "10px", bgcolor: "var(--surface)", border: "1px solid var(--border)", minWidth: 0 }}>
                <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
                  <Chip color="var(--link)">Sheet {s.page}</Chip>
                  <Chip color={CONF_COLOR[label as keyof typeof CONF_COLOR]}>{label} confidence</Chip>
                  <Box component="span" sx={{ fontSize: 12, color: "var(--muted)", overflowWrap: "anywhere" }}>{s.source_file}</Box>
                </Box>
                <Box sx={{ fontSize: 14, fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{s.description}</Box>
                {s.evidence && s.evidence !== s.description && (
                  <Box sx={{ fontSize: 12.5, color: "var(--muted)", fontStyle: "italic", overflowWrap: "anywhere" }}>“{s.evidence}”</Box>
                )}
                {canDecide && (
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    <AppButton size="small" variant="primary" disabled={!!act.busy} loading={act.busy === `suggestions/${s.id}/add`}
                      onClick={() => decide(s.id, "add")} startIcon={<Icon name="check" size={15} strokeWidth={2.4} />}>
                      Add to register
                    </AppButton>
                    <AppButton size="small" disabled={!!act.busy} loading={act.busy === `suggestions/${s.id}/dismiss`}
                      onClick={() => decide(s.id, "dismiss")}>
                      Dismiss
                    </AppButton>
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      )}
      {decided.length > 0 && <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{decidedLine(decided)}</Box>}
    </Box>
  );
}
