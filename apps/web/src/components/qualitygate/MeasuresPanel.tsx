"use client";

import Box from "@mui/material/Box";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { GuideSelect } from "@/components/designguard/guides/shared";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { formatDate } from "@/lib/qgFormat";
import { measuresHref, PERIODS, SOURCE, STATUS, targetError, targetHint, valueText } from "@/lib/qgMeasures";
import type { PilotMeasure, PilotMeasures } from "@/lib/qgTypes";
import ActionDialog from "./ActionDialog";
import Chip from "./Chip";
import { Field } from "./inputs";
import { kbCall } from "./kbCall";

const muted = { fontSize: 12.5, lineHeight: 1.45, color: "var(--muted)", overflowWrap: "anywhere" } as const;
const grid = { display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" } as const;

function Result({ m }: { m: PilotMeasure }) {
  return (
    <Box>
      <Box sx={{ fontWeight: 750, color: m.value == null ? "var(--muted)" : "var(--heading)", whiteSpace: "nowrap" }}>{valueText(m)}</Box>
      {m.detail && <Box sx={muted}>{m.detail}</Box>}
    </Box>
  );
}

function StatusChip({ m }: { m: PilotMeasure }) {
  const st = STATUS[m.status];
  return <Chip color={st.tone === "neutral" ? "var(--muted)" : `var(--${st.tone})`}>{st.label}</Chip>;
}

function Target({ m, onEdit }: { m: PilotMeasure; onEdit?: () => void }) {
  return (
    <Box>
      <Box sx={{ overflowWrap: "anywhere" }}>{m.target}</Box>
      {m.target_set_by && <Box sx={muted}>Set by {m.target_set_by}{m.target_set_on ? `, ${formatDate(m.target_set_on.slice(0, 10))}` : ""}</Box>}
      {onEdit && <AppButton size="small" onClick={onEdit} sx={{ mt: 0.75 }} aria-label={`Edit target: ${m.title}`}>Edit target</AppButton>}
    </Box>
  );
}

function RunNote({ run }: { run: PilotMeasures["accuracy_run"] }) {
  return (
    <Box sx={{ fontSize: 13.5, color: "var(--text)", overflowWrap: "anywhere" }}>
      {run ? (
        <>
          Synthetic test set figures come from the latest finished accuracy run, {formatDate(run.ended_at.slice(0, 10))}
          {run.model ? ` (${run.model})` : ""}: gate {run.gate_met ? "met" : "not met"}. They do not change with the period or client.{" "}
        </>
      ) : (
        <>No accuracy run has finished yet, so the synthetic test set figures have no data. </>
      )}
      <Box component={Link} href="/quality-gate/accuracy" sx={{ color: "var(--link)", fontWeight: 650 }}>Open AI accuracy</Box>
    </Box>
  );
}

/** Pilot success measures: filters, the measures with their targets and status, and target editing (qg.lead). */
export default function MeasuresPanel({ data, canSetTargets }: { data: PilotMeasures; canSetTargets: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<PilotMeasure | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const clients = data.client && !data.clients.includes(data.client) ? [data.client, ...data.clients] : data.clients;

  const open = (m: PilotMeasure) => {
    setEditing(m);
    setText(m.target);
    setError(null);
  };
  const save = async () => {
    if (!editing) return;
    const problem = targetError(editing, text);
    if (problem) return setError(problem);
    setBusy(true);
    const r = await kbCall(`measures/targets/${editing.key}`, "PUT", { target: text.trim() });
    setBusy(false);
    if (r.error) return setError(r.error);
    setEditing(null);
    router.refresh();
  };

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <SectionCard title="Measures" subtitle="Each figure says where it comes from. Pilot rounds are the rounds you can see, in the period and for the client chosen.">
        <Box sx={{ display: "grid", gap: 2.5 }}>
          <Box sx={grid}>
            <GuideSelect id="qg-measures-period" label="Period" value={data.days ? String(data.days) : ""}
              onChange={(v) => router.push(measuresHref(v ? Number(v) : null, data.client))}
              options={PERIODS.map((p) => ({ value: p.value, label: p.label }))} />
            <GuideSelect id="qg-measures-client" label="Client" value={data.client ?? ""}
              onChange={(v) => router.push(measuresHref(data.days, v || null))}
              options={[{ value: "", label: "All clients" }, ...clients.map((c) => ({ value: c, label: c }))]} />
          </Box>
          <RunNote run={data.accuracy_run} />
          <TableScroll minWidth={{ xs: 0, sm: 760 }} label="Pilot measures">
            <Box component="table" sx={tableSx}>
              <Box component="thead" sx={{ display: { xs: "none", sm: "table-header-group" } }}>
                <tr>
                  <th>Measure</th>
                  <th style={{ width: "22%" }}>Result</th>
                  <th style={{ width: "16%" }}>Target</th>
                  <th style={{ width: 1 }}>Status</th>
                  <th style={{ width: 1 }}>Source</th>
                </tr>
              </Box>
              <tbody>
                {data.measures.map((m) => {
                  const target = <Target m={m} onEdit={canSetTargets ? () => open(m) : undefined} />;
                  return (
                    <tr key={m.key}>
                      <td>
                        <Box sx={{ fontWeight: 650, color: "var(--heading)" }}>{m.title}</Box>
                        <Box sx={muted}>{m.how}</Box>
                        <Box sx={{ ...phoneOnly, mt: 1.25 }}>
                          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                            <Result m={m} />
                            <StatusChip m={m} />
                          </Box>
                          <Box sx={{ ...muted, mt: 0.75 }}>Source: {SOURCE[m.source]}</Box>
                          <Box sx={{ display: "flex", gap: 0.75, mt: 0.75 }}>
                            <Box component="span" sx={muted}>Target:</Box>
                            {target}
                          </Box>
                        </Box>
                      </td>
                      <Box component="td" sx={smUpCell}><Result m={m} /></Box>
                      <Box component="td" sx={smUpCell}>{target}</Box>
                      <Box component="td" sx={smUpCell}><StatusChip m={m} /></Box>
                      <Box component="td" sx={[smUpCell, { whiteSpace: "nowrap", fontSize: "13px !important", color: "var(--muted)" }]}>{SOURCE[m.source]}</Box>
                    </tr>
                  );
                })}
              </tbody>
            </Box>
          </TableScroll>
        </Box>
      </SectionCard>

      <SectionCard title="How to read these" subtitle="AI output is advice. These figures measure the AI and the process, never a drawing.">
        <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: 0.75, fontSize: 13.5, lineHeight: 1.55, color: "var(--text)" }}>
          <li><b>Synthetic test set</b>: fictional markups with a known answer key, scored on the AI accuracy page.</li>
          <li><b>Pilot rounds</b>: live markup rounds. Task accuracy counts changes where the drafter rated the AI instruction; rework counts rounds opened as a follow-up of missed changes.</li>
          <li><b>No data yet</b>: nothing to measure so far. It is never shown as 0% or 100%.</li>
          <li><b>Met / Not met</b> only when the target is a number. Until a target is agreed it reads To agree. {canSetTargets ? "You can set targets." : "A Team Leader sets targets."}</li>
        </Box>
      </SectionCard>

      <ActionDialog
        open={!!editing}
        title={editing ? `Target: ${editing.title}` : ""}
        body={editing ? `${editing.how} Source: ${SOURCE[editing.source].toLowerCase()}.` : ""}
        confirmLabel="Save target"
        icon="ruler"
        busy={busy}
        error={error}
        canConfirm={text.trim().length > 0}
        onClose={() => setEditing(null)}
        onConfirm={() => void save()}
      >
        <Field id="qg-measure-target" label="Target" value={text} onChange={setText} maxLength={60} required
          hint={editing ? targetHint(editing) : undefined} />
      </ActionDialog>
    </Box>
  );
}
