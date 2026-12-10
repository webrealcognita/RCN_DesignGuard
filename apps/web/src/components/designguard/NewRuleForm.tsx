"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import { dgCall } from "@/lib/dgGuides";
import { buildNewRule, emptyNewRule, type NewRuleForm as Form } from "@/lib/dgRules";
import type { DgMeta, DgSource } from "@/lib/dgTypes";
import { GuideSelect } from "./guides/shared";
import { AppliesEditor, sourceOptions, TextInput, ValueByEditor } from "./RuleFields";

const TYPE_LABEL: Record<string, string> = { max: "Maximum (must not exceed)", min: "Minimum (must be at least)", text_present: "Text present on the drawings" };
const grid = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" } as const;
const sub = { fontSize: 13, fontWeight: 650, color: "var(--heading)" } as const;

/** Add a rule to a library. It is saved as a draft: it can only raise REVIEW until a different person validates it. */
export default function NewRuleForm({ meta, sources, onClose }: { meta: DgMeta; sources: DgSource[]; onClose: () => void }) {
  const router = useRouter();
  const libs = meta.rule_libraries ?? [];
  const [lib, setLib] = useState(libs[0]?.id ?? "");
  const [f, setF] = useState<Form>(emptyNewRule);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const measures = [...Object.entries(meta.measures ?? {}), ...Object.entries(meta.derived ?? {})].map(([k, m]) => ({ value: k, label: `${m.label} (${k})` }));
  const text = f.type === "text_present";

  const save = async () => {
    if (!lib) return setError("Choose the library to add the rule to.");
    const built = buildNewRule(f);
    if ("error" in built) return setError(built.error);
    setError(null);
    setBusy(true);
    const res = await dgCall(`rules/${encodeURIComponent(lib)}`, "POST", built);
    if (res.error) {
      setBusy(false);
      return setError(res.error);
    }
    router.push(`/designguard/rules/${encodeURIComponent(lib)}/${encodeURIComponent(String(built.rule.id))}`);
  };

  return (
    <SectionCard
      id="newrule"
      title="New rule"
      subtitle="The rule starts as a draft and can only raise REVIEW. A different reviewer must validate it before it can raise FAIL."
    >
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} sx={{ display: "grid", gap: 2.5 }}>
        <Box sx={grid}>
          <GuideSelect id="new-rule-library" label="Library" value={lib} onChange={setLib} disabled={busy}
            options={libs.map((l) => ({ value: l.id, label: `${l.name} (${l.layer})` }))} />
          <TextInput id="new-rule-id" label="Rule ID" value={f.id} disabled={busy} placeholder="e.g. VIC-A2-2" maxLength={40} onChange={(v) => set("id", v.toUpperCase())} hint="Capital letters, digits and hyphens. It cannot be changed later." />
          <GuideSelect id="new-rule-type" label="Type" value={f.type} disabled={busy}
            options={(meta.rule_types ?? []).map((t) => ({ value: t, label: TYPE_LABEL[t] ?? t }))} onChange={(v) => set("type", v)} />
          <GuideSelect id="new-rule-severity" label="Severity" value={f.severity} disabled={busy}
            options={(meta.severities ?? []).map((v) => ({ value: v, label: v }))} onChange={(v) => set("severity", v)} />
        </Box>
        <TextInput id="new-rule-title" label="Title" value={f.title} disabled={busy} maxLength={200} onChange={(v) => set("title", v)} />
        <Box sx={grid}>
          <TextInput id="new-rule-clause" label="Clause" value={f.clause} disabled={busy} maxLength={300} placeholder="e.g. VPP Clause 54.02-1 Standard A2-1" onChange={(v) => set("clause", v)} />
          <GuideSelect id="new-rule-source" label="Source" value={f.source_id} disabled={busy} options={sourceOptions(sources)} onChange={(v) => set("source_id", v)} />
          <TextInput id="new-rule-edition" label="Edition used" value={f.edition} disabled={busy} maxLength={200} hint="Optional. The edition the value was read from." onChange={(v) => set("edition", v)} />
        </Box>

        {text ? (
          <Box sx={{ display: "grid", gap: 2 }}>
            <TextInput id="new-rule-patterns" label="Search patterns" value={f.patterns} disabled={busy} multiline minRows={3} hint="One per line. The rule is met when any appears on the drawings." onChange={(v) => set("patterns", v)} />
            <TextInput id="new-rule-requirement" label="Requirement wording" value={f.requirement} disabled={busy} hint="Optional. Shown in findings." onChange={(v) => set("requirement", v)} />
          </Box>
        ) : (
          <Box sx={{ display: "grid", gap: 2 }}>
            <Box sx={grid}>
              <GuideSelect id="new-rule-measure" label="Measurement checked" value={f.measure} disabled={busy}
                options={[{ value: "", label: "Choose a measurement" }, ...measures]} onChange={(v) => set("measure", v)} />
              <GuideSelect id="new-rule-limit" label="Limit" value={f.limit} disabled={busy}
                options={[{ value: "value", label: "One limit for every job" }, { value: "value_by", label: "A limit that depends on the job" }]}
                onChange={(v) => set("limit", v as Form["limit"])} />
              {f.limit === "value" && <TextInput id="new-rule-value" label="Limit value" value={f.value} disabled={busy} inputMode="decimal" onChange={(v) => set("value", v)} />}
            </Box>
            {f.limit === "value_by" && (
              <ValueByEditor idp="new-rule" keys={meta.value_by_keys ?? []} vbKey={f.vbKey} rows={f.vbRows} disabled={busy} onKey={(v) => set("vbKey", v)} onRows={(v) => set("vbRows", v)} />
            )}
          </Box>
        )}

        <Box sx={{ display: "grid", gap: 1 }}>
          <Box sx={sub}>Applies when</Box>
          <AppliesEditor idp="new-rule" keys={meta.applies_keys ?? []} rows={f.applies} disabled={busy} onChange={(v) => set("applies", v)} />
        </Box>
        <TextInput id="new-rule-action" label="Corrective action" value={f.corrective_action} disabled={busy} multiline minRows={2} maxLength={500} onChange={(v) => set("corrective_action", v)} />
        <TextInput id="new-rule-note" label="Reason for adding" value={f.note} disabled={busy} multiline minRows={2} maxLength={500} hint="Required. Shown in the history." onChange={(v) => set("note", v)} />
        {error && <Alert severity="error">{error}</Alert>}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          <AppButton type="submit" variant="primary" loading={busy}>Add rule</AppButton>
          <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        </Box>
      </Box>
    </SectionCard>
  );
}
