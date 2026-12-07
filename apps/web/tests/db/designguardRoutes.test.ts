import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/lib/db";
import { seed } from "../../prisma/seed";

const auditState = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/audit", async (orig) => {
  const real = await orig<typeof import("@/lib/audit")>();
  return {
    audit: (...a: Parameters<typeof real.audit>) =>
      auditState.fail ? Promise.reject(new Error("audit down")) : real.audit(...a),
  };
});
const mockSession = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => mockSession.current }));

import { POST as upload } from "@/app/api/jobs/[ref]/designguard/files/route";
import { POST as assess } from "@/app/api/jobs/[ref]/designguard/assess/route";
import { GET as getProject } from "@/app/api/jobs/[ref]/designguard/route";

const REF = "A1-0001-26";
const params = { params: { ref: REF } };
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
const req = (name: string, body = "%PDF-1.4 x") => {
  const form = new FormData();
  form.set("file", new File([body], name, { type: "application/pdf" }));
  return new Request("http://web.test/x", { method: "POST", body: form });
};
const post = () => new Request("http://web.test/x", { method: "POST" });
async function filesOnDisk(): Promise<string[]> {
  try { return await readdir(path.join(tmp, "jobs", REF)); } catch { return []; }
}
const project = { id: "p1", job_ref: REF, files: [], results: null };

beforeAll(async () => { await seed(db, "test-password-123"); });
afterAll(async () => { await db.$disconnect(); });
beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "dgr-"));
  vi.stubEnv("FILE_STORE_DIR", tmp);
  vi.stubEnv("DESIGNGUARD_URL", "http://engine.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  await db.file.deleteMany();
  await sessionFor("drafter@rcn.test");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(tmp, { recursive: true, force: true });
});

test("reviewer has signoff, drafter does not", async () => {
  const perms = async (email: string) =>
    (await db.rolePermission.findMany({ where: { role: { users: { some: { email } } } } })).map((p) => p.permissionKey);
  expect(await perms("reviewer@rcn.test")).toContain("designguard.action.signoff");
  expect(await perms("drafter@rcn.test")).not.toContain("designguard.action.signoff");
});

test("job-scoped API needs jobs.view as well as the DesignGuard permission", async () => {
  mockSession.current = {
    userId: "u", name: "N", email: "n@x.test", roleName: "x",
    permissions: ["designguard.view", "designguard.assess"],
  };
  expect((await getProject(new Request("http://web.test/x"), params)).status).toBe(403);
  expect((await assess(post(), params)).status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("upload stores bytes, records core.files and calls the engine with the key", async () => {
  fetchMock
    .mockResolvedValueOnce(json({ detail: "none" }, 404))
    .mockResolvedValueOnce(json(project))
    .mockResolvedValueOnce(json({ id: "f1", name: "plan.pdf", type: "pdf", pages: 1, warnings: [] }));
  const res = await upload(req("plan.pdf"), params);
  expect(res.status).toBe(200);
  expect((await res.json()).file.name).toBe("plan.pdf");
  const rows = await db.file.findMany();
  expect(rows).toHaveLength(1);
  expect(rows[0].key).toBe(`jobs/${REF}/${rows[0].id}`);
  expect(await filesOnDisk()).toEqual([rows[0].id]);
  const [url, init] = fetchMock.mock.calls[2];
  expect(url).toBe("http://engine.test/api/projects/p1/stored-files");
  expect(JSON.parse(init.body)).toEqual({ file_id: rows[0].id, key: rows[0].key, name: "plan.pdf" });
  expect(await db.auditLog.count({ where: { action: "designguard.upload", jobRef: REF } })).toBe(1);
});

test("audit failure after engine accepts keeps the file and row", async () => {
  auditState.fail = true;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    fetchMock
      .mockResolvedValueOnce(json(project))
      .mockResolvedValueOnce(json({ id: "f1", name: "plan.pdf", type: "pdf", pages: 1, warnings: [] }));
    const res = await upload(req("plan.pdf"), params);
    expect(res.status).toBe(200);
    expect(await db.file.count()).toBe(1);
    expect(await filesOnDisk()).toHaveLength(1);
  } finally {
    auditState.fail = false;
    vi.restoreAllMocks();
  }
});

test("oversize upload is refused before reading the body", async () => {
  const r = new Request("http://web.test/x", {
    method: "POST",
    headers: { "content-length": String(60 * 1024 * 1024) },
    body: "x",
  });
  const res = await upload(r, params);
  expect(res.status).toBe(413);
  expect(await res.json()).toEqual({ error: "File is larger than 50 MB." });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await db.file.count()).toBe(0);
  expect(await filesOnDisk()).toEqual([]);
});

test("upload cleans up when engine rejects", async () => {
  fetchMock
    .mockResolvedValueOnce(json(project))
    .mockResolvedValueOnce(json({ detail: "Could not read plan.pdf: bad" }, 422));
  const res = await upload(req("plan.pdf"), params);
  expect(res.status).toBe(422);
  expect(await res.json()).toEqual({ error: "Could not read plan.pdf: bad" });
  expect(await db.file.count()).toBe(0);
  expect(await filesOnDisk()).toEqual([]);
});

test("upload cleans up when engine unreachable", async () => {
  fetchMock.mockResolvedValueOnce(json(project)).mockRejectedValueOnce(new TypeError("fetch failed"));
  const res = await upload(req("plan.pdf"), params);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ error: "DesignGuard engine not reachable." });
  expect(await db.file.count()).toBe(0);
  expect(await filesOnDisk()).toEqual([]);
});

