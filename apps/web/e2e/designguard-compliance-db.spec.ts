import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

// Rule versions live in the shared engine DB; start from none so other specs' edits do not leak in.
test.beforeAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

// The rules added here would otherwise apply to the VIC jobs of the specs that run after this one.
test.afterAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

const SHOTS ="test-results/screens/compliance-db";
const stamp = Date.now().toString(36);
const RULE_A = `E2E-ADD-${stamp.toUpperCase()}`;
const RULE_B = `E2E-STALE-${stamp.toUpperCase()}`;
const OLD_TITLE = `E2E Old Edition ${stamp}`;
const NEW_TITLE = `E2E New Edition ${stamp}`;
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const pickOption = async (page: Page, combo: RegExp, option: RegExp | string) => {
  await page.getByRole("main").getByRole("combobox", { name: combo }).click();
  await page.getByRole("option", { name: option }).first().click();
};

/** Fill the New rule form on the library page and save; lands on the new rule's page. */
async function addRule(page: Page, id: string, source: RegExp) {
  const main = page.getByRole("main");
  await page.goto("/designguard/rules");
  await main.getByRole("button", { name: "New rule" }).click();
  await pickOption(page, /^Library/, /Victoria/);
  await main.getByLabel("Rule ID").fill(id.toLowerCase());
  await main.getByLabel("Title", { exact: true }).fill(`Test minimum front setback ${id}`);
  await main.getByLabel("Clause", { exact: true }).fill("Test clause 1.2");
  await pickOption(page, /^Source/, source);
  await pickOption(page, /^Measurement checked/, /Front setback/);
  await main.getByLabel("Limit value").fill("5");
  await pickOption(page, /^Type/, /Minimum/);
  await main.getByLabel("Corrective action").fill("Move the building back.");
}

test("a drafter adds a rule, a second user validates it, then re-verifies it", async ({ browser }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(SHOTS, { recursive: true });

  const dctx = await browser.newContext();
  const drafter = await dctx.newPage();
  await signInAs(drafter, "drafter@rcn.test");
  const dmain = drafter.getByRole("main");
  await drafter.goto("/designguard/rules");
  await dmain.getByRole("button", { name: "New rule" }).click();
  // Required fields are checked before anything is sent.
  await dmain.getByRole("button", { name: "Add rule" }).click();
  await expect(dmain.getByRole("alert").filter({ hasText: "The rule ID needs" })).toBeVisible();

  await pickOption(drafter, /^Library/, /Victoria/);
  await dmain.getByLabel("Rule ID").fill(RULE_A.toLowerCase());
  await dmain.getByLabel("Title", { exact: true }).fill("Test minimum front setback");
  await dmain.getByLabel("Clause", { exact: true }).fill("Test clause 1.2");
  await pickOption(drafter, /^Source/, /Neighbourhood character/);
  await pickOption(drafter, /^Measurement checked/, /Front setback/);
  await pickOption(drafter, /^Type/, /Minimum/);
  await dmain.getByLabel("Limit value").fill("5");
  await dmain.getByLabel("Corrective action").fill("Move the building back.");
  await dmain.getByRole("button", { name: "Add rule" }).click();
  await expect(dmain.getByRole("alert").filter({ hasText: "Say why you are adding this rule." })).toBeVisible();
  await dmain.getByLabel("Reason for adding").fill("Added from the e2e run.");
  await dmain.getByRole("button", { name: "Add rule" }).click();

  await expect(drafter).toHaveURL(new RegExp(`/designguard/rules/[^/]+/${RULE_A}$`), { timeout: 90_000 });
  const ruleUrl = new URL(drafter.url()).pathname;
  await expect(dmain.getByText("Open change: version 1")).toBeVisible();
  await expect(dmain.getByText("Draft", { exact: true }).first()).toBeVisible();
  await dmain.getByRole("button", { name: "Submit for validation" }).click();
  await expect(dmain.getByText("Awaiting validation").first()).toBeVisible();
  await expect(dmain.getByRole("button", { name: "Validate" })).toHaveCount(0);
  // The author cannot re-verify or validate: those need the validate permission.
  await expect(dmain.getByRole("button", { name: "Re-verify" })).toHaveCount(0);
  await dctx.close();

  const rctx = await browser.newContext();
  const reviewer = await rctx.newPage();
  await signInAs(reviewer, "reviewer@rcn.test");
  const rmain = reviewer.getByRole("main");
  await reviewer.goto(ruleUrl);
  await expect(rmain.getByText("Neighbourhood character").first()).toBeVisible(); // source panel
  await rmain.getByRole("button", { name: "Validate" }).click();
  await expect(rmain.getByText("Validated by Riley Reviewer (training)").first()).toBeVisible();
  await expect(rmain.getByText("Change pending")).toHaveCount(0);

  // Re-verify needs a note, then records the reviewer and the date.
  await expect(rmain.getByRole("button", { name: "Re-verify" })).toHaveCount(1);
  await rmain.getByRole("button", { name: "Re-verify" }).click();
  await expect(rmain.getByText("Say what you checked")).toBeVisible();
  await rmain.getByLabel("What you checked").fill("Compared with the current clause.");
  await rmain.getByRole("button", { name: "Re-verify" }).click();
  await expect(rmain.getByText(/Re-verified by Riley Reviewer \(training\)/)).toBeVisible();

  // The library shows the source, the edition and the last check.
  await reviewer.goto("/designguard/rules");
  const row = rmain.getByRole("row", { name: new RegExp(RULE_A) });
  await expect(row).toContainText("Neighbourhood character");
  await expect(row).toContainText("Validated");
  await expect(row).not.toContainText("Not verified");
  await expect(reviewer.getByText(/compliant/i)).toHaveCount(0);
  await rctx.close();
});

