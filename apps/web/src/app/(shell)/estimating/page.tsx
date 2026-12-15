import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import { EstimateTable } from "@/components/estimating/EstimateRows";
import NewEstimateForm from "@/components/estimating/NewEstimateForm";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import KpiTile from "@/components/ui/KpiTile";
import SectionCard from "@/components/ui/SectionCard";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { getEstAiStatus, listEstimates, listLibraries } from "@/lib/est";
import type { EstAiStatus, EstimateSummary, RateLibrary } from "@/lib/estTypes";
import { listJobs } from "@/lib/jobs";
import { can } from "@/lib/permissions";

export const metadata = { title: "AI Estimating · RDMS Modules" };
export const dynamic = "force-dynamic";

const STEPS = [
  "Open the job and upload its drawings (DesignGuard).",
  "Start an estimate here, or from the job page.",
  "Measure: type quantities, or apply DesignGuard and AI suggestions and check each one.",
  "Fill rates from the client's reviewed rate library.",
  "Resolve every open item and tick the QA checks.",
  "Another estimator approves. Export the BOQ; approval goes to RDMS.",
  "New drawing revision or markup round? Make a sales or production copy and record the changes.",
];

export default async function EstimatingPage({ searchParams }: { searchParams: { job?: string } }) {
  const s = await requireSession("/estimating");
  if (!can(s, "est.view")) return <NoAccess permission="est.view" />;
  const user = actingUser(s);
  const canEdit = can(s, "est.edit");

  const header = (
    <PageHeader
      eyebrow="AI Estimating"
      title="Estimates"
      subtitle="Measured estimates from the drawings: quantities with sources, client rates, an independent approval."
      actions={
        <>
          <AppButton component={Link} href="/estimating/rates" startIcon={<Icon name="rules" size={18} />}>Rate libraries</AppButton>
          <AppButton component={Link} href="/rapid-estimate" startIcon={<Icon name="ruler" size={18} />}>Concept estimates</AppButton>
        </>
      }
    />
  );

  let items: EstimateSummary[] | null = null;
  let libraries: RateLibrary[] = [];
  let ai: EstAiStatus | null = null;
  try {
    [items, libraries, ai] = await Promise.all([listEstimates(user), listLibraries(user), getEstAiStatus(user)]);
  } catch (e) {
    console.error("AI Estimating home load failed", e);
  }
  if (!items) {
    return (
      <Box>
        {header}
        <Alert severity="warning">AI Estimating engine not reachable. Try again in a minute, or ask an administrator to check the engine.</Alert>
      </Box>
    );
  }
  const jobs = canEdit ? (await listJobs(undefined, 500)).map((j) => ({ jobRef: j.jobRef, title: j.title, client: j.client, state: j.state })) : [];
  const real = items.filter((e) => !e.training);
  const waiting = real.filter((e) => e.status !== "APPROVED" && e.blocking === 0).length;

  return (
    <Box>
      {header}
      <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
        <Box component="section" aria-label="Totals" sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))" }}>
          <KpiTile label="In progress" value={real.filter((e) => e.status !== "APPROVED").length} hint={`${waiting} ready to approve`} />
          <KpiTile label="Approved" value={real.filter((e) => e.status === "APPROVED").length} tone="PASS" />
          <KpiTile label="Rate libraries" value={libraries.filter((l) => l.status === "REVIEWED").length} hint={`${libraries.filter((l) => l.status === "DRAFT").length} waiting for review`} />
          <KpiTile label="AI reading" value={ai?.ready ? "Available" : "Off"} hint={ai?.ready ? `${ai.provider ?? ""}${ai.location ? ` · ${ai.location}` : ""}` : (ai?.reason ?? "Not connected")} tone={ai?.ready ? "neutral" : "VERIFY"} />
        </Box>

        {canEdit && (
          <SectionCard title="Start an estimate" subtitle="One master estimate per job; sales and production copies are made from it.">
            <NewEstimateForm jobs={jobs} initialJob={searchParams.job} kind="estimate" />
          </SectionCard>
        )}

        <SectionCard title="All estimates">
          {items.length === 0 ? (
            <EmptyState icon="report" title="No estimates yet" body="Start one above, or from a job's page." />
          ) : (
            <EstimateTable items={items} />
          )}
        </SectionCard>

        <SectionCard title="How an estimate is made" subtitle="Every figure has a source; AI only suggests; approval is by someone else.">
          <Box component="ol" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.75, fontSize: 14 }}>
            {STEPS.map((t) => <li key={t}>{t}</li>)}
          </Box>
        </SectionCard>
      </Box>
    </Box>
  );
}
