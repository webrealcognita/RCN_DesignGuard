"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { canCheckAgain, checkFailure } from "@/lib/qgAi";
import type { PanelProps } from "./types";

/**
 * A failed AI check run, where its progress lines were: the run's reason, and "Check again with AI" for those the
 * engine allows. The checks' own results are untouched; a new run replaces this notice with its progress.
 */
export default function AiCheckFailed({ round, perms, act }: Pick<PanelProps, "round" | "perms" | "act">) {
  const message = checkFailure(round.ai.runs.check);
  if (!message) return null;
  const retry = canCheckAgain(round, perms);
  return (
    <Box sx={{ display: "grid", gap: 1 }}>
      <Alert severity="warning" sx={{ "& .MuiAlert-message": { display: "grid", gap: 1, justifyItems: "start", minWidth: 0 } }}>
        <Box sx={{ overflowWrap: "anywhere" }}>{message}</Box>
        {retry && (
          <AppButton size="small" disabled={!!act.busy} loading={act.busy === "ai/check"} onClick={() => act.run("ai/check")}
            startIcon={<Icon name="play" size={14} />}>
            Check again with AI
          </AppButton>
        )}
      </Alert>
      {act.error && act.errorPath === "ai/check" && <Alert severity="error" role="alert">{act.error}</Alert>}
    </Box>
  );
}