test("sources page: add, edit, then mark superseded makes a citing rule stale", async ({ browser }) => {
  test.setTimeout(240_000);
  const rctx = await browser.newContext();
  const reviewer = await rctx.newPage();
  await signInAs(reviewer, "reviewer@rcn.test");
  const rmain = reviewer.getByRole("main");
  const tabs = reviewer.getByRole("navigation", { name: "DesignGuard sections" });
  await reviewer.goto("/designguard/rules");
  await tabs.getByRole("link", { name: "Sources" }).click();
  await expect(reviewer).toHaveURL("/designguard/sources");
  await expect(tabs.getByRole("link", { name: "Sources" })).toHaveAttribute("aria-current", "page");
  await expect(rmain.getByRole("heading", { level: 1, name: "Source register" })).toBeVisible();
  await expect(rmain.getByRole("row", { name: /wa-rcodes-vol1-v3-2026-04-10/ })).toBeVisible();

  const add = async (title: string, edition: string) => {
    await rmain.getByRole("button", { name: "Add source" }).click();
    await rmain.getByLabel("Title", { exact: true }).fill(title);
    await rmain.getByLabel("Edition", { exact: true }).fill(edition);
    await rmain.getByLabel("Issuer", { exact: true }).fill("E2E Authority");
    await pickOption(reviewer, /^Jurisdiction/, "National");
    await rmain.getByLabel("ID", { exact: true }).fill(slug(title));
    await rmain.getByRole("button", { name: "Add source" }).last().click();
    await expect(rmain.getByRole("row", { name: new RegExp(slug(title)) })).toBeVisible();
  };
  await add(OLD_TITLE, "2025 edition");
  await add(NEW_TITLE, "2026 edition");

  // A bad link is refused before anything is sent; a good edit is saved.
  const oldRow = () => rmain.getByRole("row", { name: new RegExp(slug(OLD_TITLE)) });
  await oldRow().getByRole("button", { name: `Edit ${slug(OLD_TITLE)}` }).click();
  await rmain.getByLabel("Link").fill("ftp://nope");
  await rmain.getByRole("button", { name: "Save source" }).click();
  await expect(rmain.getByRole("alert").filter({ hasText: "must start with http" })).toBeVisible();
  await rmain.getByLabel("Edition", { exact: true }).fill("2025 edition (amended)");
  await rmain.getByLabel("Link").fill("https://example.test/old");
  await rmain.getByRole("button", { name: "Save source" }).click();
  await expect(oldRow()).toContainText("2025 edition (amended)");
  await expect(oldRow().getByRole("link", { name: "Open the document" })).toHaveAttribute("href", "https://example.test/old");

  await oldRow().getByRole("button", { name: `Mark ${slug(OLD_TITLE)} checked` }).click();
  await expect(oldRow()).toContainText("Checked");

  // A drafter adds a rule citing the old source; the reviewer validates it.
  const dctx = await browser.newContext();
  const drafter = await dctx.newPage();
  await signInAs(drafter, "drafter@rcn.test");
  await addRule(drafter, RULE_B, new RegExp(OLD_TITLE));
  await drafter.getByRole("main").getByLabel("Reason for adding").fill("Rule for the stale check.");
  await drafter.getByRole("main").getByRole("button", { name: "Add rule" }).click();
  await expect(drafter).toHaveURL(new RegExp(`/designguard/rules/[^/]+/${RULE_B}$`), { timeout: 90_000 });
  const ruleUrl = new URL(drafter.url()).pathname;
  await drafter.getByRole("main").getByRole("button", { name: "Submit for validation" }).click();
  await expect(drafter.getByRole("main").getByText("Awaiting validation").first()).toBeVisible();
  // The drafter has no validate permission, so the source cannot be superseded by them.
  await drafter.goto("/designguard/sources");
  await expect(drafter.getByRole("main").getByRole("button", { name: /superseded$/ })).toHaveCount(0);
  await dctx.close();

  await reviewer.goto(ruleUrl);
  await rmain.getByRole("button", { name: "Validate" }).click();
  await expect(rmain.getByText("Validated by Riley Reviewer (training)").first()).toBeVisible();
  await expect(rmain.getByText("Stale", { exact: true })).toHaveCount(0);

  // A cited source's edition cannot be edited in place; the refusal is shown.
  await reviewer.goto("/designguard/sources");
  await oldRow().getByRole("button", { name: `Edit ${slug(OLD_TITLE)}` }).click();
  await rmain.getByLabel("Edition", { exact: true }).fill("2025 edition (quietly changed)");
  await rmain.getByRole("button", { name: "Save source" }).click();
  await expect(rmain.getByRole("alert").filter({ hasText: "Add the new edition as a new source and mark this one superseded" })).toBeVisible();
  await rmain.getByRole("button", { name: "Cancel" }).click();
  await expect(oldRow()).toContainText("2025 edition (amended)");

  // Supersede the old source: needs a replacement and a reason.
  await reviewer.goto("/designguard/sources");
  await oldRow().getByRole("button", { name: `Mark ${slug(OLD_TITLE)} superseded` }).click();
  const dialog = reviewer.getByRole("dialog");
  await dialog.getByRole("button", { name: "Mark as superseded" }).click();
  await expect(dialog.getByText("Choose the source that replaces this one.")).toBeVisible();
  await dialog.getByRole("combobox", { name: /^Replaced by/ }).click();
  await reviewer.getByRole("option", { name: new RegExp(NEW_TITLE) }).click();
  await dialog.getByLabel("Reason").fill("Replaced by the 2026 edition.");
  await dialog.getByRole("button", { name: "Mark as superseded" }).click();
  await expect(oldRow()).toContainText("Superseded");
  await expect(oldRow()).toContainText(`Replaced by ${NEW_TITLE}`);
  await expect(oldRow().getByRole("button", { name: /superseded$/ })).toHaveCount(0);

  // The citing rule is now stale, on its page and in the library.
  await reviewer.goto(ruleUrl);
  await expect(rmain.getByText("Stale", { exact: true }).first()).toBeVisible();
  await expect(rmain.getByText(/treated as a draft until it is re-verified/)).toBeVisible();
  await expect(rmain.getByText(/was replaced by/).first()).toBeVisible();
  await reviewer.goto("/designguard/rules");
  await rmain.getByRole("button", { name: /^Stale \d+$/ }).click();
  const staleRow = rmain.getByRole("row", { name: new RegExp(RULE_B) });
  await expect(staleRow).toContainText("Stale");
  await expect(staleRow).toContainText("Source replaced");
  await expect(reviewer.getByText(/compliant/i)).toHaveCount(0);
  await rctx.close();
});

