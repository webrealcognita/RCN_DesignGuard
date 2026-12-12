import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

// Knowledge base: a manager writes an entry, a QA reviewer reviews it, the last editor never reviews their own edit;
// a round's REVIEW check and Team Leader return become draft historical errors with no person's name.
// The round is put in the engine's tables directly (the full workflow is covered by quality-gate.spec.ts).
const SHOTS = "test-results/screens/quality-gate";
const ROUND_ID = "cd".repeat(16);
const CHECK_ID = "ef".repeat(16);
const CHECK_TITLE = "Change 2: window W02 widened to 1800 mm";

const main = (page: Page) => page.getByRole("main");
const NAMES = /Ivy|Morgan|Dana|Quinn|Intake|Manager/;

/** The open entry's title and text as the engine keeps them (the page also names who edited it, by design). */
async function textOf(page: Page): Promise<string> {
  const id = new URL(page.url()).pathname.split("/").pop();
  const e = (await (await page.request.get(`/api/quality-gate/kb/${id}`)).json()) as { title: string; body: string };
  return `${e.title}\n${e.body}`;
}

async function switchUser(page: Page, email: string) {
  await page.context().clearCookies();
  await signInAs(page, email);
}

test.beforeAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

async function insertReturnedRound(): Promise<void> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO quality_gate.rounds (id, job_ref, round_no, client, job_name, region, client_email, status, created_by, created_at, updated_at)
       VALUES ($1, 'A1-0002-26', 9, 'Demo Homes (fictional)', 'Demo house', 'VIC', 'client@example.com', 'IN_PROGRESS',
               'Ivy Intake (training)', now() - interval '2 days', now())`,
      [ROUND_ID],
    );
    await db.query(
      `INSERT INTO quality_gate.checks (id, round_id, seq, kind, result, title, explanation)
       VALUES ($1, $2, 1, 'redline_verification', 'REVIEW', $3, 'The revised sheet shows W02 at 1500 mm; the markup asks for 1800 mm.')`,
      [CHECK_ID, ROUND_ID, CHECK_TITLE],
    );
    await db.query(
      `INSERT INTO quality_gate.events (round_id, ts, actor_id, actor_name, kind, detail)
       VALUES ($1, now() - interval '1 hour', NULL, 'Morgan Manager (training)', 'lead_returned', $2)`,
      [ROUND_ID, JSON.stringify({ note: "Morgan here: the W02 tag is missing on sheet A2, please check with Ivy." })],
    );
  } finally {
    await db.end();
  }
}

test("a manager writes an entry, a QA reviewer reviews it, and the last editor cannot review their own edit", async ({ page }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await signInAs(page, "manager@rcn.test");
  await page.goto("/quality-gate");
  await main(page).getByRole("link", { name: "Knowledge base" }).click();
  await expect(page).toHaveURL(/\/quality-gate\/knowledge$/);
  await expect(main(page).getByRole("heading", { name: "Knowledge base", level: 1 })).toBeVisible();
  await expect(main(page).getByText("No knowledge entries yet")).toBeVisible();
  const packs = main(page).getByRole("region", { name: "Rule packs (read-only)" });
  await expect(packs.getByText("Example only, never used")).toBeVisible();

  await main(page).getByRole("link", { name: "New entry" }).click();
  await expect(page).toHaveURL(/\/quality-gate\/knowledge\/new$/);
  await main(page).getByRole("combobox", { name: /^Kind/ }).click();
  await page.getByRole("option", { name: "Client standard" }).click();
  await main(page).getByLabel("Client", { exact: true }).fill("Demo Homes (fictional)");
  await main(page).getByLabel("Region", { exact: true }).fill("VIC");
  await main(page).getByLabel(/^Title/).fill("Window schedule on every floor plan");
  await main(page).getByLabel(/^Text/).fill("Demo Homes (fictional) wants the window schedule on each floor plan sheet, not only on the elevations.");
  await main(page).getByLabel(/^Source/).fill("Demo Homes drafting standard (fictional), section 4");
  await main(page).getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/quality-gate\/knowledge\/[0-9a-f]{32}$/);
  const entryUrl = new URL(page.url()).pathname;
  await expect(main(page).getByRole("heading", { name: "Window schedule on every floor plan" })).toBeVisible();
  await expect(main(page).getByRole("status").filter({ hasText: "Not sent to the AI" })).toBeVisible();
  // Writing is not reviewing: a manager has no review button, and the engine refuses the call.
  await expect(main(page).getByRole("button", { name: "Mark reviewed" })).toHaveCount(0);
  const id = entryUrl.split("/").pop()!;
  expect((await page.request.post(`/api/quality-gate/kb/${id}/review`, { data: { expected_version: 1 } })).status()).toBe(403);

  await switchUser(page, "qa@rcn.test");
  await page.goto(entryUrl);
  await main(page).getByRole("button", { name: "Mark reviewed" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName("Mark version 1 reviewed");
  await dialog.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(dialog).toBeHidden();
  await expect(main(page).getByRole("status").filter({ hasText: "Sent to the AI as reference only" })).toBeVisible();

  // Editing a reviewed entry sends it back to draft as version 2; its editor cannot review it.
  await main(page).getByRole("button", { name: "Edit" }).click();
  await expect(main(page).getByText("Saving sends it back to draft")).toBeVisible();
  await main(page).getByLabel(/^Text/).fill("Demo Homes (fictional) wants the window schedule on each floor plan sheet and on the elevations.");
  await main(page).getByRole("button", { name: "Save as a new version" }).click();
  await expect(main(page).getByRole("status").filter({ hasText: "Not sent to the AI" })).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Mark reviewed" })).toBeDisabled();
  await expect(main(page).getByText("You made the last edit, so someone else must review it.")).toBeVisible();
  const refused = await page.request.post(`/api/quality-gate/kb/${id}/review`, { data: { expected_version: 2 } });
  expect(refused.status()).toBe(409);
  // A page opened before the edit is stale.
  expect((await page.request.put(`/api/quality-gate/kb/${id}`, {
    data: { kind: "CLIENT_STANDARD", title: "Old title", body: "Old text here.", source: "Old source", expected_version: 1 },
  })).status()).toBe(409);
  const history = main(page).getByRole("list", { name: "Entry history" });
  await expect(history.getByRole("listitem")).toHaveCount(3);
  await expect(main(page)).not.toHaveText(/\bcompliant\b/i);

  for (const [w, h] of [[1440, 1000], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/knowledge-entry-${w}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("a REVIEW check and a Team Leader return become draft historical errors with no person's name", async ({ page }) => {
  await insertReturnedRound();
  const roundUrl = `/quality-gate/rounds/${ROUND_ID}`;

  // Without qg.kb.edit there is nothing to add.
  await signInAs(page, "drafter@rcn.test");
  await page.goto(roundUrl);
  await page.getByRole("tab", { name: /Quality check/ }).click();
  await expect(main(page).getByText(CHECK_TITLE).first()).toBeVisible();
  await expect(main(page).getByRole("button", { name: /^Add to knowledge base/ })).toHaveCount(0);
  expect((await page.request.post(`/api/quality-gate/rounds/${ROUND_ID}/kb-from-check`, { data: { check_id: CHECK_ID } })).status()).toBe(403);

  await switchUser(page, "manager@rcn.test");
  await page.goto(roundUrl);
  await page.getByRole("tab", { name: /Quality check/ }).click();
  await main(page).getByRole("button", { name: `Add to knowledge base: ${CHECK_TITLE}` }).click();
  await page.waitForURL(/\/quality-gate\/knowledge\/[0-9a-f]{32}$/);
  await expect(main(page).getByRole("heading", { name: `A1-0002-26 R9: ${CHECK_TITLE}` })).toBeVisible();
  const entry = main(page).getByRole("region", { name: "Entry" });
  await expect(entry).toContainText("Job: A1-0002-26 R9");
  await expect(entry).toContainText("Cause: The revised sheet shows W02 at 1500 mm");
  await expect(entry).toContainText("Historical error");
  await expect(entry).toContainText("Demo Homes (fictional)");
  await expect(main(page).getByRole("status").filter({ hasText: "Not sent to the AI" })).toBeVisible();
  expect(await textOf(page)).not.toMatch(NAMES);

  await page.goto(roundUrl);
  await page.getByRole("tab", { name: /Sign-off/ }).click();
  const returns = main(page).getByRole("region", { name: "Returns" });
  await returns.getByRole("button", { name: "Add to knowledge base: Team Leader return" }).click();
  await page.waitForURL(/\/quality-gate\/knowledge\/[0-9a-f]{32}$/);
  const fromReturn = main(page).getByRole("region", { name: "Entry" });
  await expect(fromReturn).toContainText("Returned by: Team Leader");
  await expect(fromReturn).toContainText("Cause: [name removed] here: the W02 tag is missing on sheet A2, please check with [name removed].");
  expect(await textOf(page)).not.toMatch(NAMES);

  await page.goto("/quality-gate/knowledge");
  await expect(main(page).getByRole("list", { name: "Knowledge entries" }).getByRole("listitem")).toHaveCount(3);
});
