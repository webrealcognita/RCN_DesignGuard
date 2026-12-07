"use client";

import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import EmptyState from "@/components/ui/EmptyState";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { useToast } from "@/components/ui/Toast";
import { updateActionRequest } from "@/lib/dgClient";
import { actionCounts } from "@/lib/dgActions";
import { ACTION_STAGES, type DgAction } from "@/lib/dgTypes";
import ActionCard, { type ActionPatch } from "./ActionCard";

/** An action from GET /api/actions plus the job its project belongs to. */
export type BoardAction = DgAction & { job_ref?: string | null };

/** Five stage columns of tracked actions. Moves go through the platform proxy; the engine's refusals show as a toast. */
export default function ActionsBoard({
  initial, canAssess, canSignoff,
}: {
  initial: BoardAction[];
  canAssess: boolean;
  canSignoff: boolean;
}) {
  const router = useRouter();
  const [toast, show] = useToast();
  const [, startRefresh] = useTransition();
  const [actions, setActions] = useState(initial);
  useEffect(() => setActions(initial), [initial]);

  const move = useCallback(
    async (a: DgAction, patch: ActionPatch): Promise<string | null> => {
      if (!a.project_id) return "This action has no project.";
      const res = await updateActionRequest(a.project_id, a.id, patch);
      if ("error" in res) {
        show(res.error, "error");
        return res.error;
      }
      setActions((list) => list.map((x) => (x.id === a.id && x.project_id === a.project_id ? { ...x, ...res.action } : x)));
      show(patch.status !== a.status ? `Moved to ${patch.status}` : "Owner saved");
      startRefresh(() => router.refresh());
      return null;
    },
    [router, show],
  );

  const counts = actionCounts(actions);
  if (actions.length === 0) {
    return (
      <SectionCard title="Tracked actions">
        <EmptyState
          icon="shieldCheck" title="Tracked actions will appear here"
          body="No tracked actions yet. Create one from a finding on a job's Results step."
        />
      </SectionCard>
    );
  }

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 1fr))" } }}>
        <KpiTile label="Open" value={counts.open} hint="Not yet closed" />
        <KpiTile label="Awaiting sign-off" value={counts.signoff} hint="Waiting for a reviewer" tone="VERIFY" />
        <KpiTile label="Closed" value={counts.closed} hint="Signed off by a reviewer" tone="PASS" />
      </Box>
      {/* Columns wrap by the board's own width (not the viewport), so no stage is ever cut off. */}
      <Box sx={{ containerType: "inline-size", minWidth: 0 }}>
      <Box
        sx={{
          display: "grid", gap: 2, alignItems: "start", gridTemplateColumns: "minmax(0, 1fr)",
          "@container (min-width: 440px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
          "@container (min-width: 680px)": { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
          "@container (min-width: 1060px)": { gridTemplateColumns: "repeat(5, minmax(0, 1fr))" },
        }}
      >
        {ACTION_STAGES.map((stage) => {
          const col = actions.filter((a) => a.status === stage);
          return (
            <Box
              key={stage}
              component="section"
              aria-label={`${stage}, ${col.length}`}
              sx={{ minWidth: 0, display: "grid", gap: 1.5, alignContent: "start", p: 1.5, borderRadius: "14px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}
            >
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, px: 0.5, pt: 0.5 }}>
                <Box component="h2" sx={{ m: 0, fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>{stage}</Box>
                <Box
                  component="span"
                  sx={{
                    minWidth: 24, height: 24, px: 0.75, display: "inline-grid", placeItems: "center", borderRadius: 999, fontSize: 12.5,
                    fontWeight: 800, fontVariantNumeric: "tabular-nums", color: "var(--muted)", bgcolor: "var(--surface)", border: "1px solid var(--border)",
                  }}
                >
                  {col.length}
                </Box>
              </Box>
              {col.length === 0 ? (
                <Box sx={{ py: 2.5, textAlign: "center", fontSize: 13, color: "var(--muted)", border: "1px dashed var(--border-strong)", borderRadius: "12px" }}>
                  Nothing here
                </Box>
              ) : (
                col.map((a) => (
                  <ActionCard key={`${a.project_id}-${a.id}`} action={a} jobRef={a.job_ref} canAssess={canAssess} canSignoff={canSignoff} onMove={move} />
                ))
              )}
            </Box>
          );
        })}
      </Box>
      </Box>
      {toast}
    </Box>
  );
}
