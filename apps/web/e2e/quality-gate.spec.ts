import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInAs } from "./helpers";

const SHOTS = "test-results/screens/quality-gate";
const SAMPLES = path.resolve(__dirname, "../../../services/quality_gate/samples");
const MARKUP = path.join(SAMPLES, "original_markup_DEMO.pdf");
const REVISED = path.join(SAMPLES, "revised_DEMO.pdf");

const main = (page: Page) => page.getByRole("main");
const tab = (page: Page, name: RegExp) => page.getByRole("tab", { name });

/** Sign in as someone else: /signin redirects while a session exists, so drop it first. */
async function switchUser(page: Page, email: string) {
  await page.context().clearCookies();
  await signInAs(page, email);
}

const BAD_ANSWER = "The AI's change check was not valid, so it was not used.";

/** AI is off in e2e, so an AI check run that ended FAILED (the model's answer was not valid) is put in the engine's table. */
async function insertFailedCheckRun(roundId: string): Promise<void> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO quality_gate.ai_runs (id, round_id, kind, status, total, done, provider, model, error, started_by, started_at, finished_at)
       VALUES ($1, $2, 'CHECK_CHANGES', 'FAILED', 3, 1, 'local', 'qwen3-vl:4b-instruct', $3, 'e2e', now(), now())`,
      [randomUUID().replace(/-/g, ""), roundId, BAD_ANSWER],
    );
  } finally {
    await db.end();
  }
}

test("a markup round goes from intake to client approval, drafting, sign-off and close", async ({ page, browser }) => {
  test.setTimeout(240_000);

  // Intake: open the round, scan, send the change list.
  await signInAs(page, "intake@rcn.test");
  await page.goto("/quality-gate/new?job=A1-0002-26");
  await page.getByLabel("Client email").fill("client@example.com");
  await page.getByLabel("Client markup files").setInputFiles(MARKUP);
  await page.getByRole("button", { name: "Open markup round" }).click();
  await page.waitForURL(/\/quality-gate\/rounds\/[0-9a-f]{32}$/);
  const roundUrl = new URL(page.url()).pathname;
  const id = roundUrl.split("/").pop()!;

  await page.getByRole("button", { name: "Scan markups" }).click();
  await expect(main(page).getByText(/^0 of \d+ changes done$/)).toBeVisible();

  // AI is off: the task plan panel says so and offers nothing to run.
  const plan = main(page).getByRole("region", { name: "AI task plan" });
  await expect(plan.getByText("AI suggestion — a person decides. It never changes the client-approved scope.")).toBeVisible();
  await expect(plan.getByText("AI assist: not connected")).toBeVisible();
  await expect(plan.getByRole("button")).toHaveCount(0);
  await page.getByRole("button", { name: "Request client approval" }).click();
  const ask = page.getByRole("dialog");
  await ask.getByLabel(/I checked every sheet/).check();
  await ask.getByRole("button", { name: "Prepare approval request" }).click();
  await expect(tab(page, /Client messages/)).toHaveAttribute("aria-selected", "true");
  const link = (await main(page).locator("code").first().innerText()).trim();
  expect(link).toMatch(/\/client\/approve\/[A-Za-z0-9_-]{40,64}$/);

  // The client: no session, approves once.
  const client = await browser.newContext();
  const cp = await client.newPage();
  await cp.goto(new URL(link).pathname);
  await expect(cp.getByRole("heading", { name: "Please approve the requested changes" })).toBeVisible();
  await expect(cp.getByText("It is not a technical compliance certification.", { exact: false })).toBeVisible();
  await cp.getByRole("button", { name: "Approve changes" }).click();
  await expect(cp.getByText("Thank you — your decision is recorded")).toBeVisible();
  await cp.reload();
  await expect(cp.getByText("A decision is already recorded")).toBeVisible();
  await client.close();

  // The approval message shows the client's answer, not "Not sent yet".
  await page.reload();
  await tab(page, /Client messages/).click();
  await expect(main(page).getByText("Client approved via the link")).toBeVisible();
  await expect(main(page).getByText("Not sent yet")).toHaveCount(0);

  // Drafting: start, time one change, tick every change, upload the revised set, run the check.
  await switchUser(page, "drafter@rcn.test");
  await page.goto(roundUrl);
  await page.getByRole("button", { name: "Start drafting" }).click();
  await page.getByRole("button", { name: "Start timer" }).first().click();
  await page.getByRole("button", { name: /^Stop \d+:\d{2}:\d{2}$/ }).click();
  await expect(page.getByRole("button", { name: /^Stop / })).toHaveCount(0);
  while (await page.getByRole("button", { name: "Mark done" }).count()) {
    await page.getByRole("button", { name: "Mark done" }).first().click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Completion note").fill("Updated on the revised sheet as requested.");
    await d.getByRole("button", { name: "Mark done" }).click();
    await expect(d).toBeHidden();
  }
  await tab(page, /Documents/).click();
  await page.getByLabel("Revised drawing files").setInputFiles(REVISED);
  await page.getByRole("button", { name: "Upload 1 file" }).click();
  await expect(main(page).getByText("revised_DEMO.pdf")).toBeVisible();
  await page.getByRole("button", { name: "Run quality check" }).click();
  await expect(tab(page, /Quality check/)).toHaveAttribute("aria-selected", "true");
  await expect(main(page).getByRole("heading", { name: /^REVIEW · \d+$/ })).toBeVisible();

  // The AI check failed: the Team Leader sees why where its progress was. AI is off, so no "Check again with AI".
  await insertFailedCheckRun(id);
  const failed = main(page).getByText(`The AI check did not finish: ${BAD_ANSWER} Nothing was decided.`);

  // Team Leader approves.
  await switchUser(page, "manager@rcn.test");
  await page.goto(roundUrl);
  await expect(failed).toBeVisible();
  await tab(page, /Quality check/).click();
  await expect(failed).toBeVisible();
  await expect(page.getByRole("button", { name: "Check again with AI" })).toHaveCount(0);
  await tab(page, /Sign-off/).click();
  await page.getByRole("button", { name: "Approve for QA/QC" }).click();
  await expect(main(page).getByText(/Team Leader approved · Morgan Manager/)).toBeVisible();

  // QA/QC: evidence for every REVIEW check, then sign off.
  await switchUser(page, "qa@rcn.test");
  await page.goto(roundUrl);
  const approve = page.getByRole("button", { name: "Approve and sign off" });
  const evidence = main(page).getByLabel("Evidence");
  await evidence.first().fill("too short");
  await expect(approve).toBeDisabled();
  for (const box of await evidence.all()) await box.fill("Checked the revised sheet against the client markup.");
  await approve.click();
  await expect(main(page).getByText(/QA\/QC approved · Quinn QA Reviewer/)).toBeVisible();

  // Notify, record as sent, closed.
  await page.getByRole("button", { name: "Prepare completion message" }).click();
  await page.getByRole("button", { name: "Record as sent" }).first().click();
  const rec = page.getByRole("dialog");
  await rec.getByLabel("How it was sent").fill("Emailed from the project inbox");
  await rec.getByRole("button", { name: "Record and close round" }).click();
  await expect(main(page).getByText("Round closed")).toBeVisible();
  await page.reload();
  await expect(tab(page, /Sign-off/)).toHaveAttribute("aria-selected", "true");

  const pdf = await page.request.get(`/api/quality-gate/rounds/${id}/report.pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
});

