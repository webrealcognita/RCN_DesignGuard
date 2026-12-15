import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("estimator starts a training estimate from the job, sees its BOQ and cannot approve it", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto("/jobs/A1-0001-26");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: "Start estimate" }).click();
  await expect(page).toHaveURL(/\/estimating\?job=A1-0001-26/);

  await page.locator("#new-training").click();
  await page.getByRole("option", { name: /Training example/ }).click();
  await main.getByRole("button", { name: "Start estimate" }).click();
  await expect(page).toHaveURL(/\/estimating\/[0-9a-f]{32}$/);

  // The pilot's training figures: direct cost 260,556.50.
  await expect(main.getByText("$260,557").first()).toBeVisible();
  await main.getByRole("tab", { name: /Bill of quantities/ }).click();
  await expect(main.getByRole("link", { name: "Export CSV" })).toBeVisible();
  await main.getByRole("tab", { name: /Check & approve/ }).click();
  await expect(main.getByText("Training examples can never be approved.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Approve estimate" })).toBeDisabled();

  await page.goto("/jobs/A1-0001-26");
  await expect(main.getByRole("link", { name: "Master estimate" })).toBeVisible();
});

test("concept estimate compares the training options", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto("/rapid-estimate");
  const main = page.getByRole("main");
  await page.locator("#new-training").click();
  await page.getByRole("option", { name: /Training example/ }).click();
  await main.getByRole("button", { name: "Start concept estimate" }).click();
  await expect(page).toHaveURL(/\/rapid-estimate\/[0-9a-f]{32}$/);
  await expect(main.getByRole("button", { name: "Premium facade", exact: true })).toBeVisible();
  // The pilot's base option sells at 458,126.34.
  await expect(main.getByText("$458,126").first()).toBeVisible();
});

test("drafter has no access to AI Estimating", async ({ page }) => {
  await signInAs(page, "drafter@rcn.test");
  await page.goto("/estimating");
  await expect(page.getByText("You don't have access to this page.")).toBeVisible();
  expect((await page.request.get("/api/estimating/estimates")).status()).toBe(403);
});

test("a concept option from a job starts the measured estimate's suggestions", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto("/rapid-estimate?job=A1-0001-26");
  const main = page.getByRole("main");
  await page.locator("#new-training").click();
  await page.getByRole("option", { name: /Training example/ }).click();
  await main.getByRole("button", { name: "Start concept estimate" }).click();
  await expect(page).toHaveURL(/\/rapid-estimate\/[0-9a-f]{32}$/);

  await main.getByRole("button", { name: "Start the measured estimate" }).click();
  await expect(page).toHaveURL(/\/estimating\/[0-9a-f]{32}\?tab=suggestions$/);
  await expect(main.getByText("Concept estimate").first()).toBeVisible();
  await expect(main.getByText(/Concept estimate '.+' v\d+, option/).first()).toBeVisible();
});
