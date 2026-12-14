import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forward, GLOBAL_RULES, JOB_RULES, matchRule, type ProxyRule } from "@/lib/dgProxy";

const user = { id: "u-1", name: "U", permissions: [] };
const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("DESIGNGUARD_URL", "http://engine.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const FID = "0a1b2c3d";
const UUID = "123e4567-e89b-42d3-a456-426614174000";
const AID = "deadbeef";
const PID = "20261204093000-a1b2c3";
const GID = "city-of-x-20261204093000123456";

type Row = ["job" | "global", string, string, string, ProxyRule["kind"]];
const rows: Row[] = [
  ["job", "GET", "rules", "designguard.view", "json"],
  ["job", "GET", "measurements", "designguard.view", "json"],
  ["job", "PUT", "measurements", "designguard.assess", "json"],
  ["job", "GET", `files/${FID}`, "designguard.view", "binary"],
  ["job", "GET", `files/${UUID}`, "designguard.view", "binary"],
  ["job", "DELETE", `files/${UUID}`, "designguard.assess", "json"],
  ["job", "GET", "report.pdf", "designguard.view", "binary"],
  ["job", "GET", "report.csv", "designguard.view", "binary"],
  ["job", "GET", `annotated/${FID}.pdf`, "designguard.view", "binary"],
  ["job", "POST", "actions", "designguard.assess", "json"],
  ["job", "PUT", `actions/${AID}`, "designguard.assess", "json"],
  ...["meta", "actions", "activity", "projects"].map(
    (p): Row => ["global", "GET", p, "designguard.view", "json"],
  ),
  ["global", "PUT", `projects/${PID}/actions/${AID}`, "designguard.assess", "json"],
  ["global", "GET", "guides", "designguard.view", "json"],
  ["global", "GET", `guides/${GID}`, "designguard.view", "json"],
  ["global", "GET", `guides/${GID}/file`, "designguard.view", "binary"],
  ["global", "GET", `guides/${GID}/report.pdf`, "designguard.view", "binary"],
  ["global", "POST", "guides", "designguard.guide.verify", "multipart"],
  ["global", "PATCH", `guides/${GID}`, "designguard.guide.verify", "json"],
  ["global", "DELETE", `guides/${GID}`, "designguard.guide.verify", "json"],
  ["global", "PUT", `guides/${GID}/rows`, "designguard.guide.verify", "json"],
  ["global", "PUT", `guides/${GID}/review`, "designguard.guide.verify", "json"],
  ["global", "POST", `guides/${GID}/compare`, "designguard.guide.verify", "json"],
  ["global", "POST", `guides/${GID}/publish`, "designguard.guide.publish", "json"],
  ["global", "GET", "reference/wa-rcodes", "designguard.view", "json"],
  ["global", "POST", "reference/wa-rcodes/verify", "designguard.guide.verify", "json"],
  ["global", "GET", "rules", "designguard.library.view", "json"],
  ["global", "GET", "rules/sample-city-council/SCC-H-01", "designguard.library.view", "json"],
  ["global", "POST", "rules/sample-city-council/SCC-H-01/versions", "designguard.rules.edit", "json"],
  ["global", "POST", "rules/sample-city-council/SCC-H-01/versions/2/submit", "designguard.rules.edit", "json"],
  ["global", "POST", "rules/sample-city-council/SCC-H-01/versions/2/validate", "designguard.rules.validate", "json"],
  ["global", "POST", "rules/sample-city-council/SCC-H-01/versions/2/reject", "designguard.rules.validate", "json"],
  ["global", "POST", "rules/VIC", "designguard.rules.edit", "json"],
  ["global", "POST", "rules/VIC/VIC-A5/verify", "designguard.rules.validate", "json"],
  ["global", "GET", "state-guides/WA/guide.pdf", "designguard.view", "binary"],
  ["global", "GET", "state-guides/ACT/guide.pdf", "designguard.view", "binary"],
  ["global", "GET", "sources", "designguard.library.view", "json"],
  ["global", "GET", "sources/wa-rcodes-vol1-v3-2026-04-10", "designguard.library.view", "json"],
  ["global", "POST", "sources", "designguard.rules.edit", "json"],
  ["global", "PATCH", "sources/vic-vpp-54-03-vc282", "designguard.rules.edit", "json"],
  ["global", "POST", "sources/vic-vpp-54-03-vc282/checked", "designguard.rules.edit", "json"],
  ["global", "POST", "sources/vic-vpp-54-03-vc282/supersede", "designguard.rules.validate", "json"],
  ["global", "GET", "source-watch", "designguard.library.view", "json"],
  ["global", "POST", "source-watch", "designguard.rules.edit", "json"],
  ["global", "POST", "sources/vic-vpp-54-03-vc282/watch/reviewed", "designguard.rules.edit", "json"],
  ["global", "GET", "accuracy/runs", "designguard.library.view", "json"],
  ["global", "POST", "accuracy/runs", "designguard.accuracy.run", "json"],
  ["global", "GET", "accuracy/runs/12", "designguard.library.view", "json"],
  ["job", "POST", "revisions", "designguard.assess", "json"],
  ["job", "GET", "compare/A/B", "designguard.view", "json"],
  ["job", "GET", "compare/AB/current", "designguard.view", "json"],
  ["job", "GET", "issue", "designguard.view", "json"],
  ["job", "POST", "issue", "designguard.action.signoff", "json"],
  ["job", "GET", "issue-pack.pdf", "designguard.view", "binary"],
  ["global", "POST", `guides/${GID}/edition`, "designguard.guide.verify", "multipart"],
];

test.each(rows)("every allow-list row matches its own path and method: %s %s %s", (scope, method, p, perm, kind) => {
  const rule = matchRule(scope === "job" ? JOB_RULES : GLOBAL_RULES, method, p.split("/"));
  expect(rule).not.toBe("not_found");
  expect(rule).not.toBe("method_not_allowed");
  expect((rule as ProxyRule).perm).toBe(perm);
  expect((rule as ProxyRule).kind).toBe(kind);
});

test("unknown paths are not_found", () => {
  for (const [rules, method, segs] of [
    [GLOBAL_RULES, "GET", ["demo"]],
    [GLOBAL_RULES, "POST", ["demo"]],
    [GLOBAL_RULES, "GET", ["..", "meta"]],
    [JOB_RULES, "GET", ["files", "..%2Fx"]],
    [JOB_RULES, "GET", ["files", "not-a-uuid"]],
    [GLOBAL_RULES, "GET", ["guides", "Bad_ID"]],
    [GLOBAL_RULES, "GET", []],
  ] as const) {
    expect(matchRule(rules, method, [...segs])).toBe("not_found");
  }
});

test("rule review paths reject bad ids and wrong methods", () => {
  for (const segs of [
    ["rules", "a b", "SCC-H-01"],
    ["rules", "lib", "..%2Fx"],
    ["rules", "lib", "x".repeat(81)],
    ["rules", "lib", "r1", "versions", "abc", "validate"],
    ["rules", "lib", "r1", "versions", "12345", "validate"],
    ["rules", "lib", "r1", "versions", "1", "approve"],
  ]) {
    expect(matchRule(GLOBAL_RULES, "POST", segs)).toBe("not_found");
  }
  expect(matchRule(GLOBAL_RULES, "GET", ["rules", "lib", "r1", "versions"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "PUT", ["rules", "lib", "r1"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "GET", ["rules", "lib", "r1", "versions", "1", "validate"])).toBe("method_not_allowed");
});

test("state guide PDFs: the eight states only", () => {
  expect(matchRule(GLOBAL_RULES, "GET", ["state-guides", "XX", "guide.pdf"])).toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "GET", ["state-guides", "wa", "guide.pdf"])).toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "GET", ["state-guides", "WA"])).toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "POST", ["state-guides", "WA", "guide.pdf"])).toBe("method_not_allowed");
});

