import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/lib/db";
import { seed } from "../../prisma/seed";

const mockSession = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => mockSession.current }));

import { GET as jobGet, PUT as jobPut, DELETE as jobDelete } from "@/app/api/jobs/[ref]/designguard/[...rest]/route";
import { GET as globalGet, POST as globalPost } from "@/app/api/designguard/[...path]/route";
import { POST as upload } from "@/app/api/jobs/[ref]/designguard/files/route";
import { PUT as putDetails } from "@/app/api/jobs/[ref]/designguard/route";

const REF = "A1-0002-26"; // VIC job
const PID = "20261204093000-a1b2c3";
const UUID = "123e4567-e89b-42d3-a456-426614174000";
const fetchMock = vi.fn();
let tmp: string;

async function sessionFor(email: string) {
  const u = await db.user.findUniqueOrThrow({ where: { email }, include: { role: { include: { permissions: true } } } });
  mockSession.current = {
    userId: u.id, name: u.name, email: u.email, roleName: u.role.name,
    permissions: u.role.permissions.map((p) => p.permissionKey),
  };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const project = { id: PID, job_ref: REF, files: [], results: null };
const jobCtx = (rest: string[]) => ({ params: { ref: REF, rest } });
const req = (method = "GET", body?: unknown) =>
  new Request("http://web.test/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });

beforeAll(async () => { await seed(db, "test-password-123"); });
afterAll(async () => { await db.$disconnect(); });
beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "dgp-"));
  vi.stubEnv("FILE_STORE_DIR", tmp);
  vi.stubEnv("DESIGNGUARD_URL", "http://engine.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  await sessionFor("drafter@rcn.test");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(tmp, { recursive: true, force: true });
});

test("job proxy resolves project id server-side", async () => {
  fetchMock
    .mockResolvedValueOnce(json(project))
    .mockResolvedValueOnce(json({ weight: { value: 1 } }));
  const res = await jobGet(req(), jobCtx(["measurements"]));
  expect(res.status).toBe(200);
  expect(fetchMock.mock.calls[0][0]).toBe(`http://engine.test/api/jobs/${REF}/project`);
  expect(fetchMock.mock.calls[1][0]).toBe(`http://engine.test/api/projects/${PID}/measurements`);
});

test("job proxy 404 when the job has no project", async () => {
  fetchMock.mockResolvedValueOnce(json({ detail: "none" }, 404));
  const res = await jobGet(req(), jobCtx(["measurements"]));
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "No DesignGuard project for this job yet." });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/measurements"))).toBe(false);
});

test("job proxy rejects unknown paths and wrong methods before any engine call", async () => {
  expect((await jobGet(req(), jobCtx(["..", "x"]))).status).toBe(404);
  expect((await jobGet(req(), jobCtx(["demo"]))).status).toBe(404);
  expect((await jobDelete(req("DELETE"), jobCtx(["measurements"]))).status).toBe(405);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("a user without DesignGuard gets 403 before any engine call", async () => {
  await sessionFor("intake@rcn.test");
  expect((await jobGet(req(), jobCtx(["measurements"]))).status).toBe(403);
  expect((await globalGet(req(), { params: { path: ["meta"] } })).status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("signed-out requests get 401 and no engine call", async () => {
  mockSession.current = null;
  expect((await globalGet(req(), { params: { path: ["meta"] } })).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("drafter cannot publish a guide", async () => {
  const res = await globalPost(req("POST", { by: "" }), { params: { path: ["guides", "x-1", "publish"] } });
  expect(res.status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("reviewer can publish a guide through the global proxy", async () => {
  await sessionFor("reviewer@rcn.test");
  fetchMock.mockResolvedValueOnce(json({ id: "x-1", published_rules: 2 }));
  const res = await globalPost(req("POST", { by: "" }), { params: { path: ["guides", "x-1", "publish"] } });
  expect(res.status).toBe(200);
  expect(fetchMock.mock.calls[0][0]).toBe("http://engine.test/api/guides/x-1/publish");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ by: "" });
});

test("PUT details sends job fields from RDMS, not the body", async () => {
  fetchMock
    .mockResolvedValueOnce(json(project))
    .mockResolvedValueOnce(json({ ...project, state: "VIC" }));
  const res = await putDetails(
    req("PUT", { state: "NSW", name: "Hijack", council: "x", overlays: ["BAL"], drafter: "D", building_class: "1a", building_type: "single-dwelling" }),
    { params: { ref: REF } },
  );
  expect(res.status).toBe(200);
  const [url, init] = fetchMock.mock.calls[1];
  expect(url).toBe(`http://engine.test/api/projects/${PID}`);
  expect(init.method).toBe("PUT");
  const sent = JSON.parse(init.body);
  const job = await db.job.findUniqueOrThrow({ where: { jobRef: REF } });
  expect(sent.state).toBe("VIC");
  expect(sent.state).toBe(job.state);
  expect(sent.name).toBe(job.title);
  expect(sent).toMatchObject({ council: "x", overlays: ["BAL"], drafter: "D", building_class: "1a", building_type: "single-dwelling" });
});

test("PUT details needs designguard.assess", async () => {
  await sessionFor("intake@rcn.test");
  expect((await putDetails(req("PUT", {}), { params: { ref: REF } })).status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("GET files/{uuid} reaches the catch-all; POST files still uploads", async () => {
  fetchMock
    .mockResolvedValueOnce(json(project))
    .mockResolvedValueOnce(new Response("%PDF", { headers: { "content-type": "application/pdf" } }));
  const res = await jobGet(req(), jobCtx(["files", UUID]));
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/pdf");
  expect(fetchMock.mock.calls[1][0]).toBe(`http://engine.test/api/projects/${PID}/files/${UUID}`);

  fetchMock.mockReset();
  fetchMock
    .mockResolvedValueOnce(json(project))
    .mockResolvedValueOnce(json({ id: "f1", name: "plan.pdf", type: "pdf", pages: 1, warnings: [] }));
  const form = new FormData();
  form.set("file", new File(["%PDF-1.4 x"], "plan.pdf", { type: "application/pdf" }));
  const up = await upload(new Request("http://web.test/x", { method: "POST", body: form }), { params: { ref: REF } });
  expect(up.status).toBe(200);
  expect(fetchMock.mock.calls[1][0]).toBe(`http://engine.test/api/projects/${PID}/stored-files`);
  await db.file.deleteMany({ where: { job: { jobRef: REF } } });
});

test("engine 409 detail comes back as a readable error", async () => {
  fetchMock
    .mockResolvedValueOnce(json(project))
    .mockResolvedValueOnce(json({ detail: "Run the assessment first." }, 409));
  const res = await jobGet(req(), jobCtx(["report.pdf"]));
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: "Run the assessment first." });
});

test("job PUT proxy route is allow-listed for measurements", async () => {
  fetchMock.mockResolvedValueOnce(json(project)).mockResolvedValueOnce(json({ ok: true }));
  const res = await jobPut(req("PUT", { wall_height_m: 2.7 }), jobCtx(["measurements"]));
  expect(res.status).toBe(200);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ wall_height_m: 2.7 });
});
