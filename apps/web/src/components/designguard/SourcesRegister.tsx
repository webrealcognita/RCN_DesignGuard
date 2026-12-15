"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Dialog from "@mui/material/Dialog";
import MenuItem from "@mui/material/MenuItem";
import OutlinedInput from "@mui/material/OutlinedInput";
import Select from "@mui/material/Select";
import { useMemo, useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { fieldSx, FormField, menuProps } from "@/components/ui/fields";
import KpiTile, { kpiGridSx } from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { dgCall } from "@/lib/dgGuides";
import { formatStamp } from "@/lib/dgFormat";
import { buildSource, emptySource, sourceChanges, sourceToForm, suggestSourceId, type SourceForm } from "@/lib/dgRules";
import type { DgMeta, DgSource, DgSourceWatch } from "@/lib/dgTypes";
import { GuideSelect, useGuideAction } from "./guides/shared";
import Segments from "./Segments";
import { Tag } from "./StatusTag";
import { TextInput } from "./RuleFields";

type Seg = "all" | "current" | "superseded";
const muted = { fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" } as const;
const grid = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" } as const;

/** Add a source, or edit one. The ID is fixed once saved; status only changes by marking a source superseded. */
function SourceFormCard({ editing, meta, onClose }: { editing: DgSource | null; meta: DgMeta; onClose: () => void }) {
  const { run, busy, error: serverError, setError: setServerError } = useGuideAction();
  const [f, setF] = useState<SourceForm>(() => (editing ? sourceToForm(editing) : emptySource()));
  const [idTouched, setIdTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof SourceForm>(k: K, v: SourceForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const juris = meta.source_jurisdictions ?? ["national"];

  const save = async () => {
    setServerError(null);
    const built = buildSource(f, !editing);
    if ("error" in built) return setError(built.error);
    setError(null);
    if (editing) {
      const changes = sourceChanges(f, editing);
      if (Object.keys(changes).length === 0) return setError("Change at least one field.");
      await run(async () => (await dgCall(`sources/${encodeURIComponent(editing.id)}`, "PATCH", { changes })).error ?? null, onClose);
    } else {
      await run(async () => (await dgCall("sources", "POST", built.body)).error ?? null, onClose);
    }
  };

  return (
    <SectionCard
      id="source-form"
      title={editing ? `Edit source: ${editing.id}` : "Add a source"}
      subtitle="Record the official document exactly as it names itself. Leave the link empty unless you have it from the document."
    >
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} sx={{ display: "grid", gap: 2.5 }}>
        <Box sx={grid}>
          <TextInput
            id="source-title" label="Title" value={f.title} disabled={busy} maxLength={200}
            onChange={(v) => { set("title", v); if (!editing && !idTouched) set("id", suggestSourceId(v)); }}
          />
          <TextInput id="source-edition" label="Edition" value={f.edition} disabled={busy} maxLength={200} hint="As printed, for example Version 3 published 10 April 2026." onChange={(v) => set("edition", v)} />
          <TextInput id="source-issuer" label="Issuer" value={f.issuer} disabled={busy} maxLength={200} onChange={(v) => set("issuer", v)} />
          <GuideSelect
            id="source-jurisdiction" label="Jurisdiction" value={f.jurisdiction} disabled={busy}
            options={[{ value: "", label: "Choose" }, ...juris.map((j) => ({ value: j, label: j === "national" ? "National" : j }))]}
            onChange={(v) => set("jurisdiction", v)}
          />
          {!editing && (
            <TextInput
              id="source-id" label="ID" value={f.id} disabled={busy} maxLength={80} hint="Lower-case letters, digits and hyphens. It cannot be changed later."
              onChange={(v) => { setIdTouched(true); set("id", v.toLowerCase()); }}
            />
          )}
          <FormField id="source-published" label="Published on" hint="Optional.">
            <OutlinedInput id="source-published" type="date" value={f.published_on} disabled={busy} onChange={(e) => set("published_on", e.target.value)} sx={fieldSx} />
          </FormField>
          <FormField id="source-in-force" label="In force from" hint="Optional.">
            <OutlinedInput id="source-in-force" type="date" value={f.in_force_from} disabled={busy} onChange={(e) => set("in_force_from", e.target.value)} sx={fieldSx} />
          </FormField>
          <TextInput id="source-url" label="Link" value={f.url} disabled={busy} maxLength={500} placeholder="https://" onChange={(v) => set("url", v)} />
        </Box>
        <TextInput id="source-notes" label="Notes" value={f.notes} disabled={busy} multiline minRows={2} maxLength={2000} onChange={(v) => set("notes", v)} />
        {(error || serverError) && <Alert severity="error">{error ?? serverError}</Alert>}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          <AppButton type="submit" variant="primary" loading={busy}>{editing ? "Save source" : "Add source"}</AppButton>
          <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        </Box>
      </Box>
    </SectionCard>
  );
}

/** Mark a source replaced by another. Rules citing it become stale (treated as drafts) until re-verified. */
function SupersedeDialog({ source, all, onClose }: { source: DgSource; all: DgSource[]; onClose: () => void }) {
  const { run, busy, error, setError } = useGuideAction();
  const [by, setBy] = useState("");
  const [note, setNote] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const options = all.filter((s) => s.id !== source.id && s.status === "current");
  const go = async () => {
    if (!by) return setLocal("Choose the source that replaces this one.");
    if (!note.trim()) return setLocal("Say why this source is replaced.");
    setLocal(null);
    setError(null);
    await run(async () => (await dgCall(`sources/${encodeURIComponent(source.id)}/supersede`, "POST", { superseded_by: by, note: note.trim() })).error ?? null, onClose);
  };
  return (
    <Dialog
      open onClose={busy ? undefined : onClose} aria-labelledby="supersede-title"
      PaperProps={{ sx: { m: 2, width: "min(520px, calc(100% - 32px))", borderRadius: "16px", bgcolor: "var(--surface)", backgroundImage: "none", border: "1px solid var(--border)", p: { xs: 2.5, sm: 3 } } }}
    >
      <Box component="h2" id="supersede-title" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>Mark as superseded</Box>
      <Box component="p" sx={{ m: 0, mt: 0.75, mb: 2.5, fontSize: 14, lineHeight: 1.55, color: "var(--muted)", overflowWrap: "anywhere" }}>
        {source.title} ({source.edition}). Every validated rule that cites it becomes stale and can only raise REVIEW until a reviewer re-verifies it. This cannot be undone here.
      </Box>
      <Box sx={{ display: "grid", gap: 2 }}>
        <GuideSelect
          id="supersede-by" label="Replaced by" value={by} disabled={busy} onChange={setBy}
          options={[{ value: "", label: options.length ? "Choose the new source" : "Add the new source first" }, ...options.map((s) => ({ value: s.id, label: `${s.title} (${s.edition})` }))]}
        />
        <TextInput id="supersede-note" label="Reason" value={note} disabled={busy} multiline minRows={2} maxLength={500} onChange={setNote} />
        {(local || error) && <Alert severity="error">{local ?? error}</Alert>}
      </Box>
      <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        <AppButton variant="danger" onClick={go} loading={busy}>Mark as superseded</AppButton>
      </Box>
    </Dialog>
  );
}

function Status({ s }: { s: DgSource }) {
  return s.status === "current" ? <Tag tone="pass">Current</Tag> : <Tag tone="verify">Superseded</Tag>;
}

function Issuer({ s }: { s: DgSource }) {
  const dates = [s.published_on && `Published ${formatStamp(s.published_on)}`, s.in_force_from && `In force ${formatStamp(s.in_force_from)}`].filter(Boolean);
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ overflowWrap: "anywhere" }}>{s.issuer} · {s.jurisdiction === "national" ? "National" : s.jurisdiction}</Box>
      {dates.map((d) => <Box key={String(d)} sx={muted}>{d}</Box>)}
      {s.url && (
        <Box component="a" href={s.url} target="_blank" rel="noreferrer noopener" sx={{ ...muted, color: "var(--link)", display: "block" }}>Open the document</Box>
      )}
    </Box>
  );
}

