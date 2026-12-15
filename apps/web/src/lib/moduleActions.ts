/**
 * Named engine actions for the shared audit (see moduleAudit.ts): which successful engine calls are recorded,
 * under which action key and label, and which also publish a job event for RDMS.
 * Routine edits (task fields, timers) are not listed: the engines keep their own detailed history.
 */
export type ModuleName = "designguard" | "quality_gate" | "estimating" | "intelligence" | "land_to_home";
export type ModuleAction = { action: string; label: string; event: boolean };

type Entry = [method: string, path: string, action: string, label: string, event?: true];

const S = "[^/]+";
const RULE = `rules/${S}/${S}`;
const R = `rounds/${S}`;

/** DesignGuard paths relative to `/api/projects/{pid}/` (job routes). */
const DG_JOB: Entry[] = [
  ["PUT", "measurements", "designguard.measurements", "Entered manual measurements"],
  ["DELETE", `files/${S}`, "designguard.file.delete", "Deleted a drawing"],
  ["POST", "actions", "designguard.action.create", "Raised a corrective action"],
  ["PUT", `actions/${S}`, "designguard.action.update", "Updated a corrective action"],
  ["POST", "revisions", "designguard.revision", "Started a drawing revision", true],
  ["POST", "issue", "designguard.issue", "Signed off the drawings for issue", true],
];

/** DesignGuard paths relative to `/api/`. */
const DG_GLOBAL: Entry[] = [
  ["PUT", `projects/${S}/actions/${S}`, "designguard.action.update", "Updated a corrective action"],
  ["POST", "guides", "designguard.guide.upload", "Uploaded a compliance guide"],
  ["POST", `guides/${S}/edition`, "designguard.guide.edition", "Uploaded a new guide edition"],
  ["DELETE", `guides/${S}`, "designguard.guide.delete", "Deleted a compliance guide"],
  ["PUT", `guides/${S}/review`, "designguard.guide.review", "Reviewed a compliance guide"],
  ["POST", `guides/${S}/publish`, "designguard.guide.publish", "Published a compliance guide"],
  ["POST", `rules/${S}`, "designguard.rule.create", "Created a draft rule"],
  ["POST", `${RULE}/verify`, "designguard.rule.verify", "Re-verified a rule"],
  ["POST", `${RULE}/versions`, "designguard.rule.propose", "Proposed a rule change"],
  ["POST", `${RULE}/versions/${S}/submit`, "designguard.rule.submit", "Submitted a rule change for review"],
  ["POST", `${RULE}/versions/${S}/validate`, "designguard.rule.validate", "Validated a rule change"],
  ["POST", `${RULE}/versions/${S}/reject`, "designguard.rule.reject", "Rejected a rule change"],
  ["POST", "sources", "designguard.source.create", "Added an official source"],
  ["POST", `sources/${S}/supersede`, "designguard.source.supersede", "Recorded a new source edition"],
  ["POST", `sources/${S}/watch/reviewed`, "designguard.source.reviewed", "Reviewed a source update"],
  ["POST", "accuracy/runs", "designguard.accuracy.run", "Started a DesignGuard accuracy run"],
  ["POST", "reference/wa-rcodes/verify", "designguard.reference.verify", "Verified the WA R-Codes reference"],
];

/** Quality Gate paths relative to `/api/`. */
const QG: Entry[] = [
  ["POST", `${R}/scan`, "qg.scan", "Scanned a markup round"],
  ["POST", `${R}/request-approval`, "qg.approval.request", "Sent a round for client approval", true],
  ["POST", `${R}/start`, "qg.drafting.start", "Started drafting", true],
  ["POST", `${R}/verify`, "qg.verify", "Ran the quality check"],
  ["POST", `${R}/lead-decision`, "qg.lead.decision", "Team Leader decision", true],
  ["POST", `${R}/qa-decision`, "qg.qa.decision", "QA/QC decision", true],
  ["POST", `${R}/notify-client`, "qg.notify.prepare", "Prepared the completion message"],
  ["POST", `${R}/notifications/${S}/sent`, "qg.notify.sent", "Recorded the client message as sent", true],
  ["POST", `${R}/ai/(read|check|plan|handover)`, "qg.ai.request", "Asked the AI for a suggestion"],
  ["POST", `${R}/suggestions/${S}/add`, "qg.ai.accept", "Accepted an AI suggestion"],
  ["POST", `${R}/suggestions/${S}/dismiss`, "qg.ai.dismiss", "Dismissed an AI suggestion"],
  ["POST", "rdms/retry", "qg.rdms.retry", "Retried sending times to RDMS"],
  ["POST", "accuracy/runs", "qg.accuracy.run", "Started a Quality Gate AI accuracy run"],
  ["POST", "kb", "qg.kb.create", "Added a knowledge entry"],
  ["PUT", `kb/${S}`, "qg.kb.edit", "Edited a knowledge entry"],
  ["POST", `kb/${S}/review`, "qg.kb.review", "Reviewed a knowledge entry"],
  ["POST", `kb/${S}/retire`, "qg.kb.retire", "Retired a knowledge entry"],
  ["POST", `${R}/kb-from-check`, "qg.kb.create", "Added a knowledge entry"],
  ["PUT", `measures/targets/${S}`, "qg.measures.target", "Set a pilot target"],
];

