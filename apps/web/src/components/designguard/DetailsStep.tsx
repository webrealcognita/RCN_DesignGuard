"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Checkbox from "@mui/material/Checkbox";
import Collapse from "@mui/material/Collapse";
import MenuItem from "@mui/material/MenuItem";
import OutlinedInput from "@mui/material/OutlinedInput";
import Select from "@mui/material/Select";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import FactGrid from "@/components/ui/FactGrid";
import { fieldSx, FieldLabel, FormField, menuProps, wrapSelectSx } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { firstOnPhone, phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { useToast } from "@/components/ui/Toast";
import { librariesFor, libraryName, libraryStatusNote, type LibraryKind } from "@/lib/dgFormat";
import { buildingClassLabel, buildingTypeLabel } from "@/lib/dgRules";
import type { DgDetails, DgLibrary, DgMeta, DgProject, DgRuleRow } from "@/lib/dgTypes";
import { Tag } from "./StatusTag";

export type JobFacts = { title: string; state: string; address: string; suburb: string; lot: string | null };

const DENSITY_CODES = [
  "R2", "R2.5", "R5", "R10", "R12.5", "R15", "R17.5", "R20", "R25", "R30", "R35", "R40", "R50", "R60", "R80",
  "R-MD25", "R-MD30", "R-MD35", "R-MD40", "R-MD50", "R-MD60",
];

/** Select value for "Other (type the name)"; saved as an empty library plus the typed `<field>_other` name. */
const OTHER = "__other__";
const PLACES = ["council", "estate", "client"] as const;
type Place = (typeof PLACES)[number];
const otherKey = (k: Place) => `${k}_other` as const;

const EMPTY: DgDetails = {
  council: "", estate: "", client: "", council_other: "", estate_other: "", client_other: "", zone: "", overlays: [], density_code: "", drafter: "", revision: "", building_class: "", building_type: "",
};

const pick = (p: DgProject | null): DgDetails =>
  p
    ? {
        council: p.council || (p.council_other ? OTHER : ""), estate: p.estate || (p.estate_other ? OTHER : ""),
        client: p.client || (p.client_other ? OTHER : ""),
        council_other: p.council_other ?? "", estate_other: p.estate_other ?? "", client_other: p.client_other ?? "", zone: p.zone ?? "",
        overlays: p.overlays ?? [], density_code: p.density_code ?? "", drafter: p.drafter ?? "", revision: p.revision ?? "",
        building_class: p.building_class ?? "", building_type: p.building_type ?? "",
      }
    : EMPTY;

const same = (a: DgDetails, b: DgDetails) => JSON.stringify(a) === JSON.stringify(b);

type Option = { value: string; label: string; suffix?: string };

/** Select arrow in the app's stroke-icon style; MUI passes the positioning class names. */
function Chevron({ className }: { className?: string }) {
  return (
    <Box component="span" className={className} sx={{ display: "grid", pointerEvents: "none" }}>
      <Icon name="chevronDown" size={18} />
    </Box>
  );
}

function SelectField({
  id, label, value, options, empty, onChange, disabled,
}: {
  id: string;
  label: string;
  value: string;
  options: Option[];
  empty: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  // A saved value that is no longer offered (library removed) still shows, so the select never goes blank.
  const all = value && !options.some((o) => o.value === value) ? [...options, { value, label: value }] : options;
  const render = (v: string) => {
    const o = all.find((x) => x.value === v);
    if (!o) return <Box component="span" sx={{ color: "var(--muted)" }}>{empty}</Box>;
    return (
      <Box component="span" sx={{ minWidth: 0 }}>
        {o.label}
        {o.suffix && <Box component="span" sx={{ color: "var(--muted)", fontWeight: 500 }}> ({o.suffix})</Box>}
      </Box>
    );
  };
  return (
    <FormField id={id} label={label}>
      <Select
        labelId={`${id}-label`}
        SelectDisplayProps={{ id } as object}
        value={value}
        displayEmpty
        disabled={disabled}
        onChange={(e) => onChange(String(e.target.value))}
        input={<OutlinedInput sx={wrapSelectSx} />}
        MenuProps={menuProps}
        renderValue={render}
        IconComponent={Chevron}
      >
        <MenuItem value="">
          <Box component="span" sx={{ color: "var(--muted)" }}>{empty}</Box>
        </MenuItem>
        {all.map((o) => (
          <MenuItem key={o.value} value={o.value}>
            {o.label}
            {o.suffix && <Box component="span" sx={{ ml: 0.75, color: "var(--muted)", fontSize: 13 }}>({o.suffix})</Box>}
          </MenuItem>
        ))}
      </Select>
    </FormField>
  );
}

const libOptions = (libs: DgLibrary[]): Option[] => [
  ...libs.map((l) => ({ value: l.id, label: l.name, suffix: libraryStatusNote(l) })),
  { value: OTHER, label: "Other (type the name)" },
];

/** The details as the engine takes them: "Other" becomes an empty library and the typed name. */
export function toSaved(d: DgDetails): DgDetails {
  const out = { ...d };
  for (const k of PLACES) {
    const other = d[k] === OTHER;
    out[k] = other ? "" : d[k];
    out[otherKey(k)] = other ? (d[otherKey(k)] ?? "").trim() : "";
  }
  return out;
}

/** Names typed under "Other" (they bring no rules). */
const otherNames = (d: DgDetails): string[] => PLACES.filter((k) => d[k] === OTHER && d[otherKey(k)]?.trim()).map((k) => d[otherKey(k)]!.trim());

const LAYERS: Record<string, string> = { national: "National", state: "State", council: "Council", estate: "Estate", client: "Client" };
const layerName = (l: string | null) => (l ? LAYERS[l] ?? l : "—");
const mono = { fontFamily: "var(--mono)", fontSize: "13px !important", fontWeight: 600, whiteSpace: "nowrap" } as const;

function RulesTable({ rules, muted = false }: { rules: DgRuleRow[]; muted?: boolean }) {
  return (
    // Phones: rule id and layer move into the requirement cell, so the table fits without sideways scrolling.
    <TableScroll minWidth={{ xs: 0, sm: 680 }} label={muted ? "Rules that do not apply" : "Applicable rules"}>
      <Box component="table" sx={{ ...tableSx, ...(muted && { "& td": { color: "var(--muted)" } }) }}>
        <thead>
          <tr>
            <Box component="th" scope="col" sx={smUpCell}>Rule</Box>
            <Box component="th" scope="col" sx={firstOnPhone}>Requirement</Box>
            <Box component="th" scope="col" sx={smUpCell}>Layer</Box>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r) => (
            <tr key={`${r.library}:${r.id}`}>
              <Box component="td" sx={{ ...smUpCell, ...mono }}>{r.id}</Box>
              <Box component="td" sx={firstOnPhone}>
                <Box sx={{ ...phoneOnly, ...mono, mb: 0.25, color: "var(--muted)" }}>{`${r.id} · ${layerName(r.layer)}`}</Box>
                <Box sx={{ fontWeight: 600, color: muted ? "inherit" : "var(--heading)" }}>{r.title}</Box>
                {r.clause && <Box sx={{ mt: 0.25, fontSize: 12.5, color: "var(--muted)" }}>{r.clause}</Box>}
              </Box>
              <Box component="td" sx={{ ...smUpCell, whiteSpace: "nowrap" }}>{layerName(r.layer)}</Box>
              <td>{r.validated ? <Tag tone="pass">validated</Tag> : <Tag tone="review">draft</Tag>}</td>
            </tr>
          ))}
        </tbody>
      </Box>
    </TableScroll>
  );
}