test("source paths reject bad ids and wrong methods", () => {
  expect(matchRule(GLOBAL_RULES, "GET", ["sources", "Bad_ID"])).toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "POST", ["sources", "a-b", "delete"])).toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "DELETE", ["sources", "a-b"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "PUT", ["sources"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "GET", ["sources", "a-b", "checked"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "GET", ["rules", "VIC", "VIC-A5", "verify"])).toBe("method_not_allowed");
});

test("rule ids need an alphanumeric character: no all-dots or all-punctuation segments", () => {
  for (const bad of ["..", ".", "...", "-", "._-"]) {
    expect(matchRule(GLOBAL_RULES, "GET", ["rules", bad, "r1"])).toBe("not_found");
    expect(matchRule(GLOBAL_RULES, "GET", ["rules", "lib", bad])).toBe("not_found");
  }
  expect(matchRule(GLOBAL_RULES, "GET", ["rules", "a.b", "VIC-A5"])).not.toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "GET", ["rules", "lib", "r1.2_x"])).not.toBe("not_found");
});

test("wrong method is method_not_allowed", () => {
  expect(matchRule(JOB_RULES, "DELETE", ["measurements"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "POST", ["rules"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "POST", ["projects"])).toBe("method_not_allowed"); // engine create is not exposed
});

const rule = (kind: ProxyRule["kind"], method = "GET"): ProxyRule => ({
  method, pattern: /^x$/, perm: "designguard.view", kind,
});
const get = (url = "http://web.test/x") => new Request(url);

test("forward streams binary with engine content-type and disposition", async () => {
  fetchMock.mockResolvedValueOnce(
    new Response("%PDF", {
      status: 200,
      headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="x.pdf"' },
    }),
  );
  const res = await forward(get(), user, "/api/projects/p/report.pdf", rule("binary"));
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/pdf");
  expect(res.headers.get("content-disposition")).toBe('inline; filename="x.pdf"');
  expect(await res.text()).toBe("%PDF");
  expect(fetchMock.mock.calls[0][0]).toBe("http://engine.test/api/projects/p/report.pdf");
});

test("forward maps engine detail to error with same status", async () => {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "Run the assessment first." }), { status: 409 }));
  const a = await forward(get(), user, "/api/projects/p/report.pdf", rule("binary"));
  expect(a.status).toBe(409);
  expect(await a.json()).toEqual({ error: "Run the assessment first." });
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ detail: [{ msg: "field required" }, { msg: "other" }] }), { status: 422 }),
  );
  const b = await forward(get(), user, "/api/x", rule("json"));
  expect(b.status).toBe(422);
  expect(await b.json()).toEqual({ error: "field required" });
});

