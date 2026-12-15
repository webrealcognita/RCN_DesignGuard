"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EstSelect, Muted, Row, useEstCall } from "@/components/estimating/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import { CONSENT_LABEL } from "@/lib/estFormat";
import type { Consent } from "@/lib/estTypes";

export type JobOption = { jobRef: string; title: string; client: string | null; state: string };

/** New estimate (`kind="estimate"`) or concept estimate (`kind="rapid"`) for a job. */
export default function NewEstimateForm({ jobs, initialJob, kind }: { jobs: JobOption[]; initialJob?: string; kind: "estimate" | "rapid" }) {
  const router = useRouter();
  const { call, busy, error } = useEstCall();
  const first = jobs.find((j) => j.jobRef === initialJob) ?? (kind === "estimate" ? jobs[0] : undefined);
  const [job, setJob] = useState(first?.jobRef ?? "");
  const [title, setTitle] = useState(kind === "estimate" ? "Master estimate" : "Concept options");
  const [client, setClient] = useState(first?.client ?? "");
  const [project, setProject] = useState(first?.title ?? "");
  const [region, setRegion] = useState(first?.state ?? "");
  const [training, setTraining] = useState("no");
  const [consent, setConsent] = useState<Consent>("NONE");

  function pickJob(ref: string) {
    setJob(ref);
    const j = jobs.find((x) => x.jobRef === ref);
    if (j) {
      setClient(j.client ?? "");
      setProject(j.title);
      setRegion(j.state);
    }
  }

  async function create() {
    const body = kind === "estimate"
      ? { job_ref: job, title: title.trim(), client: client.trim(), project: project.trim(), region: region.trim(), training: training === "yes", ai_consent_scope: consent }
      : { job_ref: job || null, title: title.trim(), client: client.trim(), region: region.trim(), training: training === "yes" };
    const out = await call<{ id: string }>(kind === "estimate" ? "estimates" : "rapid", body);
    if (out) router.push(kind === "estimate" ? `/estimating/${out.id}` : `/rapid-estimate/${out.id}`);
  }

  const jobOpts = jobs.map((j) => ({ value: j.jobRef, label: `${j.jobRef} · ${j.title}` }));
  if (kind === "rapid") jobOpts.unshift({ value: "", label: "No job yet (early enquiry)" });

  return (
    <Box sx={{ display: "grid", gap: 2 }}>
      {error && <Alert severity="error">{error}</Alert>}
      {kind === "estimate" && jobs.length === 0 && <Alert severity="info">Create the job first (Jobs → New job), then start its estimate.</Alert>}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))" }}>
        <EstSelect id="new-job" label="Job" value={job} onChange={pickJob} options={jobOpts} />
        <Field id="new-title" label="Title" value={title} onChange={setTitle} maxLength={150} />
        <Field id="new-client" label="Client" value={client} onChange={setClient} maxLength={150} />
        {kind === "estimate" && <Field id="new-project" label="Project" value={project} onChange={setProject} maxLength={200} />}
        <Field id="new-region" label="Region" value={region} onChange={setRegion} maxLength={50} />
        <EstSelect id="new-training" label="Start from" value={training} onChange={setTraining}
          options={[{ value: "no", label: "Blank (real job)" }, { value: "yes", label: "Training example (fictional, never approved)" }]} />
        {kind === "estimate" && (
          <EstSelect id="new-consent" label="AI use agreed with the client" value={consent} onChange={(v) => setConsent(v as Consent)}
            options={(Object.keys(CONSENT_LABEL) as Consent[]).map((k) => ({ value: k, label: CONSENT_LABEL[k] }))} />
        )}
      </Box>
      <Muted>
        {kind === "estimate"
          ? "A blank estimate starts with no figures: measure from the drawings, or take DesignGuard and AI suggestions and check them."
          : "Concept estimates compare up to 12 options from a few headline figures. Not for contract pricing."}
      </Muted>
      <Row>
        <AppButton variant="primary" onClick={create} disabled={!!busy || title.trim().length < 3 || (kind === "estimate" && !job)}>
          {busy ? "Creating…" : kind === "estimate" ? "Start estimate" : "Start concept estimate"}
        </AppButton>
      </Row>
    </Box>
  );
}
