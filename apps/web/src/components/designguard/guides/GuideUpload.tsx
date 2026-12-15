"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import PageHeader from "@/components/PageHeader";
import AppButton from "@/components/ui/AppButton";
import FileDropZone from "@/components/ui/FileDropZone";
import { fieldSx, FormField } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { AUTHORITIES, isValidSlug, parseLinks } from "@/lib/dgGuides";
import { GuideSelect } from "./shared";

const hintSx = { fontSize: 12.5, color: "var(--muted)" } as const;

/** Upload form: name, authority, short name, state, links and the guide PDF. Opens from the list header button. */
/** Page title with the "Upload guide" button (guide.verify only); the form opens beneath the title. */
export function GuidesHeader({ canUpload, states }: { canUpload: boolean; states: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        eyebrow="WA compliance"
        title="Compliance guides"
        subtitle="Council and estate guides are checked against R-Codes Volume 1 and verified by a named reviewer. Only verified figures are used on drawings."
        actions={
          <>
            <AppButton component={NextLink} href="/designguard/guides/accuracy">Guide accuracy</AppButton>
            {canUpload && !open && (
              <AppButton variant="primary" onClick={() => setOpen(true)} startIcon={<Icon name="upload" size={18} />}>
                Upload guide
              </AppButton>
            )}
          </>
        }
      />
      {open && (
        <Box sx={{ mb: 3 }}>
          <GuideUpload states={states} onClose={() => setOpen(false)} />
        </Box>
      )}
    </>
  );
}

export default function GuideUpload({ states, onClose }: { states: Record<string, string>; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [authority, setAuthority] = useState("council");
  const [slug, setSlug] = useState("");
  const [state, setState] = useState("WA");
  const [links, setLinks] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slugBad = slug !== "" && !isValidSlug(slug);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give the guide a name.");
    if (!slug || slugBad) return setError("Short name: lower-case letters, numbers and hyphens only.");
    if (!file) return setError("Choose the guide PDF.");
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("name", name.trim());
    fd.append("authority", authority);
    fd.append("authority_slug", slug);
    fd.append("state", state);
    fd.append("links", JSON.stringify(parseLinks(links)));
    fd.append("file", file);
    try {
      const res = await fetch("/api/designguard/guides", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof body?.error === "string" ? body.error : `The guide could not be uploaded (${res.status}).`);
        setBusy(false);
        return;
      }
      router.push(`/designguard/guides/${encodeURIComponent(body.id)}?tab=rows`);
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title="Upload a guide"
      subtitle="DesignGuard reads the table rows from the PDF. You check them against the PDF, then compare with the R-Codes."
    >
      <Box component="form" onSubmit={submit} noValidate sx={{ display: "grid", gap: 2.5 }}>
        <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" } }}>
          <FormField id="guide-name" label="Guide name">
            <OutlinedInput
              id="guide-name" value={name} onChange={(e) => setName(e.target.value)} sx={fieldSx}
              inputProps={{ maxLength: 200 }} placeholder="e.g. Sample City Residential Compliance Guide (fictional)"
            />
          </FormField>
          <FormField id="guide-slug" label="Short name" hint={<span style={{ color: slugBad ? "var(--fail)" : undefined }}>Lower-case letters, numbers and hyphens. Rules apply to jobs with this council or estate.</span>}>
            <OutlinedInput
              id="guide-slug" value={slug} onChange={(e) => setSlug(e.target.value)} sx={fieldSx} error={slugBad}
              inputProps={{ maxLength: 80 }} placeholder="e.g. sample-city"
            />
          </FormField>
          <GuideSelect id="guide-authority" label="Authority" value={authority} onChange={setAuthority} options={AUTHORITIES.map((a) => ({ value: a.value, label: a.label }))} />
          <GuideSelect id="guide-state" label="State" value={state} onChange={setState} options={Object.entries(states).map(([value, label]) => ({ value, label: `${value} · ${label}` }))} />
        </Box>
        <FormField id="guide-links" label="Policy links" hint="One per line: label | https://…">
          <OutlinedInput
            id="guide-links" multiline minRows={2} value={links} onChange={(e) => setLinks(e.target.value)}
            sx={{ ...fieldSx, height: "auto", py: 1 }} placeholder="Council policies | https://example.org/policies"
          />
        </FormField>
        <Box>
          <FileDropZone
            accept="application/pdf,.pdf" label="Drop the guide PDF here, or browse" inputLabel="Guide PDF"
            onFiles={(f) => setFile(f[0] ?? null)} disabled={busy}
          />
          {file && (
            <Box sx={{ ...hintSx, mt: 1, display: "flex", alignItems: "center", gap: 0.75, color: "var(--text)" }}>
              <Icon name="file" size={16} /> {file.name}
            </Box>
          )}
        </Box>
        {error && <Alert severity="error">{error}</Alert>}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5 }}>
          <AppButton type="submit" variant="primary" loading={busy} startIcon={<Icon name="upload" size={18} />}>
            Upload and read rows
          </AppButton>
          <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        </Box>
      </Box>
    </SectionCard>
  );
}
