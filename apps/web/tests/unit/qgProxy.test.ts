import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { matchRule, type ProxyRule } from "@/lib/dgProxy";
import { LONG_MS } from "@/lib/designguard";
import { engineQuery, qgForward, QG_RULES } from "@/lib/qgProxy";

const ID = "0123456789abcdef0123456789abcdef";
const T = "fedcba9876543210fedcba9876543210";

const rows: [string, string, string, ProxyRule["kind"]][] = [
  ["GET", "rounds", "qg.view", "json"],
  ["GET", "metrics", "qg.view", "json"],
  ["GET", `rounds/${ID}`, "qg.view", "json"],
  ["POST", `rounds/${ID}/scan`, "qg.intake", "json"],
  ["POST", `rounds/${ID}/tasks`, "qg.intake", "json"],
  ["PATCH", `rounds/${ID}/tasks/${T}`, "qg.view", "json"],
  ["DELETE", `rounds/${ID}/tasks/${T}`, "qg.intake", "json"],
  ["POST", `rounds/${ID}/tasks/${T}/clock/start`, "qg.draft", "json"],
  ["POST", `rounds/${ID}/tasks/${T}/clock/stop`, "qg.draft", "json"],
  ["POST", `rounds/${ID}/request-approval`, "qg.intake", "json"],
  ["POST", `rounds/${ID}/start`, "qg.draft", "json"],
  ["POST", `rounds/${ID}/verify`, "qg.draft", "json"],
  ["POST", `rounds/${ID}/lead-decision`, "qg.lead", "json"],
  ["POST", `rounds/${ID}/qa-decision`, "qg.signoff", "json"],
  ["POST", `rounds/${ID}/notify-client`, "qg.view", "json"],
  ["POST", `rounds/${ID}/notifications/${T}/sent`, "qg.view", "json"],
  ["GET", `rounds/${ID}/documents/${T}`, "qg.view", "binary"],
  ["GET", `rounds/${ID}/report.pdf`, "qg.view", "binary"],
  ["GET", `rounds/${ID}/report.csv`, "qg.view", "binary"],
  ["GET", "rdms/export.csv", "qg.lead", "binary"],
  ["GET", "ai/status", "qg.view", "json"],
  ["POST", `rounds/${ID}/ai/read`, "qg.intake", "json"],
  ["POST", `rounds/${ID}/ai/check`, "qg.view", "json"],
  ["POST", `rounds/${ID}/ai/stop`, "qg.view", "json"],
  ["POST", `rounds/${ID}/ai/plan`, "qg.view", "json"],
  ["POST", `rounds/${ID}/ai/handover`, "qg.lead", "json"],
  ["GET", "rdms/status", "qg.view", "json"],
  ["POST", "rdms/retry", "qg.lead", "json"],
  ["POST", `rounds/${ID}/suggestions/${T}/add`, "qg.intake", "json"],
  ["POST", `rounds/${ID}/suggestions/${T}/dismiss`, "qg.intake", "json"],
  ["GET", "accuracy/runs", "qg.view", "json"],
  ["POST", "accuracy/runs", "qg.accuracy.run", "json"],
  ["GET", `accuracy/runs/${ID}`, "qg.view", "json"],
  ["POST", `accuracy/runs/${ID}/stop`, "qg.accuracy.run", "json"],
  ["GET", "kb", "qg.view", "json"],
  ["POST", "kb", "qg.kb.edit", "json"],
  ["GET", `kb/${ID}`, "qg.view", "json"],
  ["PUT", `kb/${ID}`, "qg.kb.edit", "json"],
  ["POST", `kb/${ID}/review`, "qg.kb.review", "json"],
  ["POST", `kb/${ID}/retire`, "qg.kb.review", "json"],
  ["GET", `kb/${ID}/history`, "qg.view", "json"],
  ["POST", `rounds/${ID}/kb-from-check`, "qg.kb.edit", "json"],
  ["GET", "rule-packs", "qg.view", "json"],
  ["GET", "measures", "qg.view", "json"],
  ["PUT", "measures/targets/redline_capture", "qg.lead", "json"],
];