test("job details save the building class and type and show them in the summary", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs/A1-0002-26/designguard");
  const main = page.getByRole("main");
  await pickOption(page, /^Building class/, "Class 1a");
  await pickOption(page, /^Building type/, "Single dwelling");
  await main.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText(/^Details saved\./)).toBeVisible();
  const summary = main.getByLabel("Assessment summary");
  await expect(summary.getByText("Class 1a")).toBeVisible();
  await expect(summary.getByText("Single dwelling")).toBeVisible();
  // Saved values come back after a reload; the engine took them (no 422).
  await page.goto("/jobs/A1-0002-26/designguard?step=details");
  await expect(main.getByRole("combobox", { name: /^Building class/ })).toContainText("Class 1a");
  await expect(main.getByRole("combobox", { name: /^Building type/ })).toContainText("Single dwelling");
});

test("compliance database pages fit at 375, 768, 1024 and 1440", async ({ page }) => {
  test.setTimeout(150_000);
  fs.mkdirSync(SHOTS, { recursive: true });
  await signInAs(page, "reviewer@rcn.test");
  const urls: [string, string][] = [
    ["rules", "/designguard/rules"], ["sources", "/designguard/sources"], ["rule", "/designguard/rules/VIC/VIC-A5"],
    ["details", "/jobs/A1-0002-26/designguard"], ["state-guides", "/designguard/state-guides"], ["state-guide", "/designguard/state-guides/WA"],
  ];
  for (const w of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const [name, url] of urls) {
      await page.goto(url);
      await expect(page.getByRole("main")).toBeVisible();
      await expect(page.getByRole("navigation", { name: "DesignGuard sections" }).or(page.getByRole("main")).first()).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/${name}-${w}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} at ${w}`).toBe(true);
    }
  }
  // The seven section tabs all show their full label on a phone.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/designguard/sources");
  const tabs = page.getByRole("navigation", { name: "DesignGuard sections" });
  for (const label of ["Overview", "Actions", "Rule library", "Sources", "Accuracy", "Compliance guides", "State guides"]) {
    const link = tabs.getByRole("link", { name: label, exact: true });
    await expect(link).toBeVisible();
    expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${label} tab is not cut off`).toBe(true);
  }
});
