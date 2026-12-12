"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import type { ReactNode } from "react";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { isRunning, runProgress, staleText, type AiNoteKind, type NoteControls } from "@/lib/qgAi";
import { ago } from "@/lib/qgFormat";
import AiStatusNotice from "./AiStatusNotice";
import KnowledgeRefs from "./KnowledgeRefs";
import type { PanelProps } from "./types";

/**
 * The frame of an advisory AI note (task plan, Team Leader handover): Generate / Regenerate, progress and Stop,
 * the run's error as the engine gave it, the out-of-date badge from the note's own status, and who asked for it.
 * `children` is the note's content; it renders only when a note exists.
 */
export default function AiNotePanel({
  kind, title, caption, generateLabel, empty, ctl, round, act, children,
}: Pick<PanelProps, "round" | "act"> & {
  kind: AiNoteKind;
  title: string;
  caption: string;
  generateLabel: string;
  /** Shown when there is no note and nothing running. */
  empty: string;
  ctl: NoteControls;
  children: ReactNode;
}) {
  const run = round.ai.runs[kind];
  const note = round.ai.notes[kind];
  const running = isRunning(run);
  const path = `ai/${kind}`;
  const stopTag = `ai/stop:${kind}`;
  const showError = !!act.error && (act.errorPath === path || act.errorPath === stopTag);
  const meta = note
    ? [
        note.model ?? note.provider,
        note.prompt_version && `prompt ${note.prompt_version}`,
        note.created_by_name && `asked by ${note.created_by_name}`,
      ].filter(Boolean).join(" · ")
    : "";

  return (
    <Box component="section" aria-label={title} sx={{ display: "grid", gap: 1.25, p: 2, borderRadius: "12px", border: "1px dashed var(--border)", bgcolor: "var(--subtle)", minWidth: 0 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
        <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
          <Box component="h3" sx={{ m: 0, fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>{title}</Box>
          <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{caption}</Box>
        </Box>
        {ctl.stop && (
          <AppButton size="small" loading={act.busy === stopTag} onClick={() => act.run("ai/stop", { kind }, "POST", stopTag)}
            startIcon={<Icon name="x" size={15} />}>
            Stop
          </AppButton>
        )}
        {ctl.generate && (
          <AppButton size="small" disabled={!!act.busy} loading={act.busy === path} onClick={() => act.run(path)}
            startIcon={<Icon name="play" size={14} />}>
            {note ? "Regenerate" : generateLabel}
          </AppButton>
        )}
      </Box>

      {ctl.offNotice && <AiStatusNotice status={{ ready: false, reason: round.ai.reason }} />}
      {running && run && (
        <Box role="status" sx={{ fontSize: 13, color: "var(--text)" }}>
          {runProgress(run)}
          <Box component="span" sx={{ display: "block", fontSize: 12, color: "var(--muted)" }}>
            It waits behind any other AI work, which may delay it.
          </Box>
        </Box>
      )}
      {run?.status === "FAILED" && <Alert severity="warning">{run.error ?? "The AI run failed."}</Alert>}
      {showError && <Alert severity="error" role="alert">{act.error}</Alert>}

      {note ? (
        <>
          {note.status === "STALE" && <Alert severity="warning" icon={<Icon name="alert" size={18} />}>{staleText(kind)}</Alert>}
          <Box sx={{ fontSize: 12, color: "var(--muted)", overflowWrap: "anywhere" }}>
            {meta}{meta ? " · " : ""}<span suppressHydrationWarning>{ago(note.created_at)}</span>
          </Box>
          <KnowledgeRefs refs={note.knowledge}
            label={kind === "handover" ? "Reviewed knowledge behind the AI check opinions" : undefined} />
          {children}
        </>
      ) : (
        !running && <Box sx={{ fontSize: 13, color: "var(--muted)" }}>{empty}</Box>
      )}
    </Box>
  );
}