test.each(rows)("allow-list row %s %s", (method, p, perm, kind) => {
  const r = matchRule(QG_RULES, method, p.split("/"));
  expect(r).not.toBe("not_found");
  expect(r).not.toBe("method_not_allowed");
  expect((r as ProxyRule).perm).toBe(perm);
  expect((r as ProxyRule).kind).toBe(kind);
});

test("uploads, public client routes and job deletes never go through the proxy", () => {
  expect(matchRule(QG_RULES, "POST", ["rounds"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "POST", ["rounds", ID, "revisions"])).toBe("not_found");
  expect(matchRule(QG_RULES, "GET", ["client", "rounds", "x"])).toBe("not_found");
  expect(matchRule(QG_RULES, "DELETE", ["jobs", "A1-0001-26", "rounds"])).toBe("not_found");
});

test("accuracy runs: only listed methods, only engine-shaped ids", () => {
  expect(matchRule(QG_RULES, "GET", ["accuracy", "runs", ID, "stop"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "DELETE", ["accuracy", "runs", ID])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "GET", ["accuracy", "runs", "..", "rounds"])).toBe("not_found");
  expect(matchRule(QG_RULES, "GET", ["accuracy", "runs", "1"])).toBe("not_found");
});

test("knowledge base: only listed methods, only engine-shaped ids, no deletes", () => {
  expect(matchRule(QG_RULES, "DELETE", ["kb", ID])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "PUT", ["kb"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "GET", ["kb", ID, "review"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "POST", ["kb", ID, "publish"])).toBe("not_found");
  expect(matchRule(QG_RULES, "GET", ["kb", "..", "rounds"])).toBe("not_found");
  expect(matchRule(QG_RULES, "GET", ["rounds", ID, "kb-from-check"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "POST", ["rule-packs"])).toBe("method_not_allowed");
});

test("knowledge filters pass through only when they are known values", () => {
  expect(engineQuery("/api/kb", "http://x/?kind=HISTORICAL_ERROR&status=OVERDUE&client=Demo%20Homes&evil=1"))
    .toBe("?kind=HISTORICAL_ERROR&client=Demo+Homes&status=OVERDUE");
  expect(engineQuery("/api/kb", "http://x/?kind=REGULATION&status=CLOSED")).toBe("");
  expect(engineQuery("/api/kb", `http://x/?client=${"x".repeat(151)}`)).toBe("");
  expect(engineQuery(`/api/kb/${ID}`, "http://x/?kind=HISTORICAL_ERROR")).toBe("");
});

test("pilot measures: read with qg.view, targets set with qg.lead, only key-shaped targets", () => {
  expect(matchRule(QG_RULES, "POST", ["measures"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "GET", ["measures", "targets", "turnaround"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "DELETE", ["measures", "targets", "turnaround"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "PUT", ["measures", "targets", "..", "x"])).toBe("not_found");
  expect(matchRule(QG_RULES, "PUT", ["measures", "targets", "Turnaround"])).toBe("not_found");
  expect(matchRule(QG_RULES, "PUT", ["measures", "targets"])).toBe("not_found");
});

test("measures filters pass through only when they are known values", () => {
  expect(engineQuery("/api/measures", "http://x/?days=30&client=%20Demo%20Homes%20&evil=1")).toBe("?days=30&client=Demo+Homes");
  expect(engineQuery("/api/measures", "http://x/?days=90")).toBe("?days=90");
  expect(engineQuery("/api/measures", `http://x/?days=7&client=${"x".repeat(151)}`)).toBe("");
  expect(engineQuery("/api/measures/targets/turnaround", "http://x/?days=30")).toBe("");
});

test("AI routes need the right method", () => {
  expect(matchRule(QG_RULES, "GET", ["rounds", ID, "ai", "stop"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "GET", ["rounds", ID, "ai", "plan"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "GET", ["rdms", "retry"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "POST", ["rdms", "status"])).toBe("method_not_allowed");
  expect(matchRule(QG_RULES, "POST", ["rounds", ID, "ai", "summary"])).toBe("not_found");
  expect(matchRule(QG_RULES, "POST", ["rounds", ID, "suggestions", T, "keep"])).toBe("not_found");
});

test("bad ids are not_found", () => {
  for (const segs of [
    ["rounds", "..", "x"],
    ["rounds", "../x"],
    ["rounds", ID.toUpperCase()],
    ["rounds", ID.slice(1)],
    ["rounds", ID, "report.exe"],
    ["rounds", ID, "tasks", T, "clock", "pause"],
    [],
  ]) {
    expect(matchRule(QG_RULES, "GET", segs)).toBe("not_found");
  }
  expect(matchRule(QG_RULES, "GET", ["rounds", ID, "scan"])).toBe("method_not_allowed");
});

test("only job_ref and status pass to the rounds list", () => {
  expect(engineQuery("/api/rounds", "http://x/api/quality-gate/rounds?job_ref=A1-0001-26&evil=1")).toBe("?job_ref=A1-0001-26");
  expect(engineQuery("/api/rounds", "http://x/?job_ref=../../x&status=CLOSED")).toBe("?status=CLOSED");
  expect(engineQuery("/api/metrics", "http://x/?job_ref=A1-0001-26")).toBe("");
});

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("QUALITY_GATE_URL", "http://qg.test");
  vi.stubEnv("ENGINE_SERVICE_TOKEN", "t".repeat(40));
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("forward sends the service token and acting user, and maps engine errors to {error}", async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ detail: "Run the intake scan first." }), { status: 409 }));
  const r = matchRule(QG_RULES, "POST", ["rounds", ID, "request-approval"]) as ProxyRule;
  const req = new Request("http://x/api/quality-gate/rounds/" + ID + "/request-approval", { method: "POST", body: '{"reconciled":true}' });
  const res = await qgForward(req, { id: "u", name: "U", permissions: [] }, `/api/rounds/${ID}/request-approval`, r);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: "Run the intake scan first." });
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe(`http://qg.test/api/rounds/${ID}/request-approval`);
  expect(new Headers(init.headers).get("X-Service-Token")).toBe("t".repeat(40));
  expect(new Headers(init.headers).get("X-Acting-User")).toBeTruthy();
  expect(init.body).toBe('{"reconciled":true}');
});

test("stop passes its kind through, and an RDMS retry gets the long timeout", async () => {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ sent: 0, failed: 0 }), { status: 200 }));
  const stop = matchRule(QG_RULES, "POST", ["rounds", ID, "ai", "stop"]) as ProxyRule;
  const req = new Request(`http://x/api/quality-gate/rounds/${ID}/ai/stop`, { method: "POST", body: '{"kind":"plan"}' });
  await qgForward(req, { id: "u", name: "U", permissions: [] }, `/api/rounds/${ID}/ai/stop`, stop);
  expect(fetchMock.mock.calls[0][1].body).toBe('{"kind":"plan"}');
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const retry = matchRule(QG_RULES, "POST", ["rdms", "retry"]) as ProxyRule;
  const res = await qgForward(new Request("http://x/api/quality-gate/rdms/retry", { method: "POST" }), { id: "u", name: "U", permissions: [] }, "/api/rdms/retry", retry);
  expect(await res.json()).toEqual({ sent: 0, failed: 0 });
  expect(timeout).toHaveBeenLastCalledWith(LONG_MS);
  timeout.mockRestore();
});

test("starting an accuracy run gets the long timeout; reading runs does not", async () => {
  fetchMock.mockImplementation(async () => new Response("{}", { status: 200 }));
  const user = { id: "u", name: "U", permissions: [] };
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const start = matchRule(QG_RULES, "POST", ["accuracy", "runs"]) as ProxyRule;
  await qgForward(new Request("http://x/api/quality-gate/accuracy/runs", { method: "POST" }), user, "/api/accuracy/runs", start);
  expect(timeout).toHaveBeenLastCalledWith(LONG_MS);
  const list = matchRule(QG_RULES, "GET", ["accuracy", "runs"]) as ProxyRule;
  await qgForward(new Request("http://x/api/quality-gate/accuracy/runs"), user, "/api/accuracy/runs", list);
  expect(timeout).toHaveBeenLastCalledWith(10_000);
  timeout.mockRestore();
});
