import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EngineError, ensureJobProject, getJobProject } from "@/lib/designguard";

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
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const project = { id: "p1", job_ref: "A1-0001-26", files: [], results: null };
const job = { jobRef: "A1-0001-26", title: "T", state: "WA", address: "1 A St", suburb: "S", lot: null };

test("ensureJobProject retries GET after 409", async () => {
  fetchMock
    .mockResolvedValueOnce(json({ detail: "none" }, 404))
    .mockResolvedValueOnce(json({ detail: "This job already has a DesignGuard project" }, 409))
    .mockResolvedValueOnce(json(project));
  expect(await ensureJobProject(job, user)).toEqual(project);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  const post = fetchMock.mock.calls[1];
  expect(post[0]).toBe("http://engine.test/api/projects");
  expect(JSON.parse(post[1].body)).toEqual({ job_ref: "A1-0001-26", name: "T", state: "WA", address: "1 A St", suburb: "S", lot: "" });
});

test("getJobProject returns null on 404 and throws EngineError(503) when unreachable", async () => {
  fetchMock.mockResolvedValueOnce(json({ detail: "x" }, 404));
  expect(await getJobProject("A1-0001-26", user)).toBeNull();
  fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
  await expect(getJobProject("A1-0001-26", user)).rejects.toMatchObject({ status: 503 });
  fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
  await expect(getJobProject("A1-0001-26", user)).rejects.toBeInstanceOf(EngineError);
});

test("a timeout is 504 'still reading', not 'not reachable'", async () => {
  for (const name of ["TimeoutError", "AbortError"]) {
    fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out.", name));
    await expect(getJobProject("A1-0001-26", user)).rejects.toMatchObject({
      status: 504, message: "DesignGuard is still reading the drawing. Refresh in a minute.",
    });
  }
});

test("engine errors carry status and detail", async () => {
  fetchMock.mockResolvedValueOnce(json({ detail: "Could not read x.pdf: bad" }, 422));
  await expect(getJobProject("A1-0001-26", user)).rejects.toMatchObject({ status: 422, message: "Could not read x.pdf: bad" });
});
