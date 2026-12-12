import { expect, test } from "vitest";
import {
  AI_TEXT, ALL_CLIENTS, canAddCheck, changedText, clientOptions, emptyForm, filterEntries, formBody, formError, formFrom,
  reviewBlock, roundReturns, scopeText, STATE_LABEL,
} from "@/lib/qgKnowledge";
import type { KbEntry, QgEvent } from "@/lib/qgTypes";

const TODAY = "2026-12-13";

const entry = (over: Partial<KbEntry> = {}): KbEntry => ({
  id: "a".repeat(32), kind: "CLIENT_STANDARD", client: "Demo Homes (fictional)", region: "VIC", title: "Garage doors",
  body: "Use 2400 mm doors.", source: "Client standard v3 (fictional)", owner: null, version: 1, review_due: "2027-12-13",
  status: "DRAFT", state: "DRAFT", created_by: "Morgan", created_at: "2026-12-13T00:00:00Z", last_edited_by: "Morgan",
  last_edited_by_id: "u-dm", updated_at: "2026-12-13T00:00:00Z", reviewed_by: null, reviewed_on: null, retired_by: null,
  retired_at: null, ...over,
});

test("labels say plainly what reaches the AI", () => {
  expect(STATE_LABEL.OVERDUE).toBe("Review overdue");
  expect(AI_TEXT.REVIEWED).toMatch(/^Sent to the AI as reference only/);
  for (const s of ["DRAFT", "OVERDUE", "RETIRED"] as const) expect(AI_TEXT[s]).toMatch(/^Not sent to the AI/);
  expect(scopeText({ client: null, region: null })).toBe("All clients · All regions");
  expect(scopeText({ client: "Demo Homes (fictional)", region: "VIC" })).toBe("Demo Homes (fictional) · VIC");
});

test("the last editor cannot review, nor anyone once the review date has passed", () => {
  expect(reviewBlock(entry(), "u-qa", TODAY)).toBeNull();
  expect(reviewBlock(entry(), "u-dm", TODAY)).toBe("You made the last edit, so someone else must review it.");
  expect(reviewBlock(entry({ review_due: "2026-12-12" }), "u-qa", TODAY)).toMatch(/review date has passed/);
  expect(reviewBlock(entry({ review_due: TODAY }), "u-qa", TODAY)).toBeNull();
  expect(reviewBlock(entry({ status: "REVIEWED", state: "REVIEWED" }), "u-qa", TODAY)).toBe("This version is already reviewed.");
  expect(reviewBlock(entry({ status: "RETIRED", state: "RETIRED" }), "u-qa", TODAY)).toBe("Retired entries cannot be reviewed.");
});

test("form: a year ahead by default, checked like the engine, blanks sent as null", () => {
  const f = emptyForm(TODAY);
  expect(f.review_due).toBe("2027-12-13");
  expect(formError(f, TODAY)).toBe("Title: use 3 to 200 characters.");
  const ok = { ...f, title: "Garage doors", body: "Use 2400 mm doors.", source: "SOP-12", client: "  ", owner: " " };
  expect(formError(ok, TODAY)).toBeNull();
  expect(formError({ ...ok, review_due: "2026-12-12" }, TODAY)).toBe("Review date: choose today or a later date.");
  expect(formError({ ...ok, source: "x" }, TODAY)).toMatch(/^Source/);
  expect(formError({ ...ok, body: "x".repeat(4001) }, TODAY)).toMatch(/^Text/);
  expect(formBody(ok)).toEqual({ kind: "CLIENT_STANDARD", client: null, region: null, title: "Garage doors",
    body: "Use 2400 mm doors.", source: "SOP-12", owner: null, review_due: "2027-12-13" });
  expect(formBody(formFrom(entry()))).toMatchObject({ client: "Demo Homes (fictional)", region: "VIC", owner: null });
});

test("filters: kind, state, one client or only entries for every client", () => {
  const a = entry({ id: "1", client: "B Homes" });
  const b = entry({ id: "2", client: null, kind: "INTERNAL_PROCEDURE", state: "REVIEWED" });
  const c = entry({ id: "3", client: "A Homes", state: "OVERDUE" });
  const all = [a, b, c];
  const ids = (f: Parameters<typeof filterEntries>[1]) => filterEntries(all, f).map((e) => e.id);
  expect(ids({ kind: "", state: "", client: "" })).toEqual(["1", "2", "3"]);
  expect(ids({ kind: "INTERNAL_PROCEDURE", state: "", client: "" })).toEqual(["2"]);
  expect(ids({ kind: "", state: "OVERDUE", client: "" })).toEqual(["3"]);
  expect(ids({ kind: "", state: "", client: ALL_CLIENTS })).toEqual(["2"]);
  expect(ids({ kind: "", state: "", client: "B Homes" })).toEqual(["1"]);
  expect(clientOptions(all)).toEqual(["A Homes", "B Homes"]);
});

test("history names the changed fields in words", () => {
  expect(changedText(["body", "review_due"])).toBe("text, review date");
});

test("round page: FAIL and REVIEW checks and Team Leader / QA returns can be added", () => {
  expect(canAddCheck("FAIL") && canAddCheck("REVIEW")).toBe(true);
  expect(canAddCheck("PASS")).toBe(false);
  const ev = (id: number, kind: string, note?: string): QgEvent =>
    ({ id, ts: "2026-12-13T00:00:00Z", actor_name: "Someone (training)", kind, detail: note === undefined ? {} : { note } });
  const events = [ev(9, "qa_returned", "Missing door schedule"), ev(8, "verified"), ev(7, "lead_returned")];
  expect(roundReturns(events)).toEqual([
    { id: 9, by: "QA/QC", note: "Missing door schedule", ts: "2026-12-13T00:00:00Z", actor: "Someone (training)" },
    { id: 7, by: "Team Leader", note: "", ts: "2026-12-13T00:00:00Z", actor: "Someone (training)" },
  ]);
});
