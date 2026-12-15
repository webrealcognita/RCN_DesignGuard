"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { GuideSelect } from "@/components/designguard/guides/shared";
import { TextInput } from "@/components/designguard/RuleFields";
import PageHeader from "@/components/PageHeader";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { AU_STATES } from "@/lib/newJob";

const grid = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))" } as const;
const EMPTY = { title: "", customer: "", address: "", suburb: "", state: "VIC", postcode: "", lot: "" };

/**
 * Page header with the "New job" button, and the inline form it opens. Shown only to people with jobs.create (the page
 * decides; others get the plain header). Posts to /api/jobs.
 */
export default function NewJobPanel({ title, subtitle }: { title: string; subtitle: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof EMPTY) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(f),
      });
      const body = (await res.json().catch(() => ({}))) as { jobRef?: string; error?: string };
      if (!res.ok || !body.jobRef) {
        setError(body.error ?? "The job could not be created.");
        setBusy(false);
        return;
      }
      router.push(`/jobs/${encodeURIComponent(body.jobRef)}`);
    } catch {
      setError("The job could not be created. Check the connection and try again.");
      setBusy(false);
    }
  };

  const header = (
    <PageHeader
      title={title}
      subtitle={subtitle}
      actions={open ? undefined : (
        <AppButton variant="primary" startIcon={<Icon name="plus" size={17} />} onClick={() => setOpen(true)}>New job</AppButton>
      )}
    />
  );
  if (!open) return header;
  return (
    <>
      {header}
      <Box sx={{ mb: 3 }}>
        <SectionCard id="newjob" title="New job" subtitle="Until jobs come from RDMS. The job number is given automatically when you create the job.">
          <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} sx={{ display: "grid", gap: 2.5 }}>
            <Box sx={grid}>
              <TextInput id="new-job-title" label="Title" value={f.title} disabled={busy} maxLength={120} onChange={set("title")} />
              <TextInput id="new-job-customer" label="Customer name" value={f.customer} disabled={busy} maxLength={120} onChange={set("customer")} />
            </Box>
            <Box sx={grid}>
              <TextInput id="new-job-address" label="Address" value={f.address} disabled={busy} maxLength={120} onChange={set("address")} />
              <TextInput id="new-job-suburb" label="Suburb" value={f.suburb} disabled={busy} maxLength={60} onChange={set("suburb")} />
              <GuideSelect id="new-job-state" label="State" value={f.state} disabled={busy} options={AU_STATES.map((s) => ({ value: s, label: s }))} onChange={set("state")} />
              <TextInput id="new-job-postcode" label="Postcode" value={f.postcode} disabled={busy} maxLength={4} inputMode="decimal" onChange={set("postcode")} />
              <TextInput id="new-job-lot" label="Lot (optional)" value={f.lot} disabled={busy} maxLength={40} onChange={set("lot")} />
            </Box>
            {error && <Alert severity="error" role="alert">{error}</Alert>}
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.25 }}>
              <AppButton type="submit" variant="primary" loading={busy}>Create job</AppButton>
              <AppButton disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Cancel</AppButton>
            </Box>
          </Box>
        </SectionCard>
      </Box>
    </>
  );
}