/** The official-page check: flags a possible new edition for a person; it never changes the source or its rules. */
function Watch({ s }: { s: DgSource }) {
  if (s.status !== "current" || !s.watch_status) return null;
  const when = s.watch_checked_at ? ` · ${formatStamp(s.watch_checked_at)}` : "";
  if (s.watch_status === "changed") {
    const rules = s.rule_count ? ` ${s.rule_count} rule${s.rule_count === 1 ? "" : "s"} cite this source.` : "";
    return (
      <Box sx={{ mt: 0.75, display: "grid", gap: 0.5 }}>
        <Box><Tag tone="review">Update found: needs review</Tag></Box>
        <Box sx={{ ...muted, color: "var(--text)" }}>{s.watch_note}{rules}</Box>
      </Box>
    );
  }
  const label = { ok: "Official page unchanged", error: "Page check failed", skipped: "Not watched" }[s.watch_status];
  return (
    <Box sx={{ mt: 0.75 }}>
      <Box sx={muted}>{label}{s.watch_status === "skipped" ? "" : when}</Box>
      {(s.watch_status === "error" || s.watch_status === "skipped") && s.watch_note && <Box sx={muted}>{s.watch_note}</Box>}
    </Box>
  );
}

function Checked({ s }: { s: DgSource }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      {s.checked_on ? <Box>Checked {formatStamp(s.checked_on)}</Box> : <Box sx={muted}>Not checked</Box>}
      {s.checked_by && <Box sx={muted}>{s.checked_by}</Box>}
      <Watch s={s} />
    </Box>
  );
}

