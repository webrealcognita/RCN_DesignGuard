"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useState } from "react";
import StatusTag from "@/components/designguard/StatusTag";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { cardSx } from "@/components/ui/SectionCard";
import { CHECK_STATUSES, showHandover } from "@/lib/qgAi";
import { ago } from "@/lib/qgFormat";
import { roundReturns } from "@/lib/qgKnowledge";
import type { SignOff } from "@/lib/qgTypes";
import AddToKnowledge from "./AddToKnowledge";
import AiCheckFailed from "./AiCheckFailed";
import AiHandover from "./AiHandover";
import AiOpinion from "./AiOpinion";
import { Field } from "./inputs";
import { has, type PanelProps } from "./types";

const MIN_EVIDENCE = 12;

function Signed({ who, s }: { who: string; s: SignOff }) {
  if (!s) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, p: 1.5, borderRadius: "12px", bgcolor: "var(--pass-bg)", border: "1px solid var(--pass-line)" }}>
      <Box sx={{ color: "var(--pass)", mt: "1px" }}><Icon name="shieldCheck" size={20} /></Box>
      <Box sx={{ minWidth: 0, fontSize: 13.5, lineHeight: 1.5 }}>
        <Box sx={{ fontWeight: 750, color: "var(--heading)" }}>{who} approved · {s.by}</Box>
        <Box sx={{ color: "var(--muted)" }}><span suppressHydrationWarning>{ago(s.at)}</span>{s.note ? ` — ${s.note}` : ""}</Box>
      </Box>
    </Box>
  );
}

function Card({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <Box component="section" aria-label={title} sx={[cardSx, { p: { xs: 2, sm: 2.5 }, display: "grid", gap: 2, alignContent: "start", boxShadow: "none" }]}>
      <Box>
        <Box component="h3" sx={{ m: 0, fontSize: 16, fontWeight: 800, color: "var(--heading)" }}>{title}</Box>
        <Box sx={{ fontSize: 13, color: "var(--muted)", mt: 0.25 }}>{sub}</Box>
      </Box>
      {children}
    </Box>
  );
}