function RulesPreview({ project, rules, rulesError, dirty }: { project: DgProject | null; rules: DgRuleRow[] | null; rulesError: boolean; dirty: boolean }) {
  const [showOff, setShowOff] = useState(false);
  if (!project) {
    return (
      <SectionCard title="Rules that will be checked">
        <EmptyState icon="rules" title="Save the details to see the rules" body="The rules are chosen from the state, council, estate, client, zone and overlays." />
      </SectionCard>
    );
  }
  if (rulesError || !rules) {
    return (
      <SectionCard title="Rules that will be checked">
        <Alert severity="error">Could not load the rules for this job. Try again shortly.</Alert>
      </SectionCard>
    );
  }
  const on = rules.filter((r) => r.applies);
  const off = rules.filter((r) => !r.applies);
  const v = on.filter((r) => r.validated).length;
  return (
    <SectionCard
      title="Rules that will be checked"
      subtitle={
        <>
          {`${on.length} rules apply (${v} validated, ${on.length - v} draft).`}
          {dirty && <Box component="span" sx={{ color: "var(--verify)", fontWeight: 600 }}> Save the details to update this list.</Box>}
        </>
      }
    >
      {on.length ? (
        <RulesTable rules={on} />
      ) : (
        <EmptyState icon="rules" title="No rules apply yet" body="Choose the council, estate and client for this job, then save." />
      )}
      {off.length > 0 && (
        <Box sx={{ mt: 2.5, pt: 2, borderTop: "1px solid var(--row)" }}>
          <ButtonBase
            onClick={() => setShowOff((s) => !s)}
            aria-expanded={showOff}
            sx={{
              gap: 1, px: 1, py: 0.75, ml: -1, borderRadius: "8px", fontSize: 13.5, fontWeight: 650, color: "var(--link)", fontFamily: "inherit",
              "&:hover": { bgcolor: "var(--subtle)" }, "&.Mui-focusVisible": { boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 35%, transparent)" },
            }}
          >
            <Box sx={{ display: "grid", transition: "transform .2s var(--ease)", transform: showOff ? "rotate(180deg)" : "none" }}>
              <Icon name="chevronDown" size={16} strokeWidth={2.2} />
            </Box>
            {showOff ? "Hide" : "Show"} {off.length} {off.length === 1 ? "rule that doesn't" : "rules that don't"} apply to this zone or overlay
          </ButtonBase>
          <Collapse in={showOff} unmountOnExit>
            <Box sx={{ mt: 1.5 }}>
              <RulesTable rules={off} muted />
            </Box>
          </Collapse>
        </Box>
      )}
    </SectionCard>
  );
}