test("the home page shows RDMS sync in CSV export mode", async ({ page }) => {
  await signInAs(page, "manager@rcn.test");
  await page.goto("/quality-gate");
  const card = main(page).getByRole("region", { name: "RDMS sync" });
  await expect(card.getByText("CSV export", { exact: true })).toBeVisible();
  await expect(card.getByRole("link", { name: "Export RDMS CSV" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Retry sending" })).toHaveCount(0);
});

test("a drafter cannot open a round that is still with intake", async ({ page }) => {
  await signInAs(page, "intake@rcn.test");
  await page.goto("/quality-gate/new?job=A1-0001-26");
  await page.getByLabel("Client email").fill("client@example.com");
  await page.getByLabel("Client markup files").setInputFiles(MARKUP);
  await page.getByRole("button", { name: "Open markup round" }).click();
  await page.waitForURL(/\/quality-gate\/rounds\/[0-9a-f]{32}$/);
  const roundUrl = new URL(page.url()).pathname;
  await switchUser(page, "drafter@rcn.test");
  await page.goto(roundUrl);
  await expect(page.getByText("Markup round not found")).toBeVisible();
});

/** AI is off in e2e, so a finished accuracy run (the synthetic figures' source) is put in the engine's table. */
async function insertFinishedAccuracyRun(): Promise<void> {
  const totals = {
    redlines: 13, captured: 11, flagged: 2, silent_misses: 0, handled: 13, capture_rate: 1, changes: 9, to_catch: 2,
    caught: 2, false_passes: 0, false_alarms: 1, unsure: 1, confirmed: 5, catch_rate: 1, errors: 0, steps: 18,
    read_seconds: 90, check_seconds: 150, wall_seconds: 2000, complete: true, gate_met: true,
  };
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO quality_gate.accuracy_runs (id, status, total, done, provider, model, totals, started_by, started_at, ended_at)
       VALUES ($1, 'DONE', 18, 18, 'local', 'qwen3-vl:4b-instruct', $2, 'Quinn QA Reviewer (training)', now() - interval '1 hour', now())
       ON CONFLICT (id) DO UPDATE SET ended_at = now()`,
      ["cd".repeat(16), JSON.stringify(totals)],
    );
  } finally {
    await db.end();
  }
}

test("pilot measures: a follow-up round counts, a Team Leader sets a target, QA/QC reads", async ({ page }) => {
  test.setTimeout(120_000);
  // Intake opens a round that follows up changes the client says were missed.
  await signInAs(page, "intake@rcn.test");
  await page.goto("/quality-gate/new?job=A1-0002-26");
  await page.getByLabel("Client email").fill("client@example.com");
  await page.getByLabel("Client markup files").setInputFiles(MARKUP);
  await page.getByLabel("Follows up changes the client says we missed").check();
  await page.getByRole("button", { name: "Open markup round" }).click();
  await page.waitForURL(/\/quality-gate\/rounds\/[0-9a-f]{32}$/);
  await expect(main(page).getByText("Changes the client says we missed")).toBeVisible();
  await insertFinishedAccuracyRun();

  // The Team Leader opens the measures from the Quality Gate home.
  await switchUser(page, "manager@rcn.test");
  await page.goto("/quality-gate");
  await main(page).getByRole("link", { name: "Pilot measures" }).click();
  await expect(page).toHaveURL(/\/quality-gate\/measures$/);
  await expect(main(page).getByRole("heading", { name: "Pilot measures" })).toBeVisible();
  const table = main(page).getByRole("region", { name: "Pilot measures" });
  const row = (name: string) => table.getByRole("row").filter({ has: page.getByText(name, { exact: true }) });
  await expect(row("No silent misses")).toContainText("0 of 13 scored redlines");
  await expect(row("No silent misses")).toContainText("Met");
  await expect(row("No silent misses")).toContainText("Synthetic test set");
  // AI is off in e2e: no AI suggestions or instructions, so these have no data (never 0% or 100%).
  for (const name of ["Redline capture (live)", "Task accuracy", "False alarms (live)"]) {
    await expect(row(name)).toContainText("No data yet");
    await expect(row(name)).toContainText("Pilot rounds");
  }
  await expect(row("Rework after issue")).toContainText("follow-up round");
  await expect(row("Redline capture")).toContainText("To agree");

  // A target: words or one number; a number gives Met / Not met.
  await main(page).getByRole("button", { name: "Edit target: Redline capture", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Target").fill("about 90%");
  await dialog.getByRole("button", { name: "Save target" }).click();
  await expect(dialog.getByText(/Write one number such as 90% \(higher is better\)/)).toBeVisible();
  await dialog.getByLabel("Target").fill("90%");
  await dialog.getByRole("button", { name: "Save target" }).click();
  await expect(dialog).toBeHidden();
  await expect(row("Redline capture")).toContainText("Set by Morgan Manager (training)");
  await expect(row("Redline capture")).toContainText("Met");

  // Filters: the period goes in the address.
  await main(page).getByRole("combobox", { name: /^Period/ }).click();
  await page.getByRole("option", { name: "Last 30 days" }).click();
  await expect(page).toHaveURL(/\/quality-gate\/measures\?days=30$/);
  await expect(row("No silent misses")).toContainText("Met");
  await expect(main(page)).not.toHaveText(/\bcompliant\b/i);
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const [w, h] of [[1440, 1000], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/measures-${w}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 720 });

  // QA/QC reads the measures but does not set targets.
  await switchUser(page, "qa@rcn.test");
  await page.goto("/quality-gate/measures");
  await expect(row("Redline capture")).toContainText("90%");
  await expect(main(page).getByRole("button", { name: /^Edit target/ })).toHaveCount(0);
  await expect(main(page).getByText("A Team Leader sets targets.")).toBeVisible();
  const put = await page.request.put("/api/quality-gate/measures/targets/redline_capture", { data: { target: "50%" } });
  expect(put.status()).toBe(403);
});

test("a malformed approval link shows the invalid-link page without sign-in", async ({ page }) => {
  await page.goto("/client/approve/not-a-real-token");
  await expect(page.getByText("This approval link is not valid")).toBeVisible();
  await page.goto(`/client/approve/${"x".repeat(48)}`);
  await expect(page.getByText("This approval link is not valid")).toBeVisible();
});