/** Team Leader decision, then independent QA/QC with evidence for every REVIEW check. */
export default function SignoffPanel({ round, perms, userId, userName, act }: PanelProps) {
  const [leadNote, setLeadNote] = useState("");
  const [qaNote, setQaNote] = useState("");
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const fails = round.checks.filter((c) => c.result === "FAIL").length;
  const reviews = round.checks.filter((c) => c.result === "REVIEW");
  const leadTurn = round.status === "READY_FOR_LEAD" && has(perms, "qg.lead");
  const qaTurn = round.status === "READY_FOR_QA" && has(perms, "qg.signoff");
  const sameAsLead = !!round.lead?.by_id && round.lead.by_id === userId;
  const evidenceOk = reviews.every((c) => (evidence[c.id] ?? "").trim().length >= MIN_EVIDENCE);
  const err = (p: string) => (act.error && act.errorPath === p ? <Alert severity="error" role="alert">{act.error}</Alert> : null);
  const returns = has(perms, "qg.kb.edit") ? roundReturns(round.events) : [];

  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      {CHECK_STATUSES.includes(round.status) && <AiCheckFailed round={round} perms={perms} act={act} />}
      {showHandover(round) && <AiHandover round={round} perms={perms} userId={userId} userName={userName} act={act} />}
      <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1fr) minmax(0, 1.4fr)" }, alignItems: "start" }}>
        <Card title="Team Leader" sub="Approves the round for QA/QC, or returns it to drafting.">
          {round.lead ? (
            <Signed who="Team Leader" s={round.lead} />
          ) : leadTurn ? (
            <>
              {fails > 0 && <Alert severity="error">{fails} FAIL check{fails === 1 ? "" : "s"} on record: return the round to drafting.</Alert>}
              <Field id="qg-lead-note" label="Note" value={leadNote} onChange={setLeadNote} multiline minRows={2} maxLength={3000}
                hint="Shown in the round history and the completion report." />
              {err("lead-decision")}
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, justifyContent: "flex-end" }}>
                <AppButton loading={act.busy === "lead-decision"} onClick={() => act.run("lead-decision", { approved: false, note: leadNote.trim() })}>
                  Return to drafting
                </AppButton>
                <AppButton variant="primary" disabled={fails > 0} loading={act.busy === "lead-decision"}
                  onClick={() => act.run("lead-decision", { approved: true, note: leadNote.trim() })} startIcon={<Icon name="shieldCheck" size={16} />}>
                  Approve for QA/QC
                </AppButton>
              </Box>
              <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>Recorded against {userName}.</Box>
            </>
          ) : (
            <Box sx={{ fontSize: 13.5, color: "var(--muted)" }}>
              {round.status === "READY_FOR_LEAD" ? "Waiting on the Team Leader." : "Opens after the quality check."}
            </Box>
          )}
        </Card>

        <Card title="QA/QC" sub="Independent of the Team Leader. Every REVIEW check needs evidence of the person's own check.">
          {round.qa ? (
            <Signed who="QA/QC" s={round.qa} />
          ) : qaTurn ? (
            <>
              {sameAsLead && (
                <Alert severity="warning">You approved this round as Team Leader. QA/QC must be signed off by someone else.</Alert>
              )}
              {reviews.length === 0 ? (
                <Box sx={{ fontSize: 13.5, color: "var(--muted)" }}>No REVIEW checks on this round.</Box>
              ) : (
                <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.75 }}>
                  {reviews.map((c, i) => {
                    const v = evidence[c.id] ?? "";
                    const short = v.trim().length < MIN_EVIDENCE;
                    return (
                      <Box component="li" key={c.id} sx={{ display: "grid", gap: 1, p: 1.5, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
                        <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
                          <StatusTag status="REVIEW" />
                          <Box sx={{ fontSize: 13.5, fontWeight: 700, color: "var(--heading)", overflowWrap: "anywhere" }}>{i + 1}. {c.title}</Box>
                        </Box>
                        <Box sx={{ fontSize: 13, color: "var(--muted)", overflowWrap: "anywhere" }}>{c.explanation}</Box>
                        {c.kind === "redline_verification" && <AiOpinion check={c} checks={round.checks} run={round.ai.runs.check} />}
                        <Field id={`qg-ev-${c.id}`} label="Evidence" value={v} multiline minRows={2} maxLength={2000}
                          onChange={(x) => setEvidence((e) => ({ ...e, [c.id]: x }))}
                          hint={<Box component="span" sx={{ color: short ? "var(--muted)" : "var(--pass)", fontVariantNumeric: "tabular-nums" }}>
                            {short ? `At least ${MIN_EVIDENCE} characters (${v.trim().length}/${MIN_EVIDENCE})` : "Recorded with your sign-off"}
                          </Box>} />
                      </Box>
                    );
                  })}
                </Box>
              )}
              <Field id="qg-qa-note" label="Note" value={qaNote} onChange={setQaNote} multiline minRows={2} maxLength={3000} />
              {err("qa-decision")}
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, justifyContent: "flex-end" }}>
                <AppButton loading={act.busy === "qa-decision"} onClick={() => act.run("qa-decision", { approved: false, note: qaNote.trim(), review_evidence: {} })}>
                  Return to drafting
                </AppButton>
                <AppButton variant="primary" disabled={!evidenceOk || fails > 0 || sameAsLead} loading={act.busy === "qa-decision"}
                  onClick={() => act.run("qa-decision", {
                    approved: true, note: qaNote.trim(),
                    review_evidence: Object.fromEntries(reviews.map((c) => [c.id, (evidence[c.id] ?? "").trim()])),
                  })}
                  startIcon={<Icon name="shieldCheck" size={16} />}>
                  Approve and sign off
                </AppButton>
              </Box>
              <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>Recorded against {userName}.</Box>
            </>
          ) : (
            <Box sx={{ fontSize: 13.5, color: "var(--muted)" }}>
              {round.status === "READY_FOR_QA" ? "Waiting on QA/QC." : "Opens after the Team Leader approves."}
            </Box>
          )}
        </Card>
      </Box>
      {returns.length > 0 && (
        <Card title="Returns" sub="Add a return to the knowledge base so the same error is caught next time.">
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.25 }}>
            {returns.map((r) => (
              <Box component="li" key={r.id} sx={{ display: "grid", gap: 1, p: 1.5, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
                <Box sx={{ fontSize: 13.5, lineHeight: 1.5 }}>
                  <Box sx={{ fontWeight: 700, color: "var(--heading)" }}>{r.by} return · {r.actor}</Box>
                  <Box sx={{ color: "var(--muted)", overflowWrap: "anywhere" }}>
                    <span suppressHydrationWarning>{ago(r.ts)}</span>{r.note ? ` — ${r.note}` : " — no note"}
                  </Box>
                </Box>
                <AddToKnowledge roundId={round.id} source={{ event_id: r.id }} label={`${r.by} return`} />
              </Box>
            ))}
          </Box>
        </Card>
      )}
    </Box>
  );
}