/** When the official pages were last checked, with a button to check them now. */
function WatchPanel({ watch, changed, canEdit }: { watch: DgSourceWatch | null; changed: number; canEdit: boolean }) {
  const { run, busy, error } = useGuideAction();
  const [note, setNote] = useState<string | null>(null);
  const checkNow = () => run(async () => {
    const r = await dgCall<{ started: boolean }>("source-watch", "POST", {});
    if (r.error) return r.error;
    setNote(r.data?.started ? "Checking the official pages now. Reload this page in a minute or two to see the results." : "A check is already running.");
    return null;
  });
  const schedule = watch?.enabled
    ? `Official pages are checked every ${watch.interval_hours} hours${watch.last_run_at ? `; last run ${formatStamp(watch.last_run_at)}` : ""}.`
    : "The daily check of official pages is off on this server; use Check official pages now.";
  return (
    <Box sx={{ display: "grid", gap: 1.5 }}>
      {changed > 0 && (
        <Alert severity="warning">
          {changed === 1 ? "1 source" : `${changed} sources`} may have a new edition. Open the official page and check it. If it is a new edition, add it as a new source and mark the old one superseded: rules citing it then raise REVIEW until a reviewer re-verifies them. If nothing that the rules use changed, choose Mark update reviewed. No rule changes by itself.
        </Alert>
      )}
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}>
        <Box sx={muted}>{schedule}{watch?.running ? " A check is running now." : ""}</Box>
        {canEdit && <AppButton size="small" loading={busy} disabled={watch?.running} onClick={() => void checkNow()}>Check official pages now</AppButton>}
      </Box>
      {(note || error) && <Alert severity={error ? "error" : "info"}>{error ?? note}</Alert>}
    </Box>
  );
}

