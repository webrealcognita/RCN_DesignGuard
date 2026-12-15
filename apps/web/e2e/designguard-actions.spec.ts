import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { assessedVic, trackFirstFail, VARIANTS } from "./dgData";
import { signInAs } from "./helpers";

const SHOTS = "test-results/screens/task-4-5";
const BOARD = "/designguard/actions";

test("reviewer creates an action from a FAIL finding, moves it to Sign-off and Closed and is recorded as the sign-off", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await assessedVic(page);
  const { id } = await trackFirstFail(page, "Drafting team");

  await page.goto(BOARD);
  const main = page.getByRole("main");
  const card = main.locator(`article[data-action-id="${id}"]`);
  await expect(main.getByRole("region", { name: /^Open, \d+$/ }).locator(`article[data-action-id="${id}"]`)).toBeVisible();
  await expect(card.getByRole("link", { name: "A1-0002-26" })).toHaveAttribute("href", "/jobs/A1-0002-26/designguard?step=results");

  await card.getByRole("combobox", { name: /^Stage for / }).click();
  await page.getByRole("option", { name: "Sign-off" }).click();
  await expect(main.getByRole("region", { name: /^Sign-off, \d+$/ }).locator(`article[data-action-id="${id}"]`)).toBeVisible();

  await card.getByRole("combobox", { name: /^Stage for / }).click();
  await page.getByRole("option", { name: "Closed" }).click();
  await expect(main.getByRole("region", { name: /^Closed, \d+$/ }).locator(`article[data-action-id="${id}"]`)).toBeVisible();
  await expect(card.getByText("Signed off by Riley Reviewer (training)")).toBeVisible();
  await expect(page.getByText(/compliant/i)).toHaveCount(0);

  // The owner is edited in place and saved when the field loses focus.
  const other = await trackFirstFail(page, "Design manager");
  await page.goto(BOARD);
  const c2 = main.locator(`article[data-action-id="${other.id}"]`);
  await c2.getByLabel("Owner").fill("Reviewer");
  await c2.getByLabel("Owner").blur();
  await expect(page.getByRole("status").filter({ hasText: "Owner saved" })).toBeVisible();
  await page.reload();
  await expect(main.locator(`article[data-action-id="${other.id}"]`).getByLabel("Owner")).toHaveValue("Reviewer");
});

test("a job's Results step links to the board and a tracked finding links there too", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await assessedVic(page);
  await trackFirstFail(page, "Drafting team");
  await page.goto("/jobs/A1-0002-26/designguard?step=results");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "View Actions board" })).toBeVisible();
  await main.getByRole("link", { name: "Tracked on Actions board" }).first().click();
  await expect(page).toHaveURL(BOARD);
});

test("drafter is not offered Closed, and a forced Closed request is refused with the engine message", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await assessedVic(page);
  const { id } = await trackFirstFail(page, "Drafting team");
  await page.context().clearCookies();
  await signInAs(page, "drafter@rcn.test");
  await page.goto(BOARD);
  const main = page.getByRole("main");
  const card = main.locator(`article[data-action-id="${id}"]`);
  await card.getByRole("combobox", { name: /^Stage for / }).click();
  await expect(page.getByRole("option", { name: "Open" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Closed" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const list = await (await page.request.get("/api/designguard/actions")).json();
  const mine = list.find((a: { id: string }) => a.id === id);
  const forced = await page.request.put(`/api/designguard/projects/${mine.project_id}/actions/${id}`, {
    data: { status: "Closed", owner: "", due: "", note: "", signed_off_by: "" },
  });
  expect(forced.status()).toBe(403);
  expect(typeof (await forced.json()).error).toBe("string");
});

test("intake coordinator has no access to the actions board", async ({ page }) => {
  await signInAs(page, "intake@rcn.test");
  await page.goto(BOARD);
  await expect(page.getByText("You don't have access to this page.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "DesignGuard sections" })).toHaveCount(0);
});

for (const v of VARIANTS) {
  test.describe(`task-4 screenshots ${v.name}`, () => {
    test.use({ viewport: v.viewport, colorScheme: v.colorScheme, reducedMotion: "reduce" });
    test(`actions board (${v.name})`, async ({ page }) => {
      fs.mkdirSync(SHOTS, { recursive: true });
      await signInAs(page, "reviewer@rcn.test");
      await assessedVic(page);
      await trackFirstFail(page, "Drafting team");
      await page.goto(BOARD);
      await expect(page.getByRole("article").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: `${SHOTS}/actions-${v.name}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  });
}
