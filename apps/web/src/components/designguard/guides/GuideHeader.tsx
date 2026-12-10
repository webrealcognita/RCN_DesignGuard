"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useRouter } from "next/navigation";
import { useState } from "react";
import PageHeader from "@/components/PageHeader";
import AppButton from "@/components/ui/AppButton";
import { fieldSx, FormField } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { AUTHORITIES, dgCall, DWELLINGS, reportUrl, isValidSlug, linksToText, parseLinks } from "@/lib/dgGuides";
import type { DgGuide } from "@/lib/dgTypes";
import { ConfirmDialog, GuideSelect, useGuideAction } from "./shared";

function EditPanel({ g, states, onClose, onSaved }: { g: DgGuide; states: Record<string, string>; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(g.name);
  const [authority, setAuthority] = useState(g.authority);
  const [slug, setSlug] = useState(g.authority_slug);
  const [state, setState] = useState(g.state);
  const [links, setLinks] = useState(linksToText(g.links));
  const [dwelling, setDwelling] = useState(g.dwelling ?? "");
  const { run, busy, error, setError } = useGuideAction();
  const locked = !!g.published_on;
  const slugBad = !isValidSlug(slug);

  const save = () => {
    if (!name.trim()) return setError("Give the guide a name.");
    if (!locked && slugBad) return setError("Short name: lower-case letters, numbers and hyphens only.");
    const body: Record<string, unknown> = { by: "", name: name.trim(), links: parseLinks(links), dwelling };
    if (!locked) Object.assign(body, { authority, authority_slug: slug, state });
    void run(async () => (await dgCall(`guides/${encodeURIComponent(g.id)}`, "PATCH", body)).error ?? null, onSaved);
  };

  return (
    <SectionCard title="Edit guide details" subtitle={locked ? "Authority, short name and state are locked because this guide's rules are published. To move it, delete the guide and upload it again." : undefined}>
      <Box sx={{ display: "grid", gap: 2.5 }}>
        <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" } }}>
          <FormField id="edit-name" label="Guide name">
            <OutlinedInput id="edit-name" value={name} onChange={(e) => setName(e.target.value)} sx={fieldSx} inputProps={{ maxLength: 200 }} />
          </FormField>
          <FormField id="edit-slug" label="Short name">
            <OutlinedInput id="edit-slug" value={slug} onChange={(e) => setSlug(e.target.value)} sx={fieldSx} disabled={locked} error={!locked && slugBad} inputProps={{ maxLength: 80 }} />
          </FormField>
          <GuideSelect id="edit-authority" label="Authority" value={authority} onChange={setAuthority} disabled={locked} options={AUTHORITIES.map((a) => ({ value: a.value, label: a.label }))} />
          <GuideSelect id="edit-state" label="State" value={state} onChange={setState} disabled={locked} options={Object.entries(states).map(([value, label]) => ({ value, label: `${value} · ${label}` }))} />
          <GuideSelect id="edit-dwelling" label="Dwelling type the guide covers" value={dwelling} onChange={setDwelling} options={DWELLINGS.map((d) => ({ value: d.value, label: d.label }))} />
        </Box>
        {dwelling !== (g.dwelling ?? "") && g.compared_on && (
          <Box sx={{ fontSize: 13.5, color: "var(--muted)" }}>
            Saving re-checks the guide: R30–R40 figures are compared with the R-Codes part for this dwelling type. Decisions on figures whose result changes are cleared.
          </Box>
        )}
        <FormField id="edit-links" label="Policy links" hint="One per line: label | https://…">
          <OutlinedInput id="edit-links" multiline minRows={2} value={links} onChange={(e) => setLinks(e.target.value)} sx={{ ...fieldSx, height: "auto", py: 1 }} />
        </FormField>
        {error && <Alert severity="error">{error}</Alert>}
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
          <AppButton variant="primary" loading={busy} onClick={save}>Save changes</AppButton>
          <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        </Box>
      </Box>
    </SectionCard>
  );
}

/** Title block, "Edit details", "Delete guide" and "Check against R-Codes" (write controls need guide.verify). */
export default function GuideHeader({
  g, states, canVerify, userName, onChecked,
}: {
  g: DgGuide; states: Record<string, string>; canVerify: boolean; userName: string; onChecked: () => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [del, setDel] = useState(false);
  const check = useGuideAction();
  const remove = useGuideAction();

  const authority = AUTHORITIES.find((a) => a.value === g.authority)?.label ?? g.authority;
  const sub = [
    `Uploaded ${g.uploaded_on.slice(0, 10)}`,
    g.rows_confirmed_by ? `rows confirmed ${g.rows_confirmed_on ?? ""}`.trim() : "rows not yet confirmed",
    g.published_on ? `published ${g.published_on}` : null,
    g.dwelling ? `covers ${DWELLINGS.find((d) => d.value === g.dwelling)?.label.toLowerCase() ?? g.dwelling}` : null,
  ].filter(Boolean).join(" · ");

  const doCheck = () => void check.run(async () => (await dgCall(`guides/${encodeURIComponent(g.id)}/compare`, "POST")).error ?? null, onChecked);
  const doDelete = () =>
    void remove.run(
      async () => (await dgCall(`guides/${encodeURIComponent(g.id)}`, "DELETE", { by: "" })).error ?? null,
      () => router.push("/designguard/guides"),
    );

  return (
    <>
      <PageHeader
        eyebrow={`${authority} guide · ${g.state}`}
        title={g.name}
        subtitle={sub}
        actions={
          <>
            <AppButton component="a" href={reportUrl(g.id)} startIcon={<Icon name="report" size={16} />}>
              Download report (PDF)
            </AppButton>
            {canVerify && (
            <>
              {g.rows.length > 0 && (
                <AppButton variant="primary" loading={check.busy} onClick={doCheck} startIcon={<Icon name="play" size={16} />}>
                  Check against R-Codes
                </AppButton>
              )}
              <AppButton onClick={() => setEditing((v) => !v)} aria-expanded={editing}>Edit details</AppButton>
              <AppButton variant="danger" onClick={() => { remove.setError(null); setDel(true); }} startIcon={<Icon name="trash" size={16} />}>
                Delete guide
              </AppButton>
            </>
            )}
          </>
        }
      />
      {check.error && <Alert severity="error" sx={{ mb: 2 }}>{check.error}</Alert>}
      {g.links.length > 0 && (
        <Box sx={{ mb: 2, fontSize: 14, color: "var(--muted)" }}>
          {g.links.map((l, i) => (
            <span key={l.url}>
              {i > 0 && " · "}
              <Box component="a" href={l.url} target="_blank" rel="noopener noreferrer" sx={{ color: "var(--link)" }}>{l.label || l.url}</Box>
            </span>
          ))}
        </Box>
      )}
      {editing && canVerify && (
        <Box sx={{ mb: 3 }}>
          <EditPanel g={g} states={states} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
        </Box>
      )}
      <ConfirmDialog
        open={del}
        danger
        title="Delete this guide?"
        body={
          <>
            <b>{g.name}</b>, its PDF and every decision on it are removed. This can&apos;t be undone.
            {g.published_on ? " Its published rules stop applying to drawings (a backup of the rules file is kept)." : ""}
          </>
        }
        confirmLabel="Delete guide"
        userName={userName}
        busy={remove.busy}
        error={remove.error}
        onClose={() => setDel(false)}
        onConfirm={doDelete}
      />
    </>
  );
}
