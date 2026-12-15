import { expect, test } from "vitest";
import { matchRule } from "@/lib/dgProxy";
import { BATCH_EXAMPLE, parseBatch } from "@/lib/l2hBatch";
import { l2hQuery, L2H_RULES } from "@/lib/l2hProxy";
import { namedAction } from "@/lib/moduleActions";

const ID = "0123456789abcdef0123456789abcdef";

test("proxy allow-list: permission per path; job links and concept estimates have their own routes", () => {
  const rows: [string, string, string][] = [
    ["GET", "assessments", "l2h.view"],
    ["POST", "assessments", "l2h.edit"],
    ["PUT", `assessments/${ID}`, "l2h.edit"],
    ["POST", `assessments/${ID}/run`, "l2h.edit"],
    ["POST", `assessments/${ID}/plan-review`, "l2h.edit"],
    ["PUT", `assessments/${ID}/consent`, "l2h.edit"],
    ["POST", `assessments/${ID}/ai/explain`, "l2h.edit"],
    ["GET", `assessments/${ID}/report.pdf`, "l2h.view"],
    ["POST", `catalogues/${ID}/review`, "l2h.review"],
    ["POST", "batch", "l2h.edit"],
  ];
  for (const [method, path, perm] of rows) {
    const r = matchRule(L2H_RULES, method, path.split("/"));
    expect(typeof r === "object" && r.perm, `${method} ${path}`).toBe(perm);
  }
  expect(matchRule(L2H_RULES, "PUT", ["assessments", ID, "job"])).toBe("not_found");
  expect(matchRule(L2H_RULES, "POST", ["assessments", ID, "handover"])).toBe("not_found");
  expect(matchRule(L2H_RULES, "DELETE", ["jobs", "A1-0001-26", "assessments"])).toBe("not_found");
  expect(matchRule(L2H_RULES, "PATCH", ["assessments", ID])).toBe("method_not_allowed");
});

test("only a valid job_ref reaches the engine, and only on the list", () => {
  expect(l2hQuery("/api/assessments", "http://x/?job_ref=A1-0001-26")).toBe("?job_ref=A1-0001-26");
  expect(l2hQuery("/api/assessments", "http://x/?job_ref=../x")).toBe("");
  expect(l2hQuery(`/api/assessments/${ID}`, "http://x/?job_ref=A1-0001-26")).toBe("");
});

test("choosing a design, reports, concept estimates and jobs are audited events; edits are not", () => {
  expect(namedAction("l2h", "POST", `assessments/${ID}/choose`)).toMatchObject({ action: "l2h.choose", event: true });
  expect(namedAction("l2h", "GET", `assessments/${ID}/report.pdf`)).toMatchObject({ action: "l2h.report", event: true });
  expect(namedAction("l2h", "POST", `assessments/${ID}/rapid`)).toMatchObject({ action: "l2h.rapid", event: true });
  expect(namedAction("l2h", "POST", `assessments/${ID}/job`)).toMatchObject({ action: "l2h.job", event: true });
  expect(namedAction("l2h", "PUT", `assessments/${ID}/job`)).toMatchObject({ action: "l2h.job.link", event: true });
  expect(namedAction("l2h", "POST", `catalogues/${ID}/review`)).toMatchObject({ action: "l2h.range.review" });
  expect(namedAction("l2h", "PUT", `assessments/${ID}`)).toBeNull();
});

test("estate batch: header row, numbers as numbers, blanks left out, problems in plain words", () => {
  const ok = parseBatch(BATCH_EXAMPLE);
  expect(ok.ok && ok.lots.length).toBe(3);
  expect(ok.ok && ok.lots[0]).toMatchObject({ ref: "Lot 101 (fictional)", width: 12.5, facing: "N", budget: 380000 });
  const quoted = parseBatch('ref,width,depth,facing,front,unknown\n"Lot 1, corner",12,30,s,4,zzz\nLot 2,,30,N,4,');
  expect(quoted.ok && quoted.lots).toEqual([
    { ref: "Lot 1, corner", width: 12, depth: 30, facing: "S", front: 4 },
    { ref: "Lot 2", depth: 30, facing: "N", front: 4 },
  ]);
  expect(parseBatch("ref,width\nL1,10")).toEqual({ ok: false, error: "The header row needs width and depth columns." });
  expect(parseBatch("width,depth")).toMatchObject({ ok: false });
  expect(parseBatch(["width,depth", ...Array(201).fill("10,30")].join("\n"))).toEqual({ ok: false, error: "At most 200 lots at a time." });
});
