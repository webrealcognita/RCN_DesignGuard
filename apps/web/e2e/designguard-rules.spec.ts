import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

// Rule versions live in the shared engine DB; start from none so other specs' edits do not leak in.
test.beforeAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

const SHOTS = "test-results/screens/governance";
const RULE_URL = "/designguard/rules/sample-city-council/SCC-H-01";

test("drafter proposes a value change, reviewer validates it, library shows the new value", async ({ browser }) => {
  test.setTimeout(150_000);
  fs.mkdirSync(SHOTS, { recursive: true });

  // Drafter proposes and submits.
  const dctx = await browser.newContext();
  const drafter = await dctx.newPage();
  await signInAs(drafter, "drafter@rcn.test");
  await drafter.goto(RULE_URL);
  const dmain = drafter.getByRole("main");
  await expect(dmain.getByText("SCC-H-01", { exact: true })).toBeVisible();
  await dmain.getByLabel("Value", { exact: true }).fill("8.5");
  await dmain.getByRole("button", { name: "Save change" }).click();
  await expect(dmain.getByText("Say why you are making this change.")).toBeVisible();
  await dmain.getByLabel("Reason for change").fill("Council confirmed a lower height limit.");
  await dmain.getByRole("button", { name: "Save change" }).click();
  await expect(dmain.getByText("Open change: version 1")).toBeVisible();
  await expect(dmain.getByText("value: 9 → 8.5").first()).toBeVisible();

  // Setting the open value back to the rule's own value must be saved, not dropped.
  await dmain.getByLabel("Value", { exact: true }).fill("9");
  await dmain.getByLabel("Reason for change").fill("Checked again, the original limit stands.");
  await dmain.getByRole("button", { name: "Save change" }).click();
  await expect(dmain.getByText("value: 9 → 9").first()).toBeVisible();
  await dmain.getByLabel("Value", { exact: true }).fill("8.5");
  await dmain.getByLabel("Reason for change").fill("Council confirmed a lower height limit, again.");
  await dmain.getByRole("button", { name: "Save change" }).click();
  await expect(dmain.getByText("value: 9 → 8.5").first()).toBeVisible();
  await dmain.getByRole("button", { name: "Submit for validation" }).click();
  await expect(dmain.getByText("Awaiting validation").first()).toBeVisible();
  await expect(dmain.getByRole("button", { name: "Validate" })).toHaveCount(0);
  await dctx.close();

  // Reviewer sees it as a pending change in the library, then validates.
  const rctx = await browser.newContext();
  const reviewer = await rctx.newPage();
  await signInAs(reviewer, "reviewer@rcn.test");
  await reviewer.goto("/designguard/rules");
  const rmain = reviewer.getByRole("main");
  await rmain.getByRole("button", { name: /^Open change \d+$/ }).click();
  const pendingRow = rmain.getByRole("row", { name: /SCC-H-01/ });
  await expect(pendingRow).toContainText("Change pending");
  await pendingRow.getByRole("link", { name: /Maximum building height/ }).click();
  await expect(reviewer).toHaveURL(new RegExp(`${RULE_URL}$`));
  await expect(rmain.getByRole("button", { name: "Validate" })).toBeVisible();
  await rmain.getByRole("button", { name: "Send back" }).click();
  await expect(rmain.getByText("Write a note before sending the change back.")).toBeVisible();
  await rmain.getByRole("button", { name: "Validate" }).click();

  await expect(rmain.getByText("Validated by Riley Reviewer (training)").first()).toBeVisible();
  await expect(rmain.getByText("value: 9 → 8.5").first()).toBeVisible();
  await expect(rmain.getByText("Change pending")).toHaveCount(0);
  for (const [w, h] of [[1870, 1000], [1440, 1000], [1024, 900], [390, 844]]) {
    await reviewer.setViewportSize({ width: w, height: h });
    await reviewer.screenshot({ path: `${SHOTS}/rule-page-${w}.png`, fullPage: true });
    expect(await reviewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  await reviewer.setViewportSize({ width: 1440, height: 1000 });
  await reviewer.goto("/designguard/rules");
  const row = rmain.getByRole("row", { name: /SCC-H-01/ });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("Change pending");
  await rctx.close();
});

test("a second validated edit keeps the first, and a reviewer cannot validate content edited after they opened it", async ({ browser }) => {
  test.setTimeout(150_000);
  const dctx = await browser.newContext();
  const drafter = await dctx.newPage();
  await signInAs(drafter, "drafter@rcn.test");
  await drafter.goto(RULE_URL);
  const dmain = drafter.getByRole("main");
  // The first test validated value 8.5; this edit is to the title only.
  await expect(dmain.getByLabel("Value", { exact: true })).toHaveValue("8.5");
  await dmain.getByLabel("Title", { exact: true }).fill("Maximum building height (reviewed)");
  await dmain.getByLabel("Reason for change").fill("Clearer title.");
  await dmain.getByRole("button", { name: "Save change" }).click();
  await expect(dmain.getByText("Open change: version 2")).toBeVisible();
  await dmain.getByRole("button", { name: "Submit for validation" }).click();
  await expect(dmain.getByText("Awaiting validation").first()).toBeVisible();

  // The reviewer opens it...
  const rctx = await browser.newContext();
  const reviewer = await rctx.newPage();
  await signInAs(reviewer, "reviewer@rcn.test");
  await reviewer.goto(RULE_URL);
  const rmain = reviewer.getByRole("main");
  await expect(rmain.getByRole("button", { name: "Validate" })).toBeVisible();

  // ...the drafter edits and re-submits while that page is open...
  await dmain.getByLabel("Title", { exact: true }).fill("Maximum building height (final)");
  await dmain.getByLabel("Reason for change").fill("Better wording.");
  await dmain.getByRole("button", { name: "Save change" }).click();
  await expect(dmain.getByRole("button", { name: "Submit for validation" })).toBeVisible();
  await dmain.getByRole("button", { name: "Submit for validation" }).click();
  await expect(dmain.getByText("Awaiting validation").first()).toBeVisible();
  await dctx.close();

  // ...so validating the page the reviewer saw is refused, and the reloaded page validates.
  await rmain.getByRole("button", { name: "Validate" }).click();
  await expect(rmain.getByRole("alert").filter({ hasText: "edited after you opened it" })).toBeVisible();
  await reviewer.reload();
  await rmain.getByRole("button", { name: "Validate" }).click();
  await expect(rmain.getByText("Change pending")).toHaveCount(0);
  await expect(rmain.getByText("(final)").first()).toBeVisible();
  await expect(rmain.getByLabel("Value", { exact: true })).toHaveValue("8.5"); // the first edit survives
  await expect(rmain.getByText("value: none")).toHaveCount(0);
  await expect(rmain.getByText("value: 9 → 8.5").first()).toBeVisible();
  await rctx.close();
});

test("validating an edit to a draft-library rule warns that it validates the whole rule", async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signInAs(page, "drafter@rcn.test");
  await page.goto("/designguard/rules/VIC/VIC-A5");
  const main = page.getByRole("main");
  await main.getByLabel("Value", { exact: true }).fill("55");
  await main.getByLabel("Reason for change").fill("Schedule allows 55%.");
  await main.getByRole("button", { name: "Save change" }).click();
  await expect(main.getByText("Open change: version 1")).toBeVisible();
  await expect(main.getByText("Validating this change also validates the whole rule: it will be able to raise FAIL.")).toBeVisible();
  await ctx.close();
});