test("forward passes the JSON body for DELETE and none for GET", async () => {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
  const del = new Request("http://web.test/x", { method: "DELETE", body: JSON.stringify({ by: "" }) });
  await forward(del, user, "/api/guides/g", rule("json", "DELETE"));
  expect(fetchMock.mock.calls[0][1].method).toBe("DELETE");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ by: "" });
  await forward(get(), user, "/api/meta", rule("json"));
  expect(fetchMock.mock.calls[1][1].body).toBeUndefined();
});

test("forward passes the activity limit only", async () => {
  fetchMock.mockImplementation(async () => new Response("[]", { status: 200 }));
  await forward(get("http://web.test/x?limit=5&evil=1"), user, "/api/activity", rule("json"));
  expect(fetchMock.mock.calls[0][0]).toBe("http://engine.test/api/activity?limit=5");
});

test("forward passes a valid density code to the guide report only", async () => {
  fetchMock.mockImplementation(async () => new Response("%PDF", { status: 200 }));
  await forward(get("http://web.test/x?code=R40&evil=1"), user, "/api/guides/g1/report.pdf", rule("binary"));
  await forward(get("http://web.test/x?code=R40;drop"), user, "/api/guides/g1/report.pdf", rule("binary"));
  await forward(get("http://web.test/x?code=R40"), user, "/api/projects/p/report.pdf", rule("binary"));
  await forward(get("http://web.test/x?code=R40-R60&format=detailed"), user, "/api/guides/g1/report.pdf", rule("binary"));
  await forward(get("http://web.test/x?format=word"), user, "/api/guides/g1/report.pdf", rule("binary"));
  expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
    "http://engine.test/api/guides/g1/report.pdf?code=R40",
    "http://engine.test/api/guides/g1/report.pdf",
    "http://engine.test/api/projects/p/report.pdf",
    "http://engine.test/api/guides/g1/report.pdf?code=R40-R60&format=detailed",
    "http://engine.test/api/guides/g1/report.pdf",
  ]);
});

test("forward passes multipart FormData unchanged", async () => {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ id: "g" }), { status: 200 }));
  const form = new FormData();
  form.set("file", new File(["%PDF"], "g.pdf", { type: "application/pdf" }));
  form.set("name", "Guide");
  const req = new Request("http://web.test/x", { method: "POST", body: form });
  const res = await forward(req, user, "/api/guides", rule("multipart", "POST"));
  expect(res.status).toBe(200);
  const sent = fetchMock.mock.calls[0][1].body as FormData;
  expect(sent).toBeInstanceOf(FormData);
  expect(sent.get("name")).toBe("Guide");
  expect((sent.get("file") as File).name).toBe("g.pdf");
});

test("forward throws EngineError 503 when the engine is unreachable", async () => {
  fetchMock.mockRejectedValueOnce(new Error("down"));
  await expect(forward(get(), user, "/api/meta", rule("json"))).rejects.toMatchObject({ status: 503 });
});

test("accuracy and revision paths reject bad ids and wrong methods", () => {
  expect(matchRule(GLOBAL_RULES, "GET", ["accuracy", "runs", "abc"])).toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "GET", ["accuracy", "runs", "12345"])).toBe("not_found");
  expect(matchRule(GLOBAL_RULES, "DELETE", ["accuracy", "runs"])).toBe("method_not_allowed");
  expect(matchRule(GLOBAL_RULES, "POST", ["accuracy", "runs", "1"])).toBe("method_not_allowed");
  for (const segs of [["compare", "a", "B"], ["compare", "ABCD", "B"], ["compare", "A"], ["compare", "A", "B", "C"], ["compare", "..", "B"]]) {
    expect(matchRule(JOB_RULES, "GET", segs)).toBe("not_found");
  }
  expect(matchRule(JOB_RULES, "GET", ["revisions"])).toBe("method_not_allowed");
  expect(matchRule(JOB_RULES, "POST", ["compare", "A", "B"])).toBe("method_not_allowed");
});

test("forward uses the long timeout for an accuracy run but not for the history list", async () => {
  const spy = vi.spyOn(AbortSignal, "timeout");
  fetchMock.mockImplementation(async () => new Response("{}", { status: 200 }));
  await forward(new Request("http://web.test/x", { method: "POST" }), user, "/api/accuracy/runs", rule("json", "POST"));
  await forward(get(), user, "/api/accuracy/runs", rule("json"));
  const ms = spy.mock.calls.map((c) => c[0]);
  expect(ms[0]).toBe(120_000);
  expect(ms[1]).toBeLessThan(120_000);
  spy.mockRestore();
});
