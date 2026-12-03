import { afterEach, beforeEach, expect, test, vi } from "vitest";

const TOKEN = "test-token-value";
const ACTING_USER_FIXTURE =
  "eyJpZCI6InUtMSIsIm5hbWUiOiJab8OrIEV4YW1wbGUgKHRyYWluaW5nKSIsInBlcm1pc3Npb25zIjpbImpvYnMudmlldyIsImRlc2lnbmd1YXJkLnZpZXciXX0";
const user = { id: "u-1", name: "Zoë Example (training)", permissions: ["jobs.view", "designguard.view"] };

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("DESIGNGUARD_URL", "http://engine.test");
  vi.stubEnv("ENGINE_SERVICE_TOKEN", TOKEN);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const meta = () => ({
  version: "0.1.0",
  libraries: { councils: { WA: [{}, {}] }, estates: {}, clients: [], states_configured: ["VIC"] },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function load() {
  return await import("@/lib/engine");
}

test("acting user encoding matches the engine fixture", async () => {
  const { encodeActingUser } = await load();
  expect(encodeActingUser(user)).toBe(ACTING_USER_FIXTURE);
});

test("sends token and acting user", async () => {
  const { designguardStatus } = await load();
  fetchMock.mockResolvedValue(json(meta()));
  await designguardStatus(user);
  const [url, init] = fetchMock.mock.calls[0];
  const h = new Headers(init.headers);
  expect(url).toBe("http://engine.test/api/meta");
  expect(h.get("x-service-token")).toBe(TOKEN);
  expect(h.get("x-acting-user")).toBe(ACTING_USER_FIXTURE);
});

test("counts libraries per state", async () => {
  const { designguardStatus } = await load();
  fetchMock.mockResolvedValue(json(meta()));
  expect(await designguardStatus(user)).toEqual({
    ok: true,
    version: "0.1.0",
    states: {
      WA: { councils: 2, estates: 0, stateRules: false },
      VIC: { councils: 0, estates: 0, stateRules: true },
    },
  });
});

test("engine down → unreachable", async () => {
  const { designguardStatus } = await load();
  fetchMock.mockRejectedValue(new TypeError("fetch failed"));
  expect(await designguardStatus(user)).toEqual({ ok: false, reason: "unreachable" });
});

test("timeout → unreachable", async () => {
  const { designguardStatus } = await load();
  fetchMock.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
  expect(await designguardStatus(user)).toEqual({ ok: false, reason: "unreachable" });
});

test("401 → rejected", async () => {
  const { designguardStatus } = await load();
  fetchMock.mockResolvedValue(json({}, 401));
  expect(await designguardStatus(user)).toEqual({ ok: false, reason: "rejected" });
});

test("500 → error", async () => {
  const { designguardStatus } = await load();
  fetchMock.mockResolvedValue(json({}, 500));
  expect(await designguardStatus(user)).toEqual({ ok: false, reason: "error" });
});

test("invalid JSON → error", async () => {
  const { designguardStatus } = await load();
  fetchMock.mockResolvedValue(new Response("not json", { status: 200 }));
  expect(await designguardStatus(user)).toEqual({ ok: false, reason: "error" });
});
