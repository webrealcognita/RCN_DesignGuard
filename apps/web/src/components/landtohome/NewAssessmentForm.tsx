"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EstSelect, Muted, Row } from "@/components/estimating/shared";
import { grid, useL2hCall } from "@/components/landtohome/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";

export type JobOption = { jobRef: string; title: string; client: string | null };

/** A new lot assessment (blank, or the fictional training lot). */
export default function NewAssessmentForm({ jobs, initialJob }: { jobs: JobOption[]; initialJob?: string }) {
  const router = useRouter();
  const { call, busy, error } = useL2hCall();
  const first = jobs.find((j) => j.jobRef === initialJob);
  const [job, setJob] = useState(first?.jobRef ?? "");
  const [title, setTitle] = useState(first ? `${first.title} lot` : "");
  const [client, setClient] = useState(first?.client ?? "");

  async function create(training: boolean) {
    const body = training ? { title: "Example lot", training: true } : { title: title.trim(), client: client.trim(), job_ref: job || null };
    const out = await call<{ id: string }>("assessments", body, "POST", training ? "training" : "new");
    if (out) router.push(`/land-to-home/${out.id}`);
  }

  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {error && <Alert severity="error">{error}</Alert>}
      <Box sx={grid(240)}>
        <Field id="new-title" label="Lot or enquiry" value={title} onChange={setTitle} maxLength={150} placeholder="Lot 214 Example Estate" />
        <Field id="new-client" label="Client" value={client} onChange={setClient} maxLength={150} />
        <EstSelect id="new-job" label="Job" value={job} onChange={(v) => {
          setJob(v);
          const j = jobs.find((x) => x.jobRef === v);
          if (j) setClient(j.client ?? "");
        }} options={[{ value: "", label: "No job yet (enquiry)" }, ...jobs.map((j) => ({ value: j.jobRef, label: `${j.jobRef} · ${j.title}` }))]} />
      </Box>
      <Muted>Real lots are matched against a product range another person has reviewed. The training example uses a fictional lot, range and rates.</Muted>
      <Row>
        <AppButton variant="primary" onClick={() => create(false)} disabled={!!busy || title.trim().length < 3}>
          {busy === "new" ? "Starting…" : "Start assessment"}
        </AppButton>
        <AppButton onClick={() => create(true)} disabled={!!busy}>{busy === "training" ? "Starting…" : "Try the training example"}</AppButton>
      </Row>
    </Box>
  );
}
