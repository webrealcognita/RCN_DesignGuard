"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import { FormField, fieldSx } from "@/components/ui/fields";
import SectionCard from "@/components/ui/SectionCard";
import { dgCall } from "@/lib/dgGuides";
import { formatStamp, type TagTone } from "@/lib/dgFormat";
import type { DgRuleDetail, DgRuleVersion, RuleVersionStatus } from "@/lib/dgTypes";
import { diffChanges, wroteVersion } from "@/lib/ruleForm";
import { GuideSelect, useGuideAction } from "./guides/shared";
import { Tag } from "./StatusTag";

const FIELD_LABEL: Record<string, string> = {
  title: "Title", value: "Value", clause: "Clause", source: "Source", corrective_action: "Corrective action", severity: "Severity",
};
const LONG = new Set(["title", "clause", "source", "corrective_action"]);
const STATUS_TONE: Record<RuleVersionStatus, TagTone> = { draft: "neutral", reviewed: "review", validated: "pass", superseded: "neutral" };
const STATUS_LABEL: Record<RuleVersionStatus, string> = { draft: "Draft", reviewed: "Awaiting validation", validated: "Validated", superseded: "Superseded" };
const OPEN = new Set<RuleVersionStatus>(["draft", "reviewed"]);
const muted = { fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" } as const;
const show = (v: unknown) => (v == null || v === "" ? "none" : String(v));
const layerLabel = (l: string | null) => (l ? l.charAt(0).toUpperCase() + l.slice(1) : "Unlayered");

type Props = {
  detail: DgRuleDetail;
  canEdit: boolean;
  canValidate: boolean;
  userId: string;
  userName: string;
  /** Today as YYYY-MM-DD, computed on the server so the first paint is stable. */
  today: string;
};

function Fact({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <Box sx={{ minWidth: 0, ...(wide ? { gridColumn: "1 / -1" } : {}) }}>
      <Box sx={{ fontSize: 12, fontWeight: 650, letterSpacing: ".04em", color: "var(--muted)" }}>{label.toUpperCase()}</Box>
      <Box sx={{ fontSize: 14.5, overflowWrap: "anywhere", color: "var(--text)" }}>{children}</Box>
    </Box>
  );
}

function Header({ detail, today }: { detail: DgRuleDetail; today: string }) {
  const { rule, versions } = detail;
  const future = versions.find((v) => v.status === "validated" && v.effective_from && v.effective_from > today);
  const open = versions.find((v) => OPEN.has(v.status));
  return (
    <SectionCard
      title={rule.title}
      subtitle={rule.validated ? undefined : "Draft rules can only raise REVIEW, never FAIL."}
      actions={
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
          {rule.validated ? <Tag tone="pass">Validated</Tag> : <Tag tone="neutral">Draft</Tag>}
          {open && <Tag tone="review">Change pending</Tag>}
        </Box>
      }
    >
      <Box sx={{ display: "grid", gap: 2 }}>
        <Box sx={{ fontFamily: "var(--mono)", fontSize: 13, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" }}>{rule.id}</Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
          <Fact label="Library">{layerLabel(rule.layer)} · {rule.library}</Fact>
          <Fact label="Clause" wide>{rule.clause ?? "No clause"}</Fact>
          {rule.source && <Fact label="Source" wide>{rule.source}</Fact>}
          {rule.value != null && <Fact label="Value">{rule.value}{rule.unit ? ` ${rule.unit}` : ""}</Fact>}
          {rule.severity && <Fact label="Severity">{rule.severity}</Fact>}
          {rule.corrective_action && <Fact label="Corrective action" wide>{rule.corrective_action}</Fact>}
        </Box>
        {rule.validated && rule.validated_by && (
          <Box sx={{ fontSize: 14 }}>
            Validated by {rule.validated_by}{rule.validated_on ? ` on ${formatStamp(rule.validated_on)}` : ""}
          </Box>
        )}
        {future && (
          <Box sx={{ fontSize: 14, color: "var(--review)", fontWeight: 600 }}>
            Takes effect on {formatStamp(future.effective_from)} (version {future.version}, validated by {future.validated_by}).
          </Box>
        )}
      </Box>
    </SectionCard>
  );
}

function EditForm({ detail, open, busy, run }: {
  detail: DgRuleDetail;
  open: DgRuleVersion | undefined;
  busy: boolean;
  run: ReturnType<typeof useGuideAction>["run"];
}) {
  const { rule, editable } = detail;
  const base = rule as unknown as Record<string, string | number | null | undefined>;
  const start = (f: string) => String(open?.fields[f] ?? base[f] ?? "");
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(editable.map((f) => [f, start(f)])));
  const [note, setNote] = useState("");
  const [from, setFrom] = useState(open?.effective_from ?? "");
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const startVals = Object.fromEntries(editable.map((f) => [f, start(f)]));
    const diff = diffChanges(editable, vals, startVals);
    if ("error" in diff) return setError(diff.error);
    const { changes } = diff;
    if (Object.keys(changes).length === 0) return setError("Change at least one field.");
    if (!note.trim()) return setError("Say why you are making this change.");
    setError(null);
    const body = { changes, note: note.trim(), effective_from: from || null };
    await run(async () => (await dgCall(`rules/${encodeURIComponent(rule.library_id)}/${encodeURIComponent(rule.id)}/versions`, "POST", body)).error ?? null);
  };

  const set = (f: string, v: string) => setVals((p) => ({ ...p, [f]: v }));
  return (
    <SectionCard
      title={open ? `Edit open change (version ${open.version})` : "Propose a change"}
      subtitle="A change stays a draft until a different reviewer validates it. The current rule keeps applying until then."
    >
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>
        {editable.map((f) => {
          const id = `rule-field-${f}`;
          if (f === "severity") {
            return (
              <GuideSelect
                key={f} id={id} label={FIELD_LABEL[f]} value={vals[f] ?? ""} disabled={busy}
                options={["high", "medium", "low"].map((v) => ({ value: v, label: v }))}
                onChange={(v) => set(f, v)}
              />
            );
          }
          const multi = LONG.has(f);
          return (
            <Box key={f} sx={multi ? { gridColumn: "1 / -1" } : undefined}>
              <FormField id={id} label={FIELD_LABEL[f]}>
                <OutlinedInput
                  id={id} value={vals[f] ?? ""} disabled={busy} multiline={multi} minRows={f === "corrective_action" ? 2 : 1}
                  inputProps={f === "value" ? { inputMode: "decimal" } : undefined}
                  onChange={(e) => set(f, e.target.value)}
                  sx={multi ? { ...fieldSx, height: "auto", py: 1 } : fieldSx}
                />
              </FormField>
            </Box>
          );
        })}
        <FormField id="rule-effective-from" label="Takes effect on" hint="Leave empty to apply as soon as it is validated.">
          <OutlinedInput id="rule-effective-from" type="date" value={from} disabled={busy} onChange={(e) => setFrom(e.target.value)} sx={fieldSx} />
        </FormField>
        <Box sx={{ gridColumn: "1 / -1" }}>
          <FormField id="rule-note" label="Reason for change" hint="Required. Shown in the history.">
            <OutlinedInput
              id="rule-note" value={note} disabled={busy} multiline minRows={2} inputProps={{ maxLength: 500 }}
              onChange={(e) => setNote(e.target.value)} sx={{ ...fieldSx, height: "auto", py: 1 }}
            />
          </FormField>
        </Box>
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      <Box sx={{ mt: 2.5, display: "flex", flexWrap: "wrap", gap: 1 }}>
        <AppButton variant="primary" onClick={save} loading={busy}>Save change</AppButton>
      </Box>
    </SectionCard>
  );
}

function OpenChange({ detail, open, canEdit, canValidate, userId, userName, today, busy, run }: {
  today: string;
  detail: DgRuleDetail;
  open: DgRuleVersion;
  canEdit: boolean;
  canValidate: boolean;
  userId: string;
  userName: string;
  busy: boolean;
  run: ReturnType<typeof useGuideAction>["run"];
}) {
  const [note, setNote] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const path = `rules/${encodeURIComponent(detail.rule.library_id)}/${encodeURIComponent(detail.rule.id)}/versions/${open.version}`;
  // `expected_log` is the version as this page loaded it: the engine refuses if it was edited since.
  const call = (action: string, body: object = {}) =>
    run(async () => (await dgCall(`${path}/${action}`, "POST", { ...body, expected_log: open.log.length })).error ?? null);
  const mine = wroteVersion(open, userId, userName);
  const takesEffectNow = !open.effective_from || open.effective_from <= today;
  const pending = detail.versions.find((v) => v.status === "validated" && v.effective_from && v.effective_from > today);
  const validatesWholeRule = !detail.file_rule.validated && detail.rule.rule_version == null;
  return (
    <SectionCard
      title={`Open change: version ${open.version}`}
      actions={<Tag tone={STATUS_TONE[open.status]}>{STATUS_LABEL[open.status]}</Tag>}
      subtitle={open.status === "draft" ? "Submit it when it is ready for another reviewer." : "Waiting for a reviewer to validate it."}
    >
      <Box sx={{ display: "grid", gap: 2 }}>
        <Changes v={open} />
        {validatesWholeRule && (
          <Alert severity="warning">Validating this change also validates the whole rule: it will be able to raise FAIL.</Alert>
        )}
        {canValidate && open.status === "reviewed" && !mine && takesEffectNow && pending && (
          <Alert severity="info">Validating this change cancels the pending change due on {formatStamp(pending.effective_from)}.</Alert>
        )}
        {canValidate && mine && open.status === "reviewed" && (
          <Box sx={{ fontSize: 14, color: "var(--muted)" }}>You made this change, so another reviewer must validate it.</Box>
        )}
        {canValidate && (
          <FormField id="rule-send-back-note" label="Note for sending back" hint="Needed to send the change back to draft.">
            <OutlinedInput id="rule-send-back-note" value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} sx={fieldSx} inputProps={{ maxLength: 500 }} />
          </FormField>
        )}
        {localError && <Alert severity="error">{localError}</Alert>}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {canEdit && open.status === "draft" && (
            <AppButton variant="primary" loading={busy} onClick={() => call("submit")}>Submit for validation</AppButton>
          )}
          {canValidate && open.status === "reviewed" && !mine && (
            <AppButton variant="primary" loading={busy} onClick={() => call("validate")}>Validate</AppButton>
          )}
          {canValidate && (
            <AppButton
              loading={busy}
              onClick={() => {
                if (!note.trim()) return setLocalError("Write a note before sending the change back.");
                setLocalError(null);
                void call("reject", { note: note.trim() });
              }}
            >
              Send back
            </AppButton>
          )}
        </Box>
      </Box>
    </SectionCard>
  );
}

