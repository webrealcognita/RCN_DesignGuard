"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import NextLink from "next/link";
import { useCallback, useRef, useState } from "react";
import PageHeader from "@/components/PageHeader";
import AppButton from "@/components/ui/AppButton";
import FactGrid from "@/components/ui/FactGrid";
import Icon from "@/components/ui/Icon";
import { cardSx, CARD_PAD } from "@/components/ui/SectionCard";
import { anyRunning, isRunning, scopeLabel, sendWarning } from "@/lib/qgAi";
import { formatDate } from "@/lib/qgFormat";
import { nextStep, readyToVerify, roundLabel, type QgAction } from "@/lib/qgSteps";
import type { RoundDetail, RoundStatus } from "@/lib/qgTypes";
import ActionDialog from "./ActionDialog";
import ActivityPanel from "./ActivityPanel";
import ChangeRegister from "./ChangeRegister";
import ChecksPanel from "./ChecksPanel";
import DocumentsPanel from "./DocumentsPanel";
import { Field } from "./inputs";
import MessagesPanel from "./MessagesPanel";
import NextStepPanel from "./NextStepPanel";
import QgStatusTag from "./QgStatusTag";
import RoundStepper from "./RoundStepper";
import RoundTabs, { type TabDef } from "./RoundTabs";
import SignoffPanel from "./SignoffPanel";
import TimePanel from "./TimePanel";
import type { PanelProps } from "./types";
import { useAiPolling } from "./useAiPolling";
import { useRoundAction } from "./useRoundAction";

const DEFAULT_TAB: Record<RoundStatus, string> = {
  INTAKE_REVIEW: "register",
  AWAITING_CLIENT_APPROVAL: "messages",
  APPROVED_FOR_DRAFTING: "register",
  IN_PROGRESS: "register",
  READY_FOR_LEAD: "signoff",
  READY_FOR_QA: "signoff",
  READY_TO_NOTIFY: "messages",
  CLOSED: "checks",
};

