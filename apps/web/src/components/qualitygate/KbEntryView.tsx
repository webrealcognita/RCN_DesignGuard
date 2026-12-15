"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { useState } from "react";
import PageHeader from "@/components/PageHeader";
import AppButton from "@/components/ui/AppButton";
import FactGrid from "@/components/ui/FactGrid";
import Icon from "@/components/ui/Icon";
import SectionCard, { cardSx, CARD_PAD } from "@/components/ui/SectionCard";
import { ago, formatDate, todayIso } from "@/lib/qgFormat";
import {
  AI_TEXT, changedText, formBody, formFrom, KIND_LABEL, reviewBlock, scopeText, STATE_COLOR, STATE_LABEL, type KbForm,
} from "@/lib/qgKnowledge";
import type { KbEntry, KbHistoryItem, KbState } from "@/lib/qgTypes";
import ActionDialog from "./ActionDialog";
import Chip from "./Chip";
import { kbCall } from "./kbCall";
import KbEditor from "./KbEditor";
import { has } from "./types";

const SEVERITY: Record<KbState, "success" | "info" | "warning"> = { REVIEWED: "success", DRAFT: "info", OVERDUE: "warning", RETIRED: "info" };
const ACTION: Record<KbHistoryItem["action"], string> = { created: "Created", edited: "Edited", reviewed: "Reviewed", retired: "Retired" };
const muted = { fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" } as const;

function History({ items }: { items: KbHistoryItem[] }) {
  return (
    <Box component="ol" aria-label="Entry history" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
      {items.map((h, i) => (
        <Box component="li" key={`${h.version}-${h.action}-${i}`} sx={{ display: "grid", gap: 0.5, p: 1.5, borderRadius: "12px", border: "1px solid var(--border)", bgcolor: "var(--surface)" }}>
          <Box sx={{ fontSize: 13.5, color: "var(--text)" }}>
            <Box component="b" sx={{ color: "var(--heading)" }}>{ACTION[h.action]}</Box> version {h.version} · {h.by} ·{" "}
            <span suppressHydrationWarning>{ago(h.at)}</span>
          </Box>
          {h.changed.length > 0 && <Box sx={muted}>Changed: {changedText(h.changed)}</Box>}
          <Box component="details" sx={{ fontSize: 13, "& summary": { cursor: "pointer", color: "var(--link)", fontWeight: 600 } }}>
            <summary>Text at this point</summary>
            <Box sx={{ mt: 0.75, whiteSpace: "pre-wrap", color: "var(--text)", overflowWrap: "anywhere" }}>{h.snapshot.body}</Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** One knowledge entry: what the AI does with it, its text and facts, edit / review / retire, and its history. */
export default function KbEntryView({
  initial, initialHistory, perms, userId, userName,
}: {
  initial: KbEntry;
  initialHistory: KbHistoryItem[];
  perms: string[];
  userId: string;
  userName: string;
}) {
  const [entry, setEntry] = useState(initial);
  const [history, setHistory] = useState(initialHistory);
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<"review" | "retire" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ where: string; msg: string } | null>(null);
  const retired = entry.state === "RETIRED";
  const canEdit = has(perms, "qg.kb.edit") && !retired;
  const canReview = has(perms, "qg.kb.review");
  const block = reviewBlock(entry, userId, todayIso());
  const errorAt = (where: string) => (error?.where === where ? error.msg : null);

  const act = async (where: string, path: string, method: string, body: unknown): Promise<boolean> => {
    setBusy(where);
    setError(null);
    const r = await kbCall<KbEntry>(path, method, body);
    if (r.error !== null) {
      setError({ where, msg: r.error });
      setBusy(null);
      return false;
    }
    setEntry(r.data);
    const h = await kbCall<KbHistoryItem[]>(`kb/${entry.id}/history`);
    if (h.data) setHistory(h.data);
    setBusy(null);
    return true;
  };

  const save = async (f: KbForm) => {
    if (await act("edit", `kb/${entry.id}`, "PUT", { ...formBody(f), expected_version: entry.version })) setEditing(false);
  };
  const decide = async (kind: "review" | "retire") => {
    if (await act(kind, `kb/${entry.id}/${kind}`, "POST", { expected_version: entry.version })) setDialog(null);
  };

  return (
    <Box>
      <PageHeader
        eyebrow="Knowledge base"
        title={entry.title}
        subtitle={`${KIND_LABEL[entry.kind]} · ${scopeText(entry)}`}
        actions={
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
            <Chip color={STATE_COLOR[entry.state]}>{STATE_LABEL[entry.state]}</Chip>
            <AppButton size="small" component={Link} href="/quality-gate/knowledge" startIcon={<Icon name="back" size={16} />}>
              Knowledge base
            </AppButton>
          </Box>
        }
      />
      <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
        <Box component="section" aria-label="Entry" sx={[cardSx, { p: CARD_PAD, display: "grid", gap: 2.5 }]}>
          <Alert severity={SEVERITY[entry.state]} role="status">{AI_TEXT[entry.state]}</Alert>
          {editing ? (
            <KbEditor
              initial={formFrom(entry)}
              submitLabel="Save as a new version"
              busy={busy === "edit"}
              error={errorAt("edit")}
              onSubmit={(f) => void save(f)}
              onCancel={() => { setEditing(false); setError(null); }}
              note={entry.state === "REVIEWED" && (
                <Alert severity="warning">Saving sends it back to draft: the AI stops reading it until someone other than you reviews it.</Alert>
              )}
            />
          ) : (
            <>
              <Box sx={{ fontSize: 14.5, lineHeight: 1.6, color: "var(--text)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{entry.body}</Box>
              <FactGrid
                min={170}
                items={[
                  { label: "Kind", value: KIND_LABEL[entry.kind] },
                  { label: "Client", value: entry.client ?? "All clients" },
                  { label: "Region", value: entry.region ?? "All regions" },
                  { label: "Version", value: String(entry.version) },
                  { label: "Review date", value: formatDate(entry.review_due) },
                  { label: "Owner", value: entry.owner ?? "Not set" },
                  { label: "Source", value: <Box component="span" sx={{ overflowWrap: "anywhere" }}>{entry.source}</Box> },
                  { label: "Last edited by", value: entry.last_edited_by },
                  { label: "Reviewed by", value: entry.reviewed_by ?? "Not reviewed" },
                ]}
              />
              {(canEdit || canReview) && (
                <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                  {canEdit && (
                    <AppButton onClick={() => { setEditing(true); setError(null); }} disabled={!!busy} startIcon={<Icon name="rules" size={16} />}>
                      Edit
                    </AppButton>
                  )}
                  {canReview && (entry.state === "DRAFT" || entry.state === "OVERDUE") && (
                    <AppButton variant="primary" disabled={!!block || !!busy} onClick={() => { setError(null); setDialog("review"); }}
                      startIcon={<Icon name="shieldCheck" size={16} />}>
                      Mark reviewed
                    </AppButton>
                  )}
                  {canReview && !retired && (
                    <AppButton variant="dangerSoft" disabled={!!busy} onClick={() => { setError(null); setDialog("retire"); }}>Retire</AppButton>
                  )}
                  {canReview && block && !retired && entry.state !== "REVIEWED" && <Box sx={muted}>{block}</Box>}
                </Box>
              )}
              {!canReview && entry.state === "DRAFT" && <Box sx={muted}>A knowledge reviewer must review it before the AI reads it.</Box>}
            </>
          )}
        </Box>
        <SectionCard title="History" subtitle="Every change, newest first. Each edit is a new version.">
          <History items={history} />
        </SectionCard>
      </Box>

      <ActionDialog
        open={dialog === "review"}
        title={`Mark version ${entry.version} reviewed`}
        body={`You confirm the text is right and its source supports it. The AI then reads it as reference only, for rounds of ${scopeText(entry)}, until ${formatDate(entry.review_due)}.`}
        confirmLabel="Mark reviewed"
        busy={busy === "review"}
        error={errorAt("review")}
        userName={userName}
        onClose={() => setDialog(null)}
        onConfirm={() => void decide("review")}
      />
      <ActionDialog
        open={dialog === "retire"}
        title="Retire this entry"
        body="The AI stops reading it. It is kept for the record and can no longer be edited or reviewed."
        confirmLabel="Retire"
        icon="alert"
        danger
        busy={busy === "retire"}
        error={errorAt("retire")}
        userName={userName}
        onClose={() => setDialog(null)}
        onConfirm={() => void decide("retire")}
      />
    </Box>
  );
}