function ReadOnlyDetails({ d, meta, state }: { d: DgDetails; meta: DgMeta; state: string }) {
  const lib = (k: LibraryKind, id: string) => {
    const place = k.slice(0, -1) as Place;
    return id === OTHER ? `${d[otherKey(place)]} (no rule library yet)` : libraryName(meta, k, state, id);
  };
  return (
    <>
      <FactGrid
        items={[
          { label: "Council", value: lib("councils", d.council) },
          { label: "Estate", value: lib("estates", d.estate) },
          { label: "Client", value: lib("clients", d.client) },
          { label: "Zone", value: d.zone || "Not set" },
          { label: "Building class", value: buildingClassLabel(d.building_class) },
          { label: "Building type", value: buildingTypeLabel(d.building_type) },
          { label: "Overlays", value: d.overlays.length ? d.overlays.join(", ") : "None" },
          ...(state === "WA" ? [{ label: "Density code", value: d.density_code || "Not set" }] : []),
          { label: "Drafter", value: d.drafter || "Not set" },
          { label: "Revision", value: d.revision || "Not set" },
        ]}
      />
      <Box sx={{ mt: 2.5, display: "flex", gap: 1, alignItems: "center", fontSize: 13, color: "var(--muted)" }}>
        <Icon name="lock" size={16} />
        Changing these needs the &ldquo;Run DesignGuard assessments&rdquo; permission.
      </Box>
    </>
  );
}

