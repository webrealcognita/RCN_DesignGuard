"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Muted, Row, TabBar } from "@/components/estimating/shared";
import DesignsTab from "@/components/landtohome/DesignsTab";
import LotTab from "@/components/landtohome/LotTab";
import NextStepsTab, { type JobOption, type NewJob } from "@/components/landtohome/NextStepsTab";
import PlanTab from "@/components/landtohome/PlanTab";
import { grid, useL2hCall } from "@/components/landtohome/shared";
import SiteTab, { type LibraryOption } from "@/components/landtohome/SiteTab";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import type { AssessmentDetail, Consent, L2hAiStatus, L2hDoc, L2hMeta, RangeSummary } from "@/lib/l2hTypes";

type Tab = "lot" | "site" | "designs" | "plan" | "next";
type DgOut = { applied: { label: string; value: number; rule_id: string }[]; unresolved: { measure: string; reason: string }[]; assessment: AssessmentDetail };

export default function AssessmentWorkspace({ initial, meta, ranges, libraries, jobs, ai, can }: {
  initial: AssessmentDetail; meta: L2hMeta; ranges: RangeSummary[]; libraries: LibraryOption[] | null; jobs: JobOption[];
  ai: L2hAiStatus | null; can: { edit: boolean; designguard: boolean; rapid: boolean; createJob: boolean };
}) {
  const router = useRouter();
  const { call, busy, error } = useL2hCall();
  const [a, setA] = useState(initial);
  const [doc, setDoc] = useState<L2hDoc>(initial.doc);
  const [title, setTitle] = useState(initial.title);
  const [client, setClient] = useState(initial.client);
  const [rangeId, setRangeId] = useState(initial.catalogue_id ?? "");
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const [tab, setTab] = useState<Tab>("lot");
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback((x: AssessmentDetail) => {
    setA(x);
    setDoc(x.doc);
    setTitle(x.title);
    setClient(x.client);
    setRangeId(x.catalogue_id ?? "");
    setBad({});
  }, []);
  const edit = (f: (d: L2hDoc) => void) => setDoc((d) => {
    const n = structuredClone(d);
    f(n);
    return n;
  });
  const onBad = useCallback((id: string, b: boolean) => setBad((x) => (!!x[id] === b ? x : { ...x, [id]: b })), []);
  const invalid = Object.values(bad).some(Boolean);
  const dirty = JSON.stringify(doc) !== JSON.stringify(a.doc) || title !== a.title || client !== a.client
    || rangeId !== (a.catalogue_id ?? "");

  // While the AI writes, look again every few seconds.
  const running = a.ai_note?.status === "RUNNING";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const x = await fetch(`/api/land-to-home/assessments/${a.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (x && x.ai_note?.status !== "RUNNING") setA((cur) => ({ ...cur, ai_note: x.ai_note, history: x.history }));
    }, 5000);
    return () => clearInterval(t);
  }, [running, a.id]);

  const act = async (path: string, body: Record<string, unknown> = {}, tag?: string, method = "POST") => {
    setNotice(null);
    const out = await call<AssessmentDetail>(`assessments/${a.id}${path}`, { expected_version: a.version, ...body }, method, tag);
    if (out) load(out);
    return out;
  };

  async function save() {
    setNotice(null);
    const out = await call<AssessmentDetail>(`assessments/${a.id}`, {
      expected_version: a.version, title: title.trim(), client: client.trim(), catalogue_id: rangeId || null, doc,
    }, "PUT", "save");
    if (out) {
      load(out);
      setNotice("Saved.");
    }
  }

  async function fromDesignGuard() {
    setNotice(null);
    const out = await call<DgOut>(`assessments/${a.id}/limits/designguard`, { expected_version: a.version }, "POST", "dg");
    if (!out) return;
    load(out.assessment);
    const un = out.unresolved.length ? ` ${out.unresolved.length} need a person: ${out.unresolved.map((u) => u.reason).join(" ")}` : "";
    setNotice(out.applied.length ? `Took ${out.applied.length} limits from DesignGuard.${un}` : `DesignGuard has no rule that sets these limits for this lot.${un}`);
  }

  async function startRapid() {
    const out = await call<{ rapid_id: string }>(`/api/land-to-home/assessments/${a.id}/rapid`, {}, "POST", "rapid");
    if (out) router.push(`/rapid-estimate/${out.rapid_id}`);
  }

  async function createJob(j: NewJob) {
    const out = await call<AssessmentDetail>(`/api/land-to-home/assessments/${a.id}/job`, { ...j, title: a.title }, "POST", "job");
    if (out) {
      load(out);
      setNotice(`Job ${out.job_ref} created.`);
    }
  }

  async function linkJob(ref: string) {
    const out = await call<AssessmentDetail>(`/api/land-to-home/assessments/${a.id}/job`, { job_ref: ref }, "PUT", "job");
    if (out) load(out);
  }

  async function remove() {
    const out = await call<{ deleted: string }>(`assessments/${a.id}`, undefined, "DELETE", "delete");
    if (out) router.push("/land-to-home");
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "lot", label: "Lot & limits" }, { key: "site", label: "Site & costs" }, { key: "designs", label: "Designs" },
    { key: "plan", label: "Floor plan" }, { key: "next", label: "Report & next steps" },
  ];
  const editTab = tab === "lot" || tab === "site" || tab === "plan";

  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {a.training
        ? <Alert severity="info">Training example: a fictional lot, range and rates. It never feeds a real job or estimate.</Alert>
        : <Alert severity="info">Preliminary feasibility only: not a planning approval, a quote or a contract price.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      <SectionCard title="Assessment">
        <Box sx={grid(260)}>
          <Field id="a-title" label="Title" value={title} onChange={setTitle} maxLength={150} disabled={!can.edit} />
          <Field id="a-client" label="Client" value={client} onChange={setClient} maxLength={150} disabled={!can.edit} />
        </Box>
        <Muted>Version {a.version} · range {a.catalogue?.name ?? "not chosen"}{a.job_ref ? ` · job ${a.job_ref}` : ""}</Muted>
      </SectionCard>

      <Box>
        <TabBar tabs={tabs} value={tab} onChange={setTab} label="Assessment steps" />
        <Box role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "lot" && (
            <LotTab doc={doc} edit={edit} onBad={onBad} meta={meta} ranges={ranges} rangeId={rangeId} setRangeId={setRangeId}
              training={a.training} canEdit={can.edit} onDesignGuard={fromDesignGuard} busy={busy} canDesignGuard={can.designguard && !dirty} />
          )}
          {tab === "site" && (
            <SiteTab doc={doc} edit={edit} onBad={onBad} meta={meta} training={a.training} canEdit={can.edit} libraries={libraries} busy={busy}
              onLibrary={(id) => act("/rates/from-library", { library_id: id }, "lib")} />
          )}
          {tab === "designs" && (
            <DesignsTab a={a} canEdit={can.edit} dirty={dirty} busy={busy} ai={ai}
              onRun={() => act("/run", {}, "run")} onChoose={(name) => act("/choose", { product: name }, "choose")}
              onConsent={(scope: Consent) => act("/consent", { scope }, "consent", "PUT")}
              onExplain={() => act("/ai/explain", {}, "ai")} onStop={() => act("/ai/stop", {}, "ai")} />
          )}
          {tab === "plan" && <PlanTab a={a} doc={doc} edit={edit} onBad={onBad} canEdit={can.edit} dirty={dirty} busy={busy} onCheck={() => act("/plan-review", {}, "plan")} />}
          {tab === "next" && (
            <NextStepsTab a={a} canEdit={can.edit} canRapid={can.rapid} canCreateJob={can.createJob} jobs={jobs} busy={busy}
              onRapid={startRapid} onCreateJob={createJob} onLinkJob={linkJob} />
          )}
        </Box>
      </Box>

      {can.edit && (
        <Row>
          {(editTab || dirty) && (
            <AppButton variant="primary" onClick={save} disabled={!!busy || !dirty || invalid || title.trim().length < 3}>
              {busy === "save" ? "Saving…" : "Save changes"}
            </AppButton>
          )}
          {dirty && <AppButton onClick={() => load(a)} disabled={!!busy}>Undo changes</AppButton>}
          {invalid && <Muted>Fix the boxes marked in red first.</Muted>}
          <Box sx={{ flex: 1 }} />
          {confirmDelete ? (
            <>
              <Muted>Delete this assessment?</Muted>
              <AppButton variant="danger" onClick={remove} disabled={!!busy}>Yes, delete</AppButton>
              <AppButton onClick={() => setConfirmDelete(false)}>Keep it</AppButton>
            </>
          ) : <AppButton variant="dangerSoft" onClick={() => setConfirmDelete(true)}>Delete assessment</AppButton>}
        </Row>
      )}
    </Box>
  );
}
