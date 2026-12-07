"use client";

import Box from "@mui/material/Box";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { useToast } from "@/components/ui/Toast";
import { dgCall, guideCells, isDecided } from "@/lib/dgGuides";
import type { DgGuide } from "@/lib/dgTypes";
import { ConfirmDialog, useGuideAction } from "./shared";

export default function PublishTab({
  g, canPublish, refVerified, userName,
}: {
  g: DgGuide; canPublish: boolean; refVerified: boolean; userName: string;
}) {
  const [confirm, setConfirm] = useState(false);
  const [toast, show] = useToast();
  const { run, busy, error, setError } = useGuideAction();
  const cells = guideCells(g).filter((c) => c.res);
  const decided = cells.filter((c) => c.dec && (c.dec.decision === "accept" || c.dec.decision === "correct"));
  const undecided = cells.filter((c) => !isDecided(c));

  const publish = () =>
    void run(
      async () => {
        const r = await dgCall<{ published_rules: number }>(`guides/${encodeURIComponent(g.id)}/publish`, "POST", { by: "" });
        if (r.error) return r.error;
        show(`${r.data?.published_rules ?? 0} rules published`);
        return null;
      },
      () => setConfirm(false),
    );

  return (
    <>
      <SectionCard
        title="Publish verified rules"
        subtitle={`Decided figures that DesignGuard can measure on drawings (setbacks, wall and building height, lot size, frontage, site cover, open space, garage width) become validated rules for projects with authority ${g.authority_slug} and a matching density code. Other decided figures stay here as a verified checklist. Undecided figures are left out. Publishing again replaces the previous version (a backup is kept).`}
      >
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", mb: 2.5 }}>
          <KpiTile label="Decided" value={decided.length} tone="PASS" hint="Accepted or corrected" />
          <KpiTile label="Undecided" value={undecided.length} tone="REVIEW" hint="Left out of the published rules" />
        </Box>
        {undecided.length > 0 && (
          <Box sx={{ mb: 2.5, fontSize: 14, lineHeight: 1.6, color: "var(--muted)" }}>
            <Box component="b" sx={{ color: "var(--text)" }}>Undecided: </Box>
            {undecided.slice(0, 12).map((c) => `${c.r.sub || c.r.item} ${c.code}`).join(", ")}
            {undecided.length > 12 ? ` and ${undecided.length - 12} more` : ""}
          </Box>
        )}
        {cells.length === 0 && <Box sx={{ mb: 2.5, fontSize: 14, color: "var(--muted)" }}>Nothing to publish yet. Check the guide against the R-Codes first.</Box>}
        {canPublish ? (
          refVerified && decided.length > 0 ? (
            <AppButton variant="primary" onClick={() => { setError(null); setConfirm(true); }} startIcon={<Icon name="shieldCheck" size={18} />}>
              Publish verified rules
            </AppButton>
          ) : (
            <Box sx={{ fontSize: 13.5, color: "var(--muted)" }}>
              {!refVerified ? "Verify the R-Codes reference library, then decide at least one figure, to publish." : "Decide at least one figure (accept or correct) to publish."}
            </Box>
          )
        ) : (
          <Box sx={{ fontSize: 13.5, color: "var(--muted)" }}>Publishing needs the guide publish permission.</Box>
        )}
      </SectionCard>
      <ConfirmDialog
        open={confirm}
        title="Publish verified rules?"
        body={`Decided figures from ${g.name} become validated rules used on drawings for ${g.authority_slug}.`}
        confirmLabel="Publish"
        userName={userName}
        busy={busy}
        error={error}
        onClose={() => setConfirm(false)}
        onConfirm={publish}
      />
      {toast}
    </>
  );
}