test("upload timeout keeps the row and bytes and returns 504", async () => {
  fetchMock
    .mockResolvedValueOnce(json(project))
    .mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
  const res = await upload(req("plan.pdf"), params);
  expect(res.status).toBe(504);
  expect(await res.json()).toEqual({ error: "DesignGuard is still reading the drawing. Refresh in a minute." });
  expect(await db.file.count()).toBe(1);
  expect(await filesOnDisk()).toHaveLength(1);
});

test("assess passes the engine's 'drawings changed' 409 through", async () => {
  fetchMock
    .mockResolvedValueOnce(json({ ...project, files: [{ id: "f1" }] }))
    .mockResolvedValueOnce(json({ detail: "Drawings changed, run the assessment again" }, 409));
  const res = await assess(post(), params);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: "Drawings changed, run the assessment again" });
});

test("upload refuses without designguard.assess", async () => {
  await sessionFor("estimator@rcn.test");
  expect((await upload(req("plan.pdf"), params)).status).toBe(403);
  expect((await assess(post(), params)).status).toBe(403);
  expect((await getProject(new Request("http://web.test/x"), params)).status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("no session is 401 and unknown ref is 404", async () => {
  mockSession.current = null;
  expect((await upload(req("plan.pdf"), params)).status).toBe(401);
  await sessionFor("drafter@rcn.test");
  const res = await upload(req("plan.pdf"), { params: { ref: "A1-9999-26" } });
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "No job with that reference." });
  expect((await upload(req("plan.pdf"), { params: { ref: "bad" } })).status).toBe(404);
});

test("upload refuses non-drawing files", async () => {
  const res = await upload(req("notes.docx"), params);
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "Upload a PDF or DXF drawing." });
  expect(fetchMock).not.toHaveBeenCalled();
});

test("assess needs a drawing first", async () => {
  fetchMock.mockResolvedValueOnce(json({ detail: "none" }, 404));
  const res = await assess(post(), params);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: "Upload a drawing first." });
  fetchMock.mockResolvedValueOnce(json(project));
  expect((await assess(post(), params)).status).toBe(409);
});

test("assess runs the engine when there are files", async () => {
  const results = { outcome: "VERIFY", outcome_text: "x", summary: {} };
  fetchMock
    .mockResolvedValueOnce(json({ ...project, files: [{ id: "f1" }] }))
    .mockResolvedValueOnce(json(results));
  const res = await assess(post(), params);
  expect(await res.json()).toEqual({ results });
  expect(fetchMock.mock.calls[1][0]).toBe("http://engine.test/api/projects/p1/assess");
});
