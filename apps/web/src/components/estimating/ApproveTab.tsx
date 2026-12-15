"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import FormControlLabel from "@mui/material/FormControlLabel";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { EstCtx } from "@/components/estimating/EstimateWorkspace";
import { Muted, Row, Tick } from "@/components/estimating/shared";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";

export default function ApproveTab({ ctx, userId }: { ctx: EstCtx; userId: string }) {
  const { est, info, canEdit, canReview, busy, update, act, setEst } = ctx;
  const router = useRouter();
  const [checks, setChecks] = useState(est.doc.checks);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setChecks(est.doc.checks), [est.doc.checks]);

  const approved = est.status === "APPROVED";
  const blocks = est.result.issues.filter((i) => i.level === "block");
  const warns = est.result.issues.filter((i) => i.level === "warn");
  const changedChecks = Object.keys(info.checks).some((k) => !!checks[k] !== !!est.doc.checks[k]);
  const iEdited = est.editors.some((e) => e.id === userId);
  const why = approved ? null
    : est.training ? "Training examples can never be approved."
    : blocks.length ? "Resolve the items above first."
    : iEdited ? "You changed figures on this estimate, so another estimator approves it."
    : null;

  async function approve() {
    const out = await act("approve", { expected_version: est.version }, "approve");
    if (out) setEst(out);
  }
  async function remove() {
    const out = await act<{ deleted: string }>("", undefined, "delete", "DELETE");
    if (out) router.push("/estimating");
  }

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      <SectionCard title="Items to resolve" subtitle="Approval needs every blocking item cleared. Warnings are for the approver to weigh.">
        {est.result.issues.length === 0 ? <Muted>Nothing to resolve.</Muted> : (
          <Box sx={{ display: "grid", gap: 1 }}>
            {blocks.map((i, n) => <Alert key={`b${n}`} severity="error">{i.message}</Alert>)}
            {warns.map((i, n) => <Alert key={`w${n}`} severity="warning">{i.message}</Alert>)}
          </Box>
        )}
      </SectionCard>

      <SectionCard
        title="QA checks" subtitle="Tick each once done. Changing any figure clears them."
        actions={canEdit && !approved && (
          <AppButton variant="primary" onClick={() => update({ checks }, "checks")} disabled={!changedChecks || !!busy}>
            {busy === "checks" ? "Saving…" : "Save checks"}
          </AppButton>
        )}
      >
        <Box sx={{ display: "grid", gap: 0.5 }}>
          {Object.entries(info.checks).map(([k, text]) => (
            <FormControlLabel key={k} label={text}
              control={<Tick label={text} checked={!!checks[k]} disabled={!canEdit || approved} onChange={(v) => setChecks((c) => ({ ...c, [k]: v }))} />}
            />
          ))}
        </Box>
      </SectionCard>

      <SectionCard title="Approval" subtitle="An estimator who did not change the figures approves. Approval is recorded and sent to RDMS.">
        <Box sx={{ display: "grid", gap: 1.5 }}>
          {approved ? (
            <Alert severity="success">Approved by {est.approved_by} on {est.approved_at?.slice(0, 10)}.</Alert>
          ) : (
            <>
              {est.editors.length > 0 && <Muted>Changed since the last approval by: {est.editors.map((e) => e.name).join(", ")}.</Muted>}
              {why && <Muted>{why}</Muted>}
              {canReview && <Row><AppButton variant="primary" onClick={approve} disabled={!!why || !!busy}>{busy === "approve" ? "Approving…" : "Approve estimate"}</AppButton></Row>}
            </>
          )}
        </Box>
      </SectionCard>

      <SectionCard title="Activity">
        <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.5, fontSize: 13.5 }}>
          {[...est.doc.audit].reverse().slice(0, 15).map((a, i) => (
            <li key={i}>{a.at.slice(0, 16).replace("T", " ")} · {a.action}{a.by ? ` · ${a.by}` : ""}</li>
          ))}
        </Box>
      </SectionCard>

      {canEdit && (
        <SectionCard title="Delete estimate">
          {confirmDelete ? (
            <Row>
              <Muted>Delete &quot;{est.title}&quot; for good?</Muted>
              <AppButton variant="danger" onClick={remove} disabled={!!busy}>Yes, delete</AppButton>
              <AppButton onClick={() => setConfirmDelete(false)}>Keep it</AppButton>
            </Row>
          ) : (
            <AppButton variant="dangerSoft" onClick={() => setConfirmDelete(true)} disabled={est.children.length > 0}>
              {est.children.length ? "Delete its sales and production estimates first" : "Delete this estimate"}
            </AppButton>
          )}
        </SectionCard>
      )}
    </Box>
  );
}