function Changes({ v }: { v: DgRuleVersion }) {
  // `fields` is the full set of overrides (carried from the live version); `before` holds only what this version changed.
  const keys = Object.keys(v.before);
  return (
    <Box sx={{ display: "grid", gap: 0.5 }}>
      {keys.map((k) => (
        <Box key={k} sx={{ fontSize: 14, overflowWrap: "anywhere" }}>
          <Box component="span" sx={{ fontWeight: 600 }}>{k}</Box>: {show(v.before[k])} → {show(v.fields[k])}
        </Box>
      ))}
      {v.effective_from && <Box sx={muted}>Takes effect on {formatStamp(v.effective_from)}</Box>}
    </Box>
  );
}

function History({ versions }: { versions: DgRuleVersion[] }) {
  return (
    <SectionCard title="History" subtitle="Newest first. Every change, who made it and who validated it.">
      {versions.length === 0 ? (
        <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No changes yet. The rule is as written in its library file.</Box>
      ) : (
        <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 2 }}>
          {versions.map((v) => (
            <Box
              component="li" key={v.id} data-status={v.status}
              sx={{ minWidth: 0, display: "grid", gap: 1, p: 2, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}
            >
              <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                <Box sx={{ fontWeight: 800, color: "var(--heading)" }}>Version {v.version}</Box>
                <Tag tone={STATUS_TONE[v.status]}>{STATUS_LABEL[v.status]}</Tag>
              </Box>
              <Box sx={muted}>
                {v.created_by} · {formatStamp(v.created_at)}
                {v.reviewed_by ? ` · submitted by ${v.reviewed_by}` : ""}
                {v.validated_by ? ` · validated by ${v.validated_by}${v.validated_on ? ` on ${formatStamp(v.validated_on)}` : ""}` : ""}
              </Box>
              <Box sx={{ fontSize: 14, overflowWrap: "anywhere" }}>{v.note}</Box>
              <Changes v={v} />
              {v.log.filter((e) => e.action === "reject").map((e, i) => (
                <Box key={i} sx={muted}>Sent back by {e.by}{e.note ? `: ${e.note}` : ""}</Box>
              ))}
            </Box>
          ))}
        </Box>
      )}
    </SectionCard>
  );
}

/** One rule: facts, the change form, the open change's actions and the full version history. */
export default function RuleDetail({ detail, canEdit, canValidate, userId, userName, today }: Props) {
  const { run, busy, error } = useGuideAction();
  const open = detail.versions.find((v) => OPEN.has(v.status));
  const formKey = `${open?.version ?? "new"}-${open?.log.length ?? 0}-${detail.rule.rule_version ?? 0}`;
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Header detail={detail} today={today} />
      {error && <Alert severity="error">{error}</Alert>}
      {open && (
        <OpenChange
          detail={detail} open={open} canEdit={canEdit} canValidate={canValidate} userId={userId} userName={userName}
          today={today} busy={busy} run={run}
        />
      )}
      {canEdit && <EditForm key={formKey} detail={detail} open={open} busy={busy} run={run} />}
      <History versions={detail.versions} />
    </Box>
  );
}
