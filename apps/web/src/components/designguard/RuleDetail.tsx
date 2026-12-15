"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import { FormField, fieldSx } from "@/components/ui/fields";
import SectionCard from "@/components/ui/SectionCard";
import { dgCall } from "@/lib/dgGuides";
import { formatStamp, type TagTone } from "@/lib/dgFormat";
import { appliesToRows, diffRuleEdit, fmtFieldValue, sourceLine, tableRowText, tableValueText, valueByToRows, type EditState } from "@/lib/dgRules";
import type { DgMeta, DgRuleDetail, DgRuleVersion, DgSource, RuleVersionStatus } from "@/lib/dgTypes";
import { wroteVersion } from "@/lib/ruleForm";
import { GuideSelect, useGuideAction } from "./guides/shared";
import { AppliesEditor, sourceOptions, TextInput, ValueByEditor } from "./RuleFields";
import { Tag } from "./StatusTag";

const FIELD_LABEL: Record<string, string> = {
  title: "Title", value: "Value", clause: "Clause", source: "Citation", corrective_action: "Corrective action", severity: "Severity",
  source_id: "Source", edition: "Edition used",
};
const LONG = new Set(["title", "clause", "source", "corrective_action"]);
const TEXT_FIELDS = ["title", "value", "clause", "source", "edition", "corrective_action"];
const STATUS_TONE: Record<RuleVersionStatus, TagTone> = { draft: "neutral", reviewed: "review", validated: "pass", superseded: "neutral" };
const STATUS_LABEL: Record<RuleVersionStatus, string> = { draft: "Draft", reviewed: "Awaiting validation", validated: "Validated", superseded: "Superseded" };
const OPEN = new Set<RuleVersionStatus>(["draft", "reviewed"]);
const muted = { fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" } as const;
const layerLabel = (l: string | null) => (l ? l.charAt(0).toUpperCase() + l.slice(1) : "Unlayered");
const subhead = { fontSize: 13, fontWeight: 650, color: "var(--heading)" } as const;

type Props = {
  detail: DgRuleDetail;
  sources: DgSource[];
  meta: DgMeta;
  canEdit: boolean;
  canValidate: boolean;
  userId: string;
  userName: string;
  /** Today as YYYY-MM-DD, computed on the server so the first paint is stable. */
  today: string;
};

type Run = ReturnType<typeof useGuideAction>["run"];

function Fact({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <Box sx={{ minWidth: 0, display: "grid", gap: 0.5, alignContent: "start", ...(wide ? { gridColumn: "1 / -1" } : {}) }}>
      <Box sx={{ fontSize: 12, fontWeight: 650, letterSpacing: ".04em", color: "var(--muted)" }}>{label.toUpperCase()}</Box>
      <Box sx={{ fontSize: 14.5, lineHeight: 1.5, overflowWrap: "anywhere", color: "var(--text)" }}>{children}</Box>
    </Box>
  );
}

function Header({ detail, today, meta }: { detail: DgRuleDetail; today: string; meta: DgMeta }) {
  const { rule, versions } = detail;
  const future = versions.find((v) => v.status === "validated" && v.effective_from && v.effective_from > today);
  const open = versions.find((v) => OPEN.has(v.status));
  const vb = valueByToRows(rule.value_by);
  const aw = appliesToRows(rule.applies_when);
  const unit = rule.unit ?? (rule.measure ? (meta.measures?.[rule.measure] ?? meta.derived?.[rule.measure])?.unit : undefined);
  return (
    <SectionCard
      title={rule.title}
      subtitle={rule.validated && !rule.stale ? undefined : "Draft and stale rules can only raise REVIEW, never FAIL."}
      actions={
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
          {rule.validated ? <Tag tone="pass">Validated</Tag> : <Tag tone="neutral">Draft</Tag>}
          {rule.stale && <Tag tone="verify">Stale</Tag>}
          {rule.archived && <Tag tone="neutral">Archived</Tag>}
          {open && <Tag tone="review">Change pending</Tag>}
        </Box>
      }
    >
      <Box sx={{ display: "grid", gap: 2 }}>
        <Box sx={{ fontFamily: "var(--mono)", fontSize: 13, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" }}>{rule.id}</Box>
        {rule.stale && rule.stale_reason && (
          <Alert severity="warning">This rule is treated as a draft until it is re-verified. {rule.stale_reason}</Alert>
        )}
        {rule.archived && <Alert severity="info">This rule is archived. It is no longer applied to jobs; its history is kept.</Alert>}
        {/* Dense: short facts share a row instead of each sitting alone between full-width ones. */}
        <Box sx={{ display: "grid", columnGap: 3, rowGap: 2.25, gridAutoFlow: "row dense", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))" }}>
          <Fact label="Library">{layerLabel(rule.layer)} · {rule.library}</Fact>
          <Fact label="Clause" wide>{rule.clause ?? "No clause"}</Fact>
          {rule.source && <Fact label="Citation" wide>{rule.source}</Fact>}
          {rule.value != null && <Fact label="Value">{rule.value}{rule.unit ? ` ${rule.unit}` : ""}</Fact>}
          {vb.rows.length > 0 && (
            <Fact label={`Limit by ${vb.key}`} wide>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {vb.rows.map((r) => (
                  <li key={r.pattern}>
                    <Box component="span" sx={{ fontFamily: "var(--mono)", fontSize: 13.5 }}>{r.pattern}</Box>: {r.value}{rule.unit ? ` ${rule.unit}` : ""}
                  </li>
                ))}
              </Box>
            </Fact>
          )}
          {rule.value_table && (
            <Fact label="Limit table (first row that fits the drawing values)" wide>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {rule.value_table.rows.map((r, i) => (
                  <li key={i} data-table-row={i}>
                    {tableRowText(r, meta)}: <b>{tableValueText(r.value, unit, meta)}</b>
                    {r.on_breach === "VERIFY" && (
                      <Box component="span" sx={{ color: "var(--muted)" }}>
                        {" "}(short of it: VERIFY{r.firm != null ? `; under ${r.firm}${unit ? ` ${unit}` : ""} is a shortfall` : ""})
                      </Box>
                    )}
                  </li>
                ))}
              </Box>
            </Fact>
          )}
          {rule.severity && <Fact label="Severity">{rule.severity}</Fact>}
          {aw.length > 0 && <Fact label="Applies when" wide>{aw.map((r) => `${r.key}: ${r.values}`).join(" · ")}</Fact>}
          {rule.on_breach === "VERIFY" && (
            <Fact label="Below the limit" wide>Raises VERIFY, not a breach: the check needs information the drawings do not give.</Fact>
          )}
          {rule.pass_note && <Fact label="Note when the limit is met" wide>{rule.pass_note}</Fact>}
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

/** The register entry the rule cites: edition, status, link and when the rule was last checked against it. */
function SourcePanel({ detail }: { detail: DgRuleDetail }) {
  const { rule } = detail;
  const ref = rule.source_ref;
  return (
    <SectionCard
      title="Source"
      subtitle="The official document this rule comes from."
      actions={ref && <Tag tone={ref.status === "current" ? "pass" : "verify"}>{ref.status === "current" ? "Current" : "Superseded"}</Tag>}
    >
      {!ref ? (
        <Box sx={{ fontSize: 14, color: "var(--muted)" }}>
          {rule.source_id ? `Source ${rule.source_id} is not in the source register.` : "No source is recorded for this rule."}
        </Box>
      ) : (
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
          <Fact label="Document" wide>{sourceLine(ref)}</Fact>
          <Fact label="Issuer">{ref.issuer}</Fact>
          {rule.edition && <Fact label="Edition used by this rule">{rule.edition}</Fact>}
          <Fact label="Last verified">
            {rule.last_verified_on ? `${formatStamp(rule.last_verified_on)}${rule.last_verified_by ? ` by ${rule.last_verified_by}` : ""}` : "Not verified"}
          </Fact>
          {ref.superseded_by && <Fact label="Replaced by" wide>{ref.superseded_by}</Fact>}
          {ref.url && (
            <Fact label="Link" wide>
              <Box component="a" href={ref.url} target="_blank" rel="noreferrer noopener" sx={{ color: "var(--link)", overflowWrap: "anywhere" }}>{ref.url}</Box>
            </Fact>
          )}
        </Box>
      )}
    </SectionCard>
  );
}

/** Record that a different reviewer checked the rule against its source again. It changes no content. */
function Reverify({ detail, userId, userName, busy, run }: {
  detail: DgRuleDetail; userId: string; userName: string; busy: boolean; run: Run;
}) {
  const [note, setNote] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const { rule, verify } = detail;
  const live = detail.versions.find((v) => v.version === rule.rule_version && v.status === "validated");
  const mine = live ? wroteVersion(live, userId, userName) : false;
  const blocked = !verify.allowed ? verify.reason : mine ? "You wrote the current version, so another reviewer must re-verify it." : null;
  const go = () => {
    if (!note.trim()) return setLocalError("Say what you checked, for example the edition and clause you compared.");
    setLocalError(null);
    void run(
      async () => (await dgCall(`rules/${encodeURIComponent(rule.library_id)}/${encodeURIComponent(rule.id)}/verify`, "POST", { note: note.trim(), expected_log: live?.log.length })).error ?? null,
      () => setNote(""),
    );
  };
  return (
    <SectionCard title="Re-verify" subtitle="Confirm the rule still matches its source today. This records your name and the date; it does not change the rule.">
      <Box sx={{ display: "grid", gap: 2 }}>
        {blocked && <Box sx={{ fontSize: 14, color: "var(--muted)" }}>{blocked}</Box>}
        <TextInput id="rule-verify-note" label="What you checked" value={note} disabled={busy || !!blocked} multiline minRows={2} maxLength={500} onChange={setNote} />
        {localError && <Alert severity="error">{localError}</Alert>}
        <Box><AppButton variant="primary" loading={busy} disabled={!!blocked} onClick={go}>Re-verify</AppButton></Box>
      </Box>
    </SectionCard>
  );
}

function startState(detail: DgRuleDetail, open: DgRuleVersion | undefined): EditState {
  const base = detail.rule as unknown as Record<string, unknown>;
  const pick = (f: string) => (open && f in open.fields ? open.fields[f] : base[f]);
  const vb = valueByToRows(pick("value_by"));
  return {
    vals: Object.fromEntries(["title", "value", "clause", "source", "source_id", "edition", "corrective_action", "severity"].map((f) => [f, String(pick(f) ?? "")])),
    archived: pick("archived") === true,
    table: (pick("value_table") as EditState["table"]) ?? null,
    tableVals: ((pick("value_table") as EditState["table"])?.rows ?? []).map((r) => String(r.value)),
    vbKey: vb.key || "zone",
    vbRows: vb.rows,
    applies: appliesToRows(pick("applies_when")),
  };
}

function EditForm({ detail, meta, sources, open, busy, run }: {
  detail: DgRuleDetail; meta: DgMeta; sources: DgSource[]; open: DgRuleVersion | undefined; busy: boolean; run: Run;
}) {
  const { rule, editable } = detail;
  const [begin] = useState(() => startState(detail, open));
  const [st, setSt] = useState<EditState>(begin);
  const [note, setNote] = useState("");
  const [from, setFrom] = useState(open?.effective_from ?? "");
  const [error, setError] = useState<string | null>(null);
  const has = (f: string) => editable.includes(f);
  const byZone = begin.vbRows.length > 0;

  const save = async () => {
    const diff = diffRuleEdit(editable, st, begin);
    if ("error" in diff) return setError(diff.error);
    const { changes } = diff;
    if (Object.keys(changes).length === 0) return setError("Change at least one field.");
    if (!note.trim()) return setError("Say why you are making this change.");
    setError(null);
    const body = { changes, note: note.trim(), effective_from: from || null };
    await run(async () => (await dgCall(`rules/${encodeURIComponent(rule.library_id)}/${encodeURIComponent(rule.id)}/versions`, "POST", body)).error ?? null);
  };

  const set = (f: string, v: string) => setSt((p) => ({ ...p, vals: { ...p.vals, [f]: v } }));
  return (
    <SectionCard
      title={open ? `Edit open change (version ${open.version})` : "Propose a change"}
      subtitle="A change stays a draft until a different reviewer validates it. The current rule keeps applying until then."
    >
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>
        {has("severity") && (
          <GuideSelect
            id="rule-field-severity" label={FIELD_LABEL.severity} value={st.vals.severity ?? ""} disabled={busy}
            options={(meta.severities ?? ["high", "medium", "low"]).map((v) => ({ value: v, label: v }))} onChange={(v) => set("severity", v)}
          />
        )}
        {has("source_id") && (
          <GuideSelect
            id="rule-field-source_id" label={FIELD_LABEL.source_id} value={st.vals.source_id ?? ""} disabled={busy}
            options={sourceOptions(sources, rule.source_id)} onChange={(v) => set("source_id", v)}
          />
        )}
        {TEXT_FIELDS.filter((f) => has(f) && !(f === "value" && byZone)).map((f) => {
          const multi = LONG.has(f);
          return (
            <Box key={f} sx={multi ? { gridColumn: "1 / -1" } : undefined}>
              <TextInput
                id={`rule-field-${f}`} label={FIELD_LABEL[f]} value={st.vals[f] ?? ""} disabled={busy} multiline={multi}
                minRows={f === "corrective_action" ? 2 : 1} inputMode={f === "value" ? "decimal" : undefined} onChange={(v) => set(f, v)}
              />
            </Box>
          );
        })}
        {has("value_by") && (
          <Box sx={{ gridColumn: "1 / -1", display: "grid", gap: 1 }}>
            <Box sx={subhead}>{byZone ? "Limits by job detail" : "Limits that depend on the job (optional)"}</Box>
            {!byZone && <Box sx={muted}>Adding limits here replaces the single value above.</Box>}
            <ValueByEditor
              idp="rule" keys={meta.value_by_keys ?? []} vbKey={st.vbKey} rows={st.vbRows} disabled={busy}
              onKey={(k) => setSt((p) => ({ ...p, vbKey: k }))} onRows={(r) => setSt((p) => ({ ...p, vbRows: r }))}
            />
          </Box>
        )}
        {has("value_table") && st.table && (
          <Box sx={{ gridColumn: "1 / -1", display: "grid", gap: 1.5 }}>
            <Box sx={subhead}>Limit table</Box>
            <Box sx={muted}>Correct a row&apos;s figure: a number, or a formula such as 0.25 * site_area_m2 + 150.</Box>
            {st.table.rows.map((r, i) => (
              <TextInput
                key={i} id={`rule-table-${i}`} label={tableRowText(r, meta)} value={st.tableVals[i] ?? ""} disabled={busy}
                onChange={(v) => setSt((p) => ({ ...p, tableVals: p.tableVals.map((x, j) => (j === i ? v : x)) }))}
              />
            ))}
          </Box>
        )}
        {has("applies_when") && (
          <Box sx={{ gridColumn: "1 / -1", display: "grid", gap: 1 }}>
            <Box sx={subhead}>Applies when</Box>
            <AppliesEditor idp="rule" keys={meta.applies_keys ?? []} rows={st.applies} disabled={busy} onChange={(r) => setSt((p) => ({ ...p, applies: r }))} />
          </Box>
        )}
        {has("archived") && (
          <Box sx={{ gridColumn: "1 / -1" }}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={st.archived} disabled={busy} onChange={(e) => setSt((p) => ({ ...p, archived: e.target.checked }))}
                  sx={{ color: "var(--border-strong)", "&.Mui-checked": { color: "var(--link)" } }}
                />
              }
              label="Archive this rule"
              sx={{ m: 0, "& .MuiFormControlLabel-label": { fontSize: 14.5, fontWeight: 600 } }}
            />
            <Box sx={{ ...muted, pl: 4 }}>An archived rule stops being applied to jobs once a different reviewer validates this change. Its history is kept.</Box>
          </Box>
        )}
        <FormField id="rule-effective-from" label="Takes effect on" hint="Leave empty to apply as soon as it is validated.">
          <OutlinedInput id="rule-effective-from" type="date" value={from} disabled={busy} onChange={(e) => setFrom(e.target.value)} sx={fieldSx} />
        </FormField>
        <Box sx={{ gridColumn: "1 / -1" }}>
          <TextInput id="rule-note" label="Reason for change" hint="Required. Shown in the history." value={note} disabled={busy} multiline minRows={2} maxLength={500} onChange={setNote} />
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
  run: Run;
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
  const validatesWholeRule = !detail.rule.db_only && !detail.file_rule?.validated && detail.rule.rule_version == null;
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
        {detail.rule.db_only && open.version === 1 && (
          <Alert severity="info">This rule was added in the app. Validating it makes it a validated rule that can raise FAIL.</Alert>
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
  const created = keys.length === 0 && v.log[0]?.action === "create";
  return (
    <Box sx={{ display: "grid", gap: 0.5 }}>
      {keys.map((k) => (
        <Box key={k} sx={{ fontSize: 14, overflowWrap: "anywhere" }}>
          <Box component="span" sx={{ fontWeight: 600 }}>{k}</Box>: {fmtFieldValue(v.before[k])} → {fmtFieldValue(v.fields[k])}
        </Box>
      ))}
      {created && Object.entries(v.fields).map(([k, x]) => (
        <Box key={k} sx={{ fontSize: 14, overflowWrap: "anywhere" }}>
          <Box component="span" sx={{ fontWeight: 600 }}>{k}</Box>: {fmtFieldValue(x)}
        </Box>
      ))}
      {v.effective_from && <Box sx={muted}>Takes effect on {formatStamp(v.effective_from)}</Box>}
    </Box>
  );
}

function History({ versions }: { versions: DgRuleVersion[] }) {
  return (
    <SectionCard title="History" subtitle="Newest first. Every change, who made it, who validated it and each re-verification.">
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
              {v.log.filter((e) => e.action === "verify").map((e, i) => (
                <Box key={`v${i}`} sx={muted}>Re-verified by {e.by} on {formatStamp(e.at)}{e.note ? `: ${e.note}` : ""}</Box>
              ))}
            </Box>
          ))}
        </Box>
      )}
    </SectionCard>
  );
}

/** One rule: facts, its source, the change form, re-verification, the open change's actions and the full version history. */
export default function RuleDetail({ detail, sources, meta, canEdit, canValidate, userId, userName, today }: Props) {
  const { run, busy, error } = useGuideAction();
  const open = detail.versions.find((v) => OPEN.has(v.status));
  const formKey = `${open?.version ?? "new"}-${open?.log.length ?? 0}-${detail.rule.rule_version ?? 0}`;
  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Header detail={detail} today={today} meta={meta} />
      <SourcePanel detail={detail} />
      {error && <Alert severity="error">{error}</Alert>}
      {open && (
        <OpenChange
          detail={detail} open={open} canEdit={canEdit} canValidate={canValidate} userId={userId} userName={userName}
          today={today} busy={busy} run={run}
        />
      )}
      {canValidate && <Reverify detail={detail} userId={userId} userName={userName} busy={busy} run={run} />}
      {canEdit && <EditForm key={formKey} detail={detail} meta={meta} sources={sources} open={open} busy={busy} run={run} />}
      <History versions={detail.versions} />
    </Box>
  );
}
