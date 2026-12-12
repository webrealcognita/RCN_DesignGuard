import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

// AI is off in e2e (QG_AI_GATEWAY_URL is blank), so a real run cannot start; a finished run is put in the engine's
// tables directly to check how results read.
const SHOTS = "test-results/screens/quality-gate";
const RUN_ID = "ab".repeat(16);

test.beforeAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

const main = (page: Page) => page.getByRole("main");

const TOTALS = {
  redlines: 13, captured: 9, flagged: 3, silent_misses: 1, handled: 11, capture_rate: 0.8462, changes: 9, to_catch: 2,
  caught: 1, false_passes: 1, false_alarms: 1, unsure: 2, confirmed: 4, catch_rate: 0.5, errors: 0, steps: 18,
  read_seconds: 104.2, check_seconds: 251.9, wall_seconds: 3204, complete: true, gate_met: false,
};

async function insertFinishedRun(): Promise<void> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO quality_gate.accuracy_runs (id, status, total, done, provider, model, totals, error, started_by, started_by_id, started_at, ended_at)
       VALUES ($1, 'DONE', 18, 18, 'local', 'qwen3-vl:4b-instruct', $2, NULL, 'Quinn QA Reviewer (training)', NULL, now() - interval '1 hour', now())`,
      [RUN_ID, JSON.stringify(TOTALS)],
    );
    const read = {
      kind: "read", page: 1, title: "Slanted handwritten redlines, one missed in the revision", seconds: 98.1, error: null, model: "qwen3-vl:4b-instruct",
      redlines: [
        { id: "r1", page: 1, kind: "clear", description: "Change window W02 to 1800 mm wide", keywords: ["W02", "1800"], outcome: "captured", found_as: "Widen W02 to 1800" },
        { id: "r2", page: 1, kind: "clear", description: "Change door D01 to 920 mm wide", keywords: ["D01", "920"], outcome: "silent_miss", found_as: null },
      ],
      items: [{ description: "Widen W02 to 1800", evidence: "red note", location: "top", confidence: 0.8, role: "captured" }],
    };
    const check = {
      kind: "check", title: read.title, redline_id: "r2", description: "Change door D01 to 920 mm wide", page: 1, revised: "missed",
      ai_result: "PASS", verdict: "false_pass", explanation: "The door looks wider.", seconds: 240.5, error: null, model: "qwen3-vl:4b-instruct",
    };
    for (const [seq, step, detail] of [[1, "read:1", read], [2, "check:r2", check]] as const) {
      await db.query(
        "INSERT INTO quality_gate.accuracy_results (run_id, case_id, step, seq, detail, created_at) VALUES ($1, 'c02-script', $2, $3, $4, now())",
        [RUN_ID, step, seq, JSON.stringify(detail)],
      );
    }
  } finally {
    await db.end();
  }
}

test("QA reviewer opens AI accuracy from the Quality Gate home and reads a run's gate, measures and cases", async ({ page }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await signInAs(page, "qa@rcn.test");
  await page.goto("/quality-gate");
  await main(page).getByRole("link", { name: "AI accuracy" }).click();
  await expect(page).toHaveURL(/\/quality-gate\/accuracy$/);
  await expect(main(page).getByRole("heading", { name: "AI accuracy (synthetic test set)" })).toBeVisible();
  await expect(main(page).getByText("No accuracy runs yet")).toBeVisible();

  // AI is not connected here: the engine refuses to start and says why.
  await main(page).getByRole("button", { name: "Run accuracy check" }).click();
  await expect(main(page).getByRole("alert").filter({ hasText: "AI is not connected to this engine." })).toBeVisible();

  await insertFinishedRun();
  await page.reload();
  const gate = main(page).getByRole("status", { name: "Gate" });
  await expect(gate).toContainText("Gate not met");
  await expect(gate).toContainText("1 silent miss · 1 false pass");
  const measures = main(page).getByRole("region", { name: "Accuracy measures" });
  await expect(measures.getByRole("row", { name: /No silent misses/ })).toContainText("0, not met");
  await expect(measures.getByRole("row", { name: /No false passes/ })).toContainText("1");
  await expect(measures.getByRole("row", { name: /Redline capture/ })).toContainText("84.6%");
  await expect(measures.getByRole("row", { name: /QC catch rate/ })).toContainText("50%");
  await expect(measures.getByRole("row", { name: /False alarms/ })).toContainText("To agree");
  await expect(measures.getByRole("row", { name: /Unsure/ })).toContainText("2");
  await expect(main(page).getByText(/Synthetic test set \(fictional\), not pilot rounds/)).toBeVisible();
  const cases = main(page).getByRole("region", { name: "Accuracy cases" });
  const row = cases.getByRole("row", { name: /Slanted handwritten redlines/ });
  await expect(row).toContainText("Silent miss");
  await expect(row).toContainText("False pass");
  await expect(main(page).getByRole("list", { name: "Run history" }).getByRole("listitem")).toHaveCount(1);
  // Invariant 1: nothing on the page says "compliant".
  await expect(main(page)).not.toHaveText(/\bcompliant\b/i);

  for (const [w, h] of [[1440, 1000], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/accuracy-${w}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("design manager reads AI accuracy but cannot run or stop a check", async ({ page }) => {
  await signInAs(page, "manager@rcn.test");
  await page.goto("/quality-gate/accuracy");
  await expect(page.getByRole("heading", { name: "AI accuracy (synthetic test set)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run accuracy check" })).toHaveCount(0);
  await expect(page.getByText("A QA Reviewer runs new checks.")).toBeVisible();
  expect((await page.request.post("/api/quality-gate/accuracy/runs")).status()).toBe(403);
  expect((await page.request.post(`/api/quality-gate/accuracy/runs/${RUN_ID}/stop`)).status()).toBe(403);
  expect((await page.request.get("/api/quality-gate/accuracy/runs")).status()).toBe(200);
});