/** One markup round: header, the seven gates, what happens next, and the round's sections as tabs. */
export default function RoundWorkspace({
  initial, perms, userId, userName,
}: {
  initial: RoundDetail;
  perms: string[];
  userId: string;
  userName: string;
}) {
  const [round, setRound] = useState(initial);
  const [tab, setTab] = useState(DEFAULT_TAB[initial.status]);
  const [approvalLink, setApprovalLink] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [reconciled, setReconciled] = useState(false);
  const [note, setNote] = useState("");
  const version = useRef(0);
  const onRound = useCallback((r: RoundDetail) => {
    version.current += 1;
    setRound(r);
  }, []);
  const act = useRoundAction(round.id, onRound);
  useAiPolling(round.id, anyRunning(round.ai), onRound, version);
  const undecided = round.ai.suggestions.filter((s) => s.status === "PENDING").length;
  const approvalWarning = sendWarning(undecided, isRunning(round.ai.runs.read));
  const step = nextStep(round, perms);
  const ready = readyToVerify(round);
  const panel: PanelProps = { round, perms, userId, userName, act };

  const go = (k: string) => {
    setTab(k);
    requestAnimationFrame(() => document.getElementById("qg-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const onAction = async () => {
    const a = step.action as QgAction | undefined;
    if (!a) return;
    if (a === "request-approval") {
      setReconciled(false);
      setNote("");
      act.setError(null);
      setAsking(true);
    } else if (a === "lead-decision" || a === "qa-decision") {
      go("signoff");
    } else if (a === "verify") {
      if (await act.run("verify")) go("checks");
    } else if (a === "notify-client") {
      if (await act.run("notify-client")) go("messages");
    } else {
      await act.run(a);
    }
  };

  const requestApproval = async () => {
    const r = await act.run("request-approval", { reconciled: true, note: note.trim() });
    if (r) {
      setAsking(false);
      setApprovalLink(r.approval_link ?? null);
      go("messages");
    }
  };

  const unsent = round.notifications.some((n) => n.status === "PREVIEW");
  const tabs: TabDef[] = [
    { key: "register", label: "Change register", count: round.tasks.length },
    { key: "documents", label: "Documents", count: round.documents.length },
    { key: "checks", label: "Quality check", count: round.checks.length },
    { key: "signoff", label: "Sign-off" },
    { key: "messages", label: "Client messages", count: round.notifications.length, dot: unsent },
    { key: "time", label: "Time & RDMS" },
    { key: "activity", label: "Activity" },
  ];
  const nextPaths = ["scan", "start", "verify", "notify-client"];

  return (
    <Box>
      <PageHeader
        eyebrow={roundLabel(round)}
        title={round.job_name}
        subtitle={`${round.client} · ${round.region}`}
        actions={
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
            <QgStatusTag status={round.status} />
            <AppButton size="small" component="a" href={`/api/quality-gate/rounds/${round.id}/report.pdf`} startIcon={<Icon name="report" size={16} />}>
              Completion report
            </AppButton>
            <AppButton size="small" component="a" href={`/api/quality-gate/rounds/${round.id}/report.csv`} startIcon={<Icon name="download" size={16} />}>
              CSV
            </AppButton>
          </Box>
        }
      />
      <Box sx={{ display: "grid", gap: 2.5, minWidth: 0 }}>
        <Box sx={[cardSx, { p: CARD_PAD, display: "grid", gap: 2.5 }]}>
          <RoundStepper status={round.status} readyToVerify={ready} />
          <NextStepPanel
            step={step}
            checklist={round.checklist}
            busy={!!act.busy && nextPaths.includes(act.busy)}
            error={act.errorPath && nextPaths.includes(act.errorPath) ? act.error : null}
            onAction={() => void onAction()}
          />
          {round.status === "INTAKE_REVIEW" && round.client_comment && (
            <Alert severity="info">
              <Box component="span" sx={{ fontWeight: 750 }}>The client asked for changes: </Box>
              {round.client_comment}
            </Alert>
          )}
          <FactGrid
            min={150}
            items={[
              { label: "Job", value: <Box component={NextLink} href={`/jobs/${encodeURIComponent(round.job_ref)}`} sx={{ color: "var(--link)", fontWeight: 650 }}>{round.job_ref}</Box> },
              { label: "Client email", value: <Box component="span" sx={{ overflowWrap: "anywhere" }}>{round.client_email}</Box> },
              { label: "Due date", value: formatDate(round.due_date) },
              { label: "RDMS job id", value: round.rdms_job_id ?? "Not set" },
              { label: "AI consent", value: scopeLabel(round.ai_consent_scope) },
              { label: "Checks", value: round.scan_mode === "RULES_AND_AI" ? "Rules + AI suggestions (decided by people)" : "Rule-based" },
              ...(round.follows_missed ? [{ label: "Follow-up", value: "Changes the client says we missed" }] : []),
            ]}
          />
        </Box>

        <Box id="qg-tabs" sx={[cardSx, { p: CARD_PAD, display: "grid", gap: 2.5, scrollMarginTop: 80 }]}>
          <RoundTabs tabs={tabs} current={tab} onChange={setTab} />
          <Box role="tabpanel" id={`qg-panel-${tab}`} aria-labelledby={`qg-tab-${tab}`} sx={{ minWidth: 0 }}>
            {tab === "register" && <ChangeRegister {...panel} />}
            {tab === "documents" && <DocumentsPanel {...panel} />}
            {tab === "checks" && <ChecksPanel {...panel} />}
            {tab === "signoff" && <SignoffPanel {...panel} />}
            {tab === "messages" && <MessagesPanel {...panel} approvalLink={approvalLink} />}
            {tab === "time" && <TimePanel {...panel} />}
            {tab === "activity" && <ActivityPanel {...panel} />}
          </Box>
        </Box>
      </Box>

      <ActionDialog
        open={asking}
        title="Send the change list to the client"
        body={`The client gets the ${round.tasks.length} numbered change${round.tasks.length === 1 ? "" : "s"} and a secure link to approve them or ask for changes. Drafting cannot start until they approve.`}
        confirmLabel="Prepare approval request"
        icon="shieldCheck"
        busy={act.busy === "request-approval"}
        error={act.errorPath === "request-approval" ? act.error : null}
        userName={userName}
        canConfirm={reconciled}
        onClose={() => setAsking(false)}
        onConfirm={() => void requestApproval()}
      >
        {approvalWarning && <Alert severity="warning">{approvalWarning}</Alert>}
        <FormControlLabel
          control={<Checkbox checked={reconciled} onChange={(e) => setReconciled(e.target.checked)} />}
          label="I checked every sheet of the client's markups against the change register."
          sx={{ m: 0, alignItems: "flex-start", "& .MuiCheckbox-root": { mt: -0.75 }, "& .MuiFormControlLabel-label": { fontSize: 14, color: "var(--text)", lineHeight: 1.5 } }}
        />
        <Field id="qg-approval-note" label="Note to the client" value={note} onChange={setNote} multiline minRows={2} maxLength={3000}
          hint="Optional. Included in the approval message." />
      </ActionDialog>
    </Box>
  );
}
