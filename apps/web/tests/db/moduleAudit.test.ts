import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/lib/db";
import { seed } from "../../prisma/seed";

const mockSession = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => mockSession.current }));

import { POST as qgPost } from "@/app/api/quality-gate/[...path]/route";
import { GET as feed } from "@/app/api/events/feed/route";
import { POST as handled } from "@/app/api/events/handled/route";
import { recentActivity } from "@/lib/activity";

const TOKEN = "events-token-for-tests-123";
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const bearer = (t = TOKEN) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => { await seed(db, "test-password-123"); });
afterAll(async () => { await db.$disconnect(); });
beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("QUALITY_GATE_URL", "http://qg.test");
  vi.stubEnv("EVENTS_API_TOKEN", TOKEN);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  await db.event.deleteMany();
  await db.auditLog.deleteMany({ where: { action: { startsWith: "qg." } } });
  const u = await db.user.findUniqueOrThrow({ where: { email: "reviewer@rcn.test" },
    include: { role: { include: { permissions: true } } } });
  mockSession.current = { userId: u.id, name: u.name, email: u.email, roleName: u.role.name,
    permissions: [...u.role.permissions.map((p) => p.permissionKey), "qg.view", "qg.lead"] };
});

const lead = (approved: boolean) => new Request("http://web.test/x", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approved, note: "n" }),
});
const leadParams = { params: { path: ["rounds", "0b6c2a8e1f2d4c3b9a8e7d6c5b4a3f21", "lead-decision"] } };

test("a Team Leader decision is audited with its job and published as an event", async () => {
  fetchMock.mockResolvedValueOnce(json({ id: "r1", job_ref: "A1-0001-26", status: "READY_FOR_QA" }));
  const res = await qgPost(lead(true), leadParams);
  expect(res.status).toBe(200);
  const [a] = await recentActivity(1);
  expect(a).toMatchObject({ action: "qg.lead.decision", label: "Team Leader decision", jobRef: "A1-0001-26" });
  const row = await db.auditLog.findFirstOrThrow({ where: { action: "qg.lead.decision" } });
  expect(row.detail).toEqual({ module: "quality_gate", path: "rounds/0b6c2a8e1f2d4c3b9a8e7d6c5b4a3f21/lead-decision", decision: "approved" });
  const [ev] = await db.event.findMany();
  expect(ev).toMatchObject({ type: "qg.lead.decision", jobRef: "A1-0001-26" });
});

test("a refused engine call is not audited", async () => {
  fetchMock.mockResolvedValueOnce(json({ detail: "Not ready" }, 409));
  expect((await qgPost(lead(false), leadParams)).status).toBe(409);
  expect(await db.auditLog.count({ where: { action: "qg.lead.decision" } })).toBe(0);
  expect(await db.event.count()).toBe(0);
});

test("events feed: token, paging and handled-by per consumer", async () => {
  for (const t of ["qg.qa.decision", "designguard.issue"]) {
    await db.event.create({ data: { type: t, jobRef: "A1-0001-26", payload: {} } });
  }
  const get = (q: string, h = bearer()) => feed(new Request(`http://web.test/api/events/feed?${q}`, { headers: h }));
  expect((await get("", bearer("wrong-token-wrong-token"))).status).toBe(401);
  const all = await (await get("limit=1")).json();
  expect(all.events).toHaveLength(1);
  expect(all.events[0].type).toBe("qg.qa.decision");
  const next = await (await get(`after=${all.next_after}`)).json();
  expect(next.events.map((e: { type: string }) => e.type)).toEqual(["designguard.issue"]);

  const mark = (body: unknown) => handled(new Request("http://web.test/api/events/handled",
    { method: "POST", headers: bearer(), body: JSON.stringify(body) }));
  expect(await (await mark({ consumer: "rdms", ids: [all.events[0].id] })).json()).toEqual({ marked: 1 });
  expect(await (await mark({ consumer: "rdms", ids: [all.events[0].id] })).json()).toEqual({ marked: 0 });
  expect((await mark({ consumer: "RDMS!", ids: [1] })).status).toBe(400);
  const left = await (await get("consumer=rdms")).json();
  expect(left.events.map((e: { type: string }) => e.type)).toEqual(["designguard.issue"]);
  expect((await (await get("")).json()).events).toHaveLength(2); // other consumers still see both
});

test("events feed is off without a token", async () => {
  vi.stubEnv("EVENTS_API_TOKEN", "");
  expect((await feed(new Request("http://web.test/api/events/feed", { headers: bearer() }))).status).toBe(503);
});
