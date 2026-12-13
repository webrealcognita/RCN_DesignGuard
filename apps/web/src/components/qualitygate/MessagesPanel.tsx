"use client";

import Box from "@mui/material/Box";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import { ago } from "@/lib/qgFormat";
import { approvalAnswer, type ApprovalAnswer } from "@/lib/qgSteps";
import type { QgNotification } from "@/lib/qgTypes";
import ActionDialog from "./ActionDialog";
import Chip from "./Chip";
import { Field } from "./inputs";
import { has, type PanelProps } from "./types";

const KIND = { client_approval: "Approval request", client_completion: "Completion message" } as const;

function StatusChip({ n, answer }: { n: QgNotification; answer: ApprovalAnswer }) {
  if (n.status === "SENT") return <Chip color="var(--pass)">Sent</Chip>;
  if (answer === "approved") return <Chip color="var(--pass)">Client approved via the link</Chip>;
  if (answer === "changes") return <Chip color="var(--link)">Client asked for changes via the link</Chip>;
  return <Chip color="var(--verify)">Not sent yet</Chip>;
}

function mayRecord(n: QgNotification, perms: string[]) {
  if (has(perms, "qg.lead") || has(perms, "qg.signoff")) return true;
  return n.kind === "client_approval" && has(perms, "qg.intake");
}

/**
 * Client messages. There is no mail server yet: each message is prepared here, sent from the user's own mailbox,
 * then recorded as sent (the completion message closes the round).
 */
export default function MessagesPanel({ round, perms, userName, act, approvalLink }: PanelProps & { approvalLink: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [recording, setRecording] = useState<QgNotification | null>(null);
  const [how, setHow] = useState("");
  const list = [...round.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at));

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    } catch {
      setCopied(null);
    }
  };

  const record = async () => {
    if (!recording) return;
    if (await act.run(`notifications/${recording.id}/sent`, { note: how.trim() })) setRecording(null);
  };

  if (list.length === 0) {
    return (
      <EmptyState
        icon="report"
        title="No client messages yet"
        body="The approval request is prepared when intake sends the change list, and the completion message after QA/QC signs off."
      />
    );
  }
  return (
    <Box sx={{ display: "grid", gap: 2 }}>
      {approvalLink && (
        <Box sx={{ display: "grid", gap: 1, p: 2, borderRadius: "14px", bgcolor: "color-mix(in srgb, var(--link) 7%, var(--surface))", border: "1px solid color-mix(in srgb, var(--link) 28%, transparent)" }}>
          <Box sx={{ fontSize: 14, fontWeight: 800, color: "var(--heading)" }}>Client approval link</Box>
          <Box sx={{ fontSize: 13, color: "var(--muted)" }}>Shown once. It is in the approval message below too; it works once and expires in 14 days.</Box>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
            <Box component="code" sx={{ flex: "1 1 280px", minWidth: 0, p: 1, borderRadius: "8px", bgcolor: "var(--subtle)", border: "1px solid var(--border)", fontFamily: "var(--mono)", fontSize: 12.5, overflowWrap: "anywhere" }}>
              {approvalLink}
            </Box>
            <AppButton size="small" onClick={() => void copy("link", approvalLink)} startIcon={<Icon name={copied === "link" ? "check" : "file"} size={15} />}>
              {copied === "link" ? "Copied" : "Copy link"}
            </AppButton>
          </Box>
        </Box>
      )}
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 2 }}>
        {list.map((n) => (
          <Box component="li" key={n.id} sx={{ display: "grid", gap: 1.5, p: { xs: 1.75, sm: 2.25 }, borderRadius: "14px", border: "1px solid var(--border)", bgcolor: "var(--surface)", minWidth: 0 }}>
            <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
              <Chip color="var(--link)">{KIND[n.kind]}</Chip>
              <StatusChip n={n} answer={approvalAnswer(n, round)} />
              <Box sx={{ ml: "auto", fontSize: 12, color: "var(--muted)" }}>Prepared <span suppressHydrationWarning>{ago(n.created_at)}</span></Box>
            </Box>
            <Box sx={{ display: "grid", gap: 0.25, fontSize: 13.5, minWidth: 0 }}>
              <Box sx={{ overflowWrap: "anywhere" }}><Box component="span" sx={{ color: "var(--muted)" }}>To </Box><b>{n.recipient}</b></Box>
              <Box sx={{ overflowWrap: "anywhere" }}><Box component="span" sx={{ color: "var(--muted)" }}>Subject </Box><b>{n.subject}</b></Box>
            </Box>
            <Box component="pre" sx={{ m: 0, p: 1.75, borderRadius: "10px", bgcolor: "var(--subtle)", border: "1px solid var(--border)", fontFamily: "var(--mono)", fontSize: 12.5, lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 320, overflowY: "auto", color: "var(--text)" }}>
              {n.body}
            </Box>
            {n.status === "SENT" ? (
              <Box sx={{ fontSize: 13, color: "var(--pass)", fontWeight: 650 }}>Recorded as sent{n.sent_by ? ` by ${n.sent_by}` : ""} · <span suppressHydrationWarning>{ago(n.sent_at)}</span>{n.sent_note ? ` — ${n.sent_note}` : ""}</Box>
            ) : approvalAnswer(n, round) ? (
              <Box sx={{ fontSize: 13, color: "var(--muted)" }}>The client received it: they answered through the approval link. Not recorded as sent by a person.</Box>
            ) : (
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, justifyContent: "flex-end" }}>
                <AppButton size="small" onClick={() => void copy(n.id, `Subject: ${n.subject}\n\n${n.body}`)} startIcon={<Icon name={copied === n.id ? "check" : "file"} size={15} />}>
                  {copied === n.id ? "Copied" : "Copy message"}
                </AppButton>
                <AppButton size="small" component="a" href={`mailto:${encodeURIComponent(n.recipient)}?subject=${encodeURIComponent(n.subject)}&body=${encodeURIComponent(n.body)}`}
                  startIcon={<Icon name="arrow" size={15} />}>
                  Open in email
                </AppButton>
                {mayRecord(n, perms) && (
                  <AppButton size="small" variant="primary" onClick={() => { setHow(""); act.setError(null); setRecording(n); }} startIcon={<Icon name="check" size={15} strokeWidth={2.4} />}>
                    Record as sent
                  </AppButton>
                )}
              </Box>
            )}
          </Box>
        ))}
      </Box>
      <ActionDialog
        open={!!recording}
        title="Record as sent"
        body={recording?.kind === "client_completion"
          ? "Recording the completion message as sent closes the round."
          : "Record that the client has the approval request."}
        confirmLabel={recording?.kind === "client_completion" ? "Record and close round" : "Record as sent"}
        icon="checkCircle"
        busy={!!act.busy}
        error={act.error}
        userName={userName}
        canConfirm={how.trim().length >= 3}
        onClose={() => setRecording(null)}
        onConfirm={() => void record()}
      >
        <Field id="qg-sent-how" label="How it was sent" value={how} onChange={setHow} maxLength={500} required
          placeholder="Emailed from the project inbox, 12 Dec 2026 3:10 pm" />
      </ActionDialog>
    </Box>
  );
}