/** The source register: official documents with edition and status; add, edit, mark checked, mark superseded. */
export default function SourcesRegister({
  sources, meta, watch = null, canEdit, canValidate,
}: { sources: DgSource[]; meta: DgMeta; watch?: DgSourceWatch | null; canEdit: boolean; canValidate: boolean }) {
  const [seg, setSeg] = useState<Seg>("all");
  const [juris, setJuris] = useState("all");
  const [form, setForm] = useState<DgSource | "new" | null>(null);
  const [superseding, setSuperseding] = useState<DgSource | null>(null);
  const { run, busy, error } = useGuideAction();
  const current = sources.filter((s) => s.status === "current").length;
  const jurisdictions = useMemo(() => [...new Set(sources.map((s) => s.jurisdiction))].sort(), [sources]);
  const shown = sources.filter((s) => (seg === "all" || s.status === seg) && (juris === "all" || s.jurisdiction === juris));
  const byId = new Map(sources.map((s) => [s.id, s]));
  const checked = (s: DgSource) => run(async () => (await dgCall(`sources/${encodeURIComponent(s.id)}/checked`, "POST", {})).error ?? null);
  const reviewed = (s: DgSource) => run(async () => (await dgCall(`sources/${encodeURIComponent(s.id)}/watch/reviewed`, "POST", {})).error ?? null);
  const changed = sources.filter((s) => s.status === "current" && s.watch_status === "changed").length;

  const actions = (s: DgSource) => (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
      {canEdit && <AppButton size="small" disabled={busy} onClick={() => setForm(s)} aria-label={`Edit ${s.id}`}>Edit</AppButton>}
      {canEdit && <AppButton size="small" disabled={busy} onClick={() => void checked(s)} aria-label={`Mark ${s.id} checked`}>Mark checked</AppButton>}
      {canEdit && s.status === "current" && s.watch_status === "changed" && (
        <AppButton size="small" disabled={busy} onClick={() => void reviewed(s)} aria-label={`Mark update to ${s.id} reviewed`}>Mark update reviewed</AppButton>
      )}
      {canValidate && s.status === "current" && (
        <AppButton size="small" disabled={busy} onClick={() => setSuperseding(s)} aria-label={`Mark ${s.id} superseded`}>Mark superseded</AppButton>
      )}
    </Box>
  );

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Box component="section" aria-label="Source totals" sx={kpiGridSx(4)}>
        <KpiTile label="Sources" value={sources.length} />
        <KpiTile label="Current" value={current} hint="Rules citing these can stay validated" tone="PASS" />
        <KpiTile label="Superseded" value={sources.length - current} hint="Rules citing these are stale" tone="VERIFY" />
        <KpiTile label="Updates to review" value={changed} hint="Official page changed since last reviewed" tone={changed ? "REVIEW" : "neutral"} />
      </Box>
      <WatchPanel watch={watch} changed={changed} canEdit={canEdit} />
      {form && canEdit && <SourceFormCard key={form === "new" ? "new" : form.id} editing={form === "new" ? null : form} meta={meta} onClose={() => setForm(null)} />}
      {error && <Alert severity="error">{error}</Alert>}
      <SectionCard
        title="Source register"
        subtitle="The official documents the rules are taken from, with the edition and whether it is still the current one."
        actions={
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
            <Segments
              label="Filter sources by status" value={seg} onChange={setSeg}
              segments={[{ key: "all", label: "All", count: sources.length }, { key: "current", label: "Current", count: current }, { key: "superseded", label: "Superseded", count: sources.length - current }]}
            />
            <Select
              value={juris} onChange={(e) => setJuris(e.target.value)} SelectDisplayProps={{ "aria-label": "Filter by jurisdiction" }} MenuProps={menuProps}
              sx={{ ...fieldSx, height: 36, width: 180, fontSize: 14, borderRadius: "999px" }}
            >
              <MenuItem value="all">All jurisdictions</MenuItem>
              {jurisdictions.map((j) => <MenuItem key={j} value={j}>{j === "national" ? "National" : j}</MenuItem>)}
            </Select>
            {canEdit && form !== "new" && <AppButton size="small" variant="primary" onClick={() => setForm("new")}>Add source</AppButton>}
          </Box>
        }
      >
        {shown.length === 0 ? (
          <EmptyState icon="rules" title="No sources in this view" body="Try another status or jurisdiction." />
        ) : (
          <TableScroll minWidth={{ xs: 0, sm: 980 }} label="Sources">
            <Box component="table" sx={tableSx}>
              <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
                <tr>
                  <Box component="th" sx={{ minWidth: 260 }}>Source · edition</Box>
                  <Box component="th" sx={{ minWidth: 170 }}>Issuer · dates</Box>
                  <th>Last checked</th>
                  <th style={{ width: 1 }}>Status</th>
                  {(canEdit || canValidate) && <Box component="th" sx={{ width: 1, minWidth: 250 }}>Actions</Box>}
                </tr>
              </Box>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id} data-status={s.status}>
                    <td>
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                        <Box sx={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" }}>{s.id}</Box>
                        <Box sx={phoneOnly}><Status s={s} /></Box>
                      </Box>
                      <Box sx={{ fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{s.title}</Box>
                      <Box sx={muted}>{s.edition}</Box>
                      {s.status === "superseded" && s.superseded_by && (
                        <Box sx={{ ...muted, color: "var(--verify)", fontWeight: 600 }}>Replaced by {byId.get(s.superseded_by)?.title ?? s.superseded_by}</Box>
                      )}
                      <Box sx={{ ...phoneOnly, mt: 1, display: { xs: "grid", sm: "none" }, gap: 0.75 }}>
                        <Issuer s={s} />
                        <Checked s={s} />
                        {(canEdit || canValidate) && actions(s)}
                      </Box>
                    </td>
                    <Box component="td" sx={smUpCell}><Issuer s={s} /></Box>
                    <Box component="td" sx={smUpCell}><Checked s={s} /></Box>
                    <Box component="td" sx={{ ...smUpCell, whiteSpace: "nowrap" }}><Status s={s} /></Box>
                    {(canEdit || canValidate) && <Box component="td" sx={smUpCell}>{actions(s)}</Box>}
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>
      {superseding && <SupersedeDialog source={superseding} all={sources} onClose={() => setSuperseding(null)} />}
    </Box>
  );
}
