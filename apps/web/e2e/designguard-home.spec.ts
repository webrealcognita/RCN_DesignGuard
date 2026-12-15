import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { assessedVic, trackFirstFail, VARIANTS, VIC } from "./dgData";
import { signInAs } from "./helpers";

const SHOTS = "test-results/screens/task-4-5";

test("home lists the assessed job with its outcome and a FAIL total above zero", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await assessedVic(page);
  await trackFirstFail(page, "Drafting team");
  await page.goto("/designguard");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Compliance overview" })).toBeVisible();

  const totals = await main.getByRole("region", { name: "Totals" }).innerText();
  const n = Number(totals.match(/FAIL\s+(\d+)\s+Breaches of validated rules/)?.[1]);
  expect(n).toBeGreaterThan(0);

  const row = main.getByRole("row", { name: new RegExp(VIC) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/Action required|Review required|No breaches found/);
  await expect(main.getByText("How findings are graded")).toBeVisible();
  await expect(main.getByText("AI-assisted guideline reading — next stage, needs the AI gateway")).toBeVisible();
  await expect(page.getByText(/\bcompliant\b/i)).toHaveCount(0);

  // Segments filter the table.
  await main.getByRole("button", { name: /^No breaches found \d+$/ }).click();
  await expect(main.getByRole("row", { name: new RegExp(VIC) })).toHaveCount(0);
  await main.getByRole("button", { name: /^With issues \d+$/ }).click();
  await expect(main.getByRole("row", { name: new RegExp(VIC) })).toBeVisible();
  await row.getByRole("link", { name: VIC }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${VIC}/designguard`));
});

test("rule library Draft segment shows only draft rows; Validated only validated", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard/rules");
  const main = page.getByRole("main");
  await expect(main.getByText("Draft rules can only raise REVIEW, never FAIL.")).toBeVisible();
  const rows = main.getByRole("region", { name: "Rules" }).locator("tbody tr");
  await expect(rows.first()).toBeVisible();

  await main.getByRole("button", { name: /^Draft \d+$/ }).click();
  const draft = await rows.count();
  expect(draft).toBeGreaterThan(0);
  expect(await main.locator('tbody tr[data-status="validated"]').count()).toBe(0);
  expect(await main.locator('tbody tr[data-status="draft"]').count()).toBe(draft);

  await main.getByRole("button", { name: /^Validated \d+$/ }).click();
  expect(await main.locator('tbody tr[data-status="draft"]').count()).toBe(0);

  await main.getByRole("button", { name: /^All \d+$/ }).click();
  await main.getByRole("combobox", { name: "Layer" }).click();
  await page.getByRole("option", { name: "State", exact: true }).click();
  expect(await main.locator("tbody tr").count()).toBeGreaterThan(0);
});

test("section tabs navigate between overview, actions and rule library", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard");
  const tabs = page.getByRole("navigation", { name: "DesignGuard sections" });
  await expect(tabs.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Actions" }).click();
  await expect(page).toHaveURL("/designguard/actions");
  await expect(tabs.getByRole("link", { name: "Actions" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Rule library" }).click();
  await expect(page).toHaveURL("/designguard/rules");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Rule library" })).toBeVisible();
  await tabs.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL("/designguard");
});

test("intake coordinator cannot open the overview or the rule library", async ({ page }) => {
  await signInAs(page, "intake@rcn.test");
  for (const url of ["/designguard", "/designguard/rules"]) {
    await page.goto(url);
    await expect(page.getByText("You don't have access to this page.")).toBeVisible();
  }
});

test("drafting team sees only its tabs and cannot open the rule library, sources or accuracy", async ({ page }) => {
  await signInAs(page, "drafting@rcn.test");
  await page.goto("/designguard");
  const tabs = page.getByRole("navigation", { name: "DesignGuard sections" });
  await expect(tabs.getByRole("link")).toHaveText(["Overview", "Actions", "Compliance guides", "State guides"]);
  for (const url of ["/designguard/rules", "/designguard/sources", "/designguard/accuracy"]) {
    await page.goto(url);
    await expect(page.getByText("You don't have access to this page.")).toBeVisible();
  }
});

for (const v of VARIANTS) {
  test.describe(`task-5 screenshots ${v.name}`, () => {
    test.use({ viewport: v.viewport, colorScheme: v.colorScheme, reducedMotion: "reduce" });
    test(`home and rule library (${v.name})`, async ({ page }) => {
      fs.mkdirSync(SHOTS, { recursive: true });
      await signInAs(page, "reviewer@rcn.test");
      await assessedVic(page);
      for (const [name, url] of [["home", "/designguard"], ["rules", "/designguard/rules"]] as const) {
        await page.goto(url);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${SHOTS}/${name}-${v.name}.png`, fullPage: true });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name} overflow`).toBeLessThanOrEqual(0);
      }
    });
  });
}