/** Step 1: the job's property (read-only, from RDMS), the rule-selecting details, and the rules they bring in. */
export default function DetailsStep({
  jobRef, job, project, meta, rules, rulesError, canAssess,
}: {
  jobRef: string;
  job: JobFacts;
  project: DgProject | null;
  meta: DgMeta;
  rules: DgRuleRow[] | null;
  rulesError: boolean;
  canAssess: boolean;
}) {
  const router = useRouter();
  const [toast, show] = useToast();
  const [, startRefresh] = useTransition();
  const saved = pick(project);
  const [typed, setD] = useState<DgDetails>(saved);
  // Once revisions exist the label belongs to the drawings step, so the form never changes it.
  const locked = (project?.revisions?.length ?? 0) > 0;
  const d = locked ? { ...typed, revision: saved.revision } : typed;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = !same(d, saved);
  const state = job.state;
  const stateName = meta.states?.[state] ?? state;
  const configured = meta.libraries?.states_configured ?? [];
  const set = <K extends keyof DgDetails>(k: K, v: DgDetails[K]) => setD((x) => ({ ...x, [k]: v }));

  const councils = librariesFor(meta, "councils", state);
  const estates = librariesFor(meta, "estates", state);
  const clients = librariesFor(meta, "clients", state);
  const overlays = Object.entries(meta.overlays ?? {});

  async function save() {
    const unnamed = PLACES.find((k) => d[k] === OTHER && !d[otherKey(k)]?.trim());
    if (unnamed) {
      setError(`Type the ${unnamed} name, or choose "None / not applicable".`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobRef)}/designguard`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toSaved(d)),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof body?.error === "string" ? body.error : `Could not save the details (${res.status}).`);
        return;
      }
      const hadFiles = (project?.files.length ?? 0) > 0;
      show(hadFiles ? "Details saved. Re-run the assessment to update the results." : "Details saved. Upload the drawings next.");
      startRefresh(() => router.refresh());
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <SectionCard
        title="Property"
        subtitle="From the RDMS job. Edit these on the job."
        actions={
          <AppButton size="small" component={NextLink} href={`/jobs/${jobRef}`} startIcon={<Icon name="back" size={16} />}>
            Open job
          </AppButton>
        }
      >
        <FactGrid
          items={[
            { label: "Name", value: job.title },
            { label: "State", value: stateName === state ? state : `${state} · ${stateName}` },
            { label: "Address", value: job.address },
            { label: "Suburb", value: job.suburb },
            { label: "Lot", value: job.lot || "Not set" },
          ]}
        />
      </SectionCard>

      <SectionCard
        title="Rules and client"
        subtitle="The rules applied are chosen from these details: national, state, council, estate and client requirements."
      >
        {!configured.includes(state) && (
          <Alert severity="warning" sx={{ mb: 2.5 }}>
            No state rule library is configured for {stateName} yet. Only national rules{councils.length || estates.length ? ", and the council and estate rules you choose," : ""} will apply.
          </Alert>
        )}
        {otherNames(d).length > 0 && (
          <Alert severity="info" sx={{ mb: 2.5 }}>
            No rule library yet for {otherNames(d).join(", ")}: only national and state rules{otherNames(d).length < 3 ? " and the libraries you chose" : ""} apply.
            Ask the compliance team to add its guide.
          </Alert>
        )}
        {canAssess ? (
          <Box component="form" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
            {/* Two columns at most (one below ~740px), wide enough that library names read in full. */}
            <Box
              sx={{
                display: "grid", columnGap: 2.5, rowGap: 2.5, alignItems: "start",
                gridTemplateColumns: "repeat(auto-fill, minmax(max(min(100%, 360px), calc(50% - 10px)), 1fr))",
              }}
            >
              <Box sx={{ display: "grid", gap: 1.25 }}>
                <SelectField
                  id="dg-council" label="Council" value={d.council} onChange={(v) => set("council", v)}
                  options={libOptions(councils)} empty="None / not applicable"
                />
                {d.council === OTHER && (
                  <FormField id="dg-council-other" label="Council name">
                    <OutlinedInput id="dg-council-other" value={d.council_other ?? ""} onChange={(e) => set("council_other", e.target.value)}
                      inputProps={{ maxLength: 120 }} placeholder="Type the council name" sx={fieldSx} />
                  </FormField>
                )}
              </Box>
              <Box sx={{ display: "grid", gap: 1.25 }}>
                <SelectField
                  id="dg-estate" label="Estate" value={d.estate} onChange={(v) => set("estate", v)}
                  options={libOptions(estates)} empty="None / not applicable"
                />
                {d.estate === OTHER && (
                  <FormField id="dg-estate-other" label="Estate name">
                    <OutlinedInput id="dg-estate-other" value={d.estate_other ?? ""} onChange={(e) => set("estate_other", e.target.value)}
                      inputProps={{ maxLength: 120 }} placeholder="Type the estate name" sx={fieldSx} />
                  </FormField>
                )}
              </Box>
              <Box sx={{ display: "grid", gap: 1.25 }}>
                <SelectField
                  id="dg-client" label="Client" value={d.client} onChange={(v) => set("client", v)}
                  options={libOptions(clients)} empty="None / not applicable"
                />
                {d.client === OTHER && (
                  <FormField id="dg-client-other" label="Client name">
                    <OutlinedInput id="dg-client-other" value={d.client_other ?? ""} onChange={(e) => set("client_other", e.target.value)}
                      inputProps={{ maxLength: 120 }} placeholder="Type the client name" sx={fieldSx} />
                  </FormField>
                )}
              </Box>
              <SelectField
                id="dg-zone" label="Zone" value={d.zone} onChange={(v) => set("zone", v)}
                options={(meta.zones ?? []).map((z) => ({ value: z, label: z }))} empty="Unknown"
              />
              <SelectField
                id="dg-building-class" label="Building class (NCC)" value={d.building_class} onChange={(v) => set("building_class", v)}
                options={(meta.building_classes ?? []).map((c) => ({ value: c, label: buildingClassLabel(c) }))} empty="Not set"
              />
              <SelectField
                id="dg-building-type" label="Building type" value={d.building_type} onChange={(v) => set("building_type", v)}
                options={(meta.building_types ?? []).map((t) => ({ value: t, label: buildingTypeLabel(t) }))} empty="Not set"
              />
              {state === "WA" && (
                <SelectField
                  id="dg-density" label="Density code (R-Code)" value={d.density_code} onChange={(v) => set("density_code", v)}
                  options={DENSITY_CODES.map((c) => ({ value: c, label: c }))} empty="Not set"
                />
              )}
              <FormField id="dg-drafter" label="Drafter">
                <OutlinedInput id="dg-drafter" value={d.drafter} onChange={(e) => set("drafter", e.target.value)} placeholder="Who drew the package" sx={fieldSx} />
              </FormField>
              <FormField
                id="dg-revision" label="Revision"
                hint={locked ? "Set by starting a new revision on the Drawings step." : "The drawing set's revision letter: A, B, … AA. Leave blank to start at A."}
              >
                <OutlinedInput
                  id="dg-revision" value={d.revision} readOnly={locked} placeholder="e.g. B" sx={fieldSx}
                  inputProps={{ maxLength: 3, "aria-readonly": locked }}
                  onChange={(e) => set("revision", e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3))}
                />
              </FormField>
            </Box>

            {overlays.length > 0 && (
              <Box component="fieldset" sx={{ m: 0, mt: 3, p: 0, border: 0, minWidth: 0 }}>
                <Box component="legend" sx={{ p: 0, mb: 1 }}>
                  <FieldLabel>Overlays and site constraints</FieldLabel>
                </Box>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))", gap: 1.25 }}>
                  {overlays.map(([code, desc]) => {
                    const on = d.overlays.includes(code);
                    return (
                      <Box
                        component="label"
                        key={code}
                        sx={{
                          display: "flex", alignItems: "flex-start", gap: 1, minWidth: 0, p: 1, pr: 1.5, borderRadius: "12px", cursor: "pointer",
                          border: "1px solid", borderColor: on ? "color-mix(in srgb, var(--link) 45%, transparent)" : "var(--border)",
                          bgcolor: on ? "color-mix(in srgb, var(--link) 7%, var(--surface))" : "var(--surface)",
                          transition: "border-color .2s var(--ease), background-color .2s var(--ease)",
                          "&:hover": { borderColor: on ? "var(--link)" : "var(--border-strong)" },
                          "&:focus-within": { boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 25%, transparent)" },
                        }}
                      >
                        <Checkbox
                          size="small"
                          checked={on}
                          onChange={(e) => set("overlays", e.target.checked ? [...d.overlays, code] : d.overlays.filter((o) => o !== code))}
                          sx={{ p: 0.5, color: "var(--border-strong)", "&.Mui-checked": { color: "var(--link)" } }}
                        />
                        <Box sx={{ minWidth: 0, pt: 0.5, lineHeight: 1.35 }}>
                          <Box component="span" sx={{ display: "block", fontSize: 13.5, fontWeight: 700, color: "var(--heading)" }}>{code}</Box>
                          <Box component="span" sx={{ display: "block", fontSize: 12.5, color: "var(--muted)" }}>{desc}</Box>
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              </Box>
            )}

            {error && <Alert severity="error" sx={{ mt: 2.5 }}>{error}</Alert>}

            <Box
              sx={{
                mt: 3, pt: 2.5, borderTop: "1px solid var(--row)", display: "flex", flexWrap: "wrap", alignItems: "center",
                justifyContent: "flex-end", gap: 2,
              }}
            >
              {project?.results && (
                <Box sx={{ mr: "auto", fontSize: 13, color: "var(--muted)" }}>Saving changes clears the current results until the assessment is re-run.</Box>
              )}
              <AppButton
                type="submit" variant="primary" loading={busy} disabled={!!project && !dirty}
                startIcon={<Icon name="check" size={18} strokeWidth={2.2} />}
                sx={{ width: { xs: "100%", sm: "auto" } }}
              >
                Save details
              </AppButton>
            </Box>
          </Box>
        ) : (
          <ReadOnlyDetails d={saved} meta={meta} state={state} />
        )}
      </SectionCard>

      <RulesPreview project={project} rules={rules} rulesError={rulesError} dirty={dirty} />
      {toast}
    </Box>
  );
}
