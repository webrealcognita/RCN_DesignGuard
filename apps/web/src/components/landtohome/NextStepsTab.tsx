"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { useState } from "react";
import { EstSelect, Muted, Row } from "@/components/estimating/shared";
import { grid } from "@/components/landtohome/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { money } from "@/lib/estFormat";
import type { AssessmentDetail } from "@/lib/l2hTypes";
import { AU_STATES } from "@/lib/newJob";

export type JobOption = { jobRef: string; title: string };
export type NewJob = { customer: string; address: string; suburb: string; state: string; postcode: string; lot: string };

export default function NextStepsTab({ a, canEdit, canRapid, canCreateJob, jobs, busy, onRapid, onCreateJob, onLinkJob }: {
  a: AssessmentDetail; canEdit: boolean; canRapid: boolean; canCreateJob: boolean; jobs: JobOption[]; busy: string | null;
  onRapid: () => void; onCreateJob: (j: NewJob) => void; onLinkJob: (ref: string) => void;
}) {
  const c = a.chosen;
  const lot = a.doc.lot;
  const [job, setJob] = useState<NewJob>({
    customer: a.client, address: lot.address, suburb: "", state: lot.state, postcode: "", lot: "",
  });
  const [linkRef, setLinkRef] = useState("");
  const set = (k: keyof NewJob) => (v: string) => setJob((j) => ({ ...j, [k]: v }));
  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <SectionCard title="Chosen design" subtitle="A preliminary feasibility result. Not a planning approval, a quote or a contract price.">
        {!c ? <Muted>No design chosen yet: match designs, then choose one.</Muted> : (
          <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "minmax(0, 1fr)" }}>
            {a.chosen_stale && <Alert severity="warning">Chosen from an older match: match again and choose before handing over.</Alert>}
            <Box sx={{ fontWeight: 700, color: "var(--heading)" }}>{c.name}</Box>
            <Muted>
              Indicative build {money(c.best.build)} · house and land {money(c.best.total)}
              {c.best.earthworks ? ` · earthworks ${money(c.best.earthworks.cost)} at formation RL ${c.best.earthworks.rl}` : ""}
              {" "}· chosen by {c.chosen_by}
            </Muted>
          </Box>
        )}
        <Row>
          <AppButton component="a" href={`/api/land-to-home/assessments/${a.id}/report.pdf`} startIcon={<Icon name="download" size={18} />}>
            Feasibility report (PDF)
          </AppButton>
          {a.result && (
            <AppButton component="a" href={`/api/land-to-home/assessments/${a.id}/shortlist.csv`} startIcon={<Icon name="download" size={18} />}>
              Shortlist (CSV)
            </AppButton>
          )}
        </Row>
      </SectionCard>

      <SectionCard title="Concept estimate" subtitle="Hand the chosen design to AI Rapid Estimate: the design's area, the lot's site costs and the budget as the target. The estimator checks and prices it there.">
        {a.rapid && (
          <Alert severity="success">
            Concept estimate started by {a.rapid.by} for {a.rapid.design}: <Link href={`/rapid-estimate/${a.rapid.id}`}>open it</Link>.
          </Alert>
        )}
        {canRapid ? (
          <Row>
            <AppButton variant="primary" onClick={onRapid} disabled={!!busy || !c || a.chosen_stale}>
              {busy === "rapid" ? "Starting…" : a.rapid ? "Start another concept estimate" : "Start a concept estimate"}
            </AppButton>
            {a.training && <Muted>A training lot makes a training concept estimate (fictional).</Muted>}
          </Row>
        ) : <Muted>Starting a concept estimate needs AI Estimating edit access.</Muted>}
      </SectionCard>

      <SectionCard title="Job" subtitle="When the client goes ahead, the lot becomes a job: drawings to DesignGuard, markups to the Quality Gate, estimates to AI Estimating.">
        {a.job_ref ? (
          <Row><Muted>This assessment belongs to job</Muted><Link href={`/jobs/${a.job_ref}`}>{a.job_ref}</Link></Row>
        ) : a.training ? <Muted>Training examples stay off jobs.</Muted> : !canEdit ? <Muted>Not linked to a job.</Muted> : (
          <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
            {canCreateJob && (
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
                <Box sx={{ fontWeight: 700 }}>Create a job from this lot</Box>
                <Box sx={grid()}>
                  <Field id="job-customer" label="Customer name" value={job.customer} onChange={set("customer")} maxLength={120} required />
                  <Field id="job-address" label="Address" value={job.address} onChange={set("address")} maxLength={120} required />
                  <Field id="job-suburb" label="Suburb" value={job.suburb} onChange={set("suburb")} maxLength={60} required />
                  <EstSelect id="job-state" label="State" value={job.state} onChange={set("state")}
                    options={[{ value: "", label: "Choose…" }, ...AU_STATES.map((s) => ({ value: s, label: s }))]} />
                  <Field id="job-postcode" label="Postcode" value={job.postcode} onChange={set("postcode")} maxLength={4} required />
                  <Field id="job-lot" label="Lot" value={job.lot} onChange={set("lot")} maxLength={40} />
                </Box>
                <Row><AppButton variant="primary" onClick={() => onCreateJob(job)} disabled={!!busy}>{busy === "job" ? "Creating…" : "Create job"}</AppButton></Row>
              </Box>
            )}
            {jobs.length > 0 && (
              <Row>
                <Box sx={{ minWidth: 300 }}>
                  <EstSelect id="job-link" label="Or link a job that already exists" value={linkRef} onChange={setLinkRef}
                    options={[{ value: "", label: "Choose…" }, ...jobs.map((j) => ({ value: j.jobRef, label: `${j.jobRef} · ${j.title}` }))]} />
                </Box>
                <AppButton onClick={() => onLinkJob(linkRef)} disabled={!linkRef || !!busy}>Link job</AppButton>
              </Row>
            )}
          </Box>
        )}
      </SectionCard>

      <SectionCard title="History">
        <TableScroll minWidth={560} label="History">
          <Box component="table" sx={tableSx}>
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>
              {a.history.map((h) => (
                <tr key={h.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{new Date(h.at).toLocaleString("en-AU")}</td>
                  <td>{h.actor}</td>
                  <td>{h.action}{h.detail ? `: ${h.detail}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      </SectionCard>
    </Box>
  );
}
