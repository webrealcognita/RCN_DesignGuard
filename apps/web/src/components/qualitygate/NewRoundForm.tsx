"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { GuideSelect } from "@/components/designguard/guides/shared";
import AppButton from "@/components/ui/AppButton";
import FileDropZone from "@/components/ui/FileDropZone";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { AU_STATES } from "@/lib/newJob";
import type { AiStatus } from "@/lib/qgTypes";
import { checkUploads, QG_ACCEPT, QG_LIMITS_TEXT } from "@/lib/qgFiles";
import AiStatusNotice from "./AiStatusNotice";
import { Field, FileList } from "./inputs";

export type JobOption = { jobRef: string; title: string; customer: string; state: string; address: string; suburb: string };

const labelSx = { m: 0, alignItems: "flex-start", "& .MuiCheckbox-root": { mt: -0.75 }, "& .MuiFormControlLabel-label": { fontSize: 14, color: "var(--text)", lineHeight: 1.5 } };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** New markup round: job, client contact, due date and the client's markups. Posts multipart to the intake route. */
export default function NewRoundForm({ jobs, initialJob, aiStatus }: { jobs: JobOption[]; initialJob?: string; aiStatus: AiStatus | null }) {
  const router = useRouter();
  const start = jobs.find((j) => j.jobRef === initialJob);
  const [jobRef, setJobRef] = useState(start?.jobRef ?? "");
  const [region, setRegion] = useState(start?.state ?? "");
  const [email, setEmail] = useState("");
  const [due, setDue] = useState("");
  const [rdmsId, setRdmsId] = useState("");
  const [local, setLocal] = useState(false);
  const [external, setExternal] = useState(false);
  const [followUp, setFollowUp] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const job = jobs.find((j) => j.jobRef === jobRef);

  const pickJob = (ref: string) => {
    setJobRef(ref);
    const j = jobs.find((x) => x.jobRef === ref);
    if (j) setRegion(j.state);
  };

  const addFiles = (more: File[]) => {
    const next = [...files, ...more];
    const problem = checkUploads(next);
    setError(problem);
    if (!problem) setFiles(next);
  };

  const submit = async () => {
    const problem = !job
      ? "Choose the job these markups belong to."
      : !EMAIL_RE.test(email.trim())
        ? "Enter the client's email address."
        : checkUploads(files);
    setError(problem);
    if (problem || !job) return;
    const form = new FormData();
    form.set("job_ref", job.jobRef);
    form.set("client_email", email.trim());
    form.set("region", region || job.state);
    form.set("due_date", due);
    form.set("rdms_job_id", rdmsId.trim());
    form.set("ai_consent_scope", external ? "EXTERNAL" : local ? "LOCAL" : "NONE");
    form.set("follows_missed", followUp ? "true" : "false");
    for (const f of files) form.append("files", f);
    setBusy(true);
    try {
      const res = await fetch("/api/quality-gate/intake", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !body.id) {
        setError(body.error ?? "The round could not be opened.");
        setBusy(false);
        return;
      }
      router.push(`/quality-gate/rounds/${body.id}`);
    } catch {
      setError("The round could not be opened. Check the connection and try again.");
      setBusy(false);
    }
  };

  return (
    <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} sx={{ display: "grid", gap: 3 }}>
      <Box sx={{ display: "grid", gap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1fr) minmax(0, 1fr)" } }}>
        <SectionCard title="Round details" subtitle="The client and job come from the job record; the email gets the approval link.">
          <Box sx={{ display: "grid", gap: 2.25 }}>
            <GuideSelect
              id="qg-job"
              label="Job *"
              value={jobRef}
              disabled={busy}
              onChange={pickJob}
              options={[{ value: "", label: "Choose a job" }, ...jobs.map((j) => ({ value: j.jobRef, label: `${j.jobRef} · ${j.title}` }))]}
            />
            {job && (
              <Box sx={{ display: "grid", gap: 0.5, p: 1.75, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
                <Box sx={{ fontSize: 14, fontWeight: 700, color: "var(--heading)" }}>{job.customer}</Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: 13, color: "var(--muted)", minWidth: 0 }}>
                  <Box sx={{ color: "var(--link)", flex: "none" }}><Icon name="pin" size={15} /></Box>
                  <Box component="span" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>{job.address}, {job.suburb} {job.state}</Box>
                </Box>
              </Box>
            )}
            <Field id="qg-email" label="Client email" type="email" required value={email} onChange={setEmail} disabled={busy} maxLength={150}
              placeholder="name@builder.com.au" hint="The approval link and the completion message are prepared for this address." />
            <Box sx={{ display: "grid", gap: 2.25, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))" }}>
              <GuideSelect id="qg-region" label="Region" value={region} disabled={busy} onChange={setRegion}
                options={[{ value: "", label: "Choose" }, ...AU_STATES.map((s) => ({ value: s, label: s }))]} />
              <Field id="qg-due" label="Due date" type="date" value={due} onChange={setDue} disabled={busy} />
            </Box>
            <Field id="qg-rdms" label="RDMS job id" value={rdmsId} onChange={setRdmsId} disabled={busy} maxLength={60}
              hint="Optional. Drafting time is queued for RDMS against this id." />
            <FormControlLabel
              control={<Checkbox checked={followUp} disabled={busy} onChange={(e) => setFollowUp(e.target.checked)} />}
              label="Follows up changes the client says we missed"
              sx={labelSx}
            />
          </Box>
        </SectionCard>

        <SectionCard title="Client markups" subtitle="The marked-up drawings, schedules or BOQ the client sent.">
          <Box sx={{ display: "grid", gap: 2 }}>
            <FileDropZone accept={QG_ACCEPT} multiple disabled={busy} onFiles={addFiles} label="Drop markups here, or browse"
              inputLabel="Client markup files" hint={QG_LIMITS_TEXT} />
            <FileList files={files} disabled={busy} onRemove={(i) => setFiles(files.filter((_, k) => k !== i))} />
            <Box sx={{ display: "grid", gap: 0.5 }}>
              <FormControlLabel
                control={<Checkbox checked={local} disabled={busy} onChange={(e) => { setLocal(e.target.checked); if (!e.target.checked) setExternal(false); }} />}
                label="The client approved AI on our own machines (files never leave Realcognita)"
                sx={labelSx}
              />
              <FormControlLabel
                control={<Checkbox checked={external} disabled={busy} onChange={(e) => { setExternal(e.target.checked); if (e.target.checked) setLocal(true); }} />}
                label="The client also approved an outside AI provider (Claude); files are sent to the provider for processing"
                sx={labelSx}
              />
            </Box>
            <AiStatusNotice status={aiStatus} />
          </Box>
        </SectionCard>
      </Box>

      {error && <Alert severity="error" role="alert">{error}</Alert>}
      <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: 1.5 }}>
        <Box sx={{ fontSize: 13, color: "var(--muted)", mr: "auto" }}>
          Files are kept on the job record. Nothing is sent to the client until intake requests approval.
        </Box>
        <AppButton variant="secondary" disabled={busy} onClick={() => router.back()}>Cancel</AppButton>
        <AppButton variant="primary" type="submit" loading={busy} endIcon={<Icon name="arrow" size={16} strokeWidth={2.2} />}>
          {busy ? "Uploading and checking files" : "Open markup round"}
        </AppButton>
      </Box>
    </Box>
  );
}