/** AI Estimating paths relative to `/api/` (the proxy, plus the DesignGuard-figures and AI-read routes). */
const E = `estimates/${S}`;
const P = `rapid/${S}`;
const EST: Entry[] = [
  ["POST", "estimates", "est.create", "Started an estimate", true],
  ["DELETE", E, "est.delete", "Deleted an estimate"],
  ["POST", `${E}/approve`, "est.approve", "Approved an estimate", true],
  ["POST", `${E}/fork`, "est.fork", "Created a sales or production estimate", true],
  ["POST", `${E}/rates/from-library`, "est.rates.library", "Priced an estimate from a rate library"],
  ["GET", `${E}/boq\\.csv`, "est.export", "Exported a BOQ", true],
  ["POST", `${E}/candidates`, "est.designguard", "Took DesignGuard's drawing figures"],
  ["POST", `${E}/ai/read`, "est.ai.request", "Asked the AI to read a sheet"],
  ["POST", `${E}/candidates/${S}/apply`, "est.suggestion.accept", "Used a suggested measurement"],
  ["POST", "rate-libraries", "est.library.create", "Started a rate library"],
  ["POST", `rate-libraries/${S}/review`, "est.library.review", "Reviewed a rate library"],
  ["POST", "rapid", "est.rapid.create", "Started a concept estimate", true],
  ["DELETE", P, "est.rapid.delete", "Deleted a concept estimate"],
  ["GET", `${P}/export\\.csv`, "est.rapid.export", "Exported a concept estimate", true],
  ["POST", `${P}/designguard`, "est.rapid.designguard", "Took DesignGuard's drawing figures into a concept estimate"],
  ["POST", `${P}/handover`, "est.rapid.handover", "Started a measured estimate from a concept option", true],
];

/** AI Intelligence Engine paths relative to `/api/intelligence/`. */
const INTEL: Entry[] = [["POST", "sync", "intel.sync", "Refreshed the AI Intelligence Engine from the modules"]];

/** Land-to-Home paths relative to `/api/land-to-home/` (the proxy, plus the concept-estimate and job routes). */
const A = `assessments/${S}`;
const L2H: Entry[] = [
  ["POST", "assessments", "l2h.create", "Started a lot assessment"],
  ["DELETE", A, "l2h.delete", "Deleted a lot assessment"],
  ["POST", `${A}/run`, "l2h.match", "Matched designs to a lot"],
  ["POST", `${A}/plan-review`, "l2h.plan", "Reviewed a floor plan against a lot"],
  ["POST", `${A}/choose`, "l2h.choose", "Chose a design for a lot", true],
  ["POST", `${A}/limits/designguard`, "l2h.limits", "Took a lot's limits from DesignGuard"],
  ["POST", `${A}/rates/from-library`, "l2h.rates", "Took earthworks rates from an AI Estimating rate library"],
  ["PUT", `${A}/consent`, "l2h.consent", "Set AI consent for a lot assessment"],
  ["POST", `${A}/ai/explain`, "l2h.ai.request", "Asked the AI to explain a design match"],
  ["GET", `${A}/report\\.pdf`, "l2h.report", "Exported a preliminary feasibility report", true],
  ["POST", `${A}/rapid`, "l2h.rapid", "Started a concept estimate from a lot assessment", true],
  ["POST", `${A}/job`, "l2h.job", "Created a job from a lot assessment", true],
  ["PUT", `${A}/job`, "l2h.job.link", "Linked a lot assessment to a job", true],
  ["POST", "catalogues", "l2h.range.create", "Started a product range"],
  ["POST", `catalogues/${S}/review`, "l2h.range.review", "Reviewed a product range"],
  ["DELETE", `catalogues/${S}`, "l2h.range.delete", "Deleted a product range"],
  ["POST", "batch", "l2h.batch", "Ran an estate batch assessment"],
];

const compile = (list: Entry[]) => list.map(([method, path, action, label, event]) => ({
  method, re: new RegExp(`^${path}$`), a: { action, label, event: !!event },
}));
const TABLES = {
  dgJob: compile(DG_JOB), dgGlobal: compile(DG_GLOBAL), qg: compile(QG), est: compile(EST), intel: compile(INTEL),
  l2h: compile(L2H),
};
export type ActionTable = keyof typeof TABLES;

/** Labels for the activity feed, keyed by action. */
export const MODULE_LABELS: Record<string, string> = Object.fromEntries(
  [...DG_JOB, ...DG_GLOBAL, ...QG, ...EST, ...INTEL, ...L2H].map(([, , action, label]) => [action, label]),
);
MODULE_LABELS["designguard.check"] = "Ran a DesignGuard check";

export function namedAction(table: ActionTable, method: string, path: string): ModuleAction | null {
  const m = method.toUpperCase();
  return TABLES[table].find((e) => e.method === m && e.re.test(path))?.a ?? null;
}

const short = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 ? v.slice(0, max) : undefined);

/** The decision in a JSON request body: `approved` (Quality Gate lead and QA/QC) or a `decision` string. */
export function decisionIn(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const b = body as Record<string, unknown>;
  if (typeof b.approved === "boolean") return b.approved ? "approved" : "sent back";
  return short(b.decision, 40);
}

