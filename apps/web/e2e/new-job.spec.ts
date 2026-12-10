import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./helpers";

async function fill(page: Page, ref: string, title: string) {
  await page.getByLabel("Job number").fill(ref);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Customer name").fill("E2E Customer");
  await page.getByLabel("Address").fill("9 Example St");
  await page.getByLabel("Suburb").fill("Demoville");
  await page.getByLabel("Postcode").fill("3000");
  await page.getByRole("button", { name: "Create job" }).click();
}

test("reviewer creates a job and lands on its page", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs");
  await page.getByRole("button", { name: "New job" }).click();
  await fill(page, "Z8-0042-26", "E2E new house");
  await expect(page).toHaveURL("/jobs/Z8-0042-26");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("E2E new house");
});

test("a taken job number shows the error and stays on the form", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs");
  await page.getByRole("button", { name: "New job" }).click();
  await fill(page, "A1-0001-26", "Dup");
  await expect(page.getByRole("alert").filter({ hasText: "already in use" })).toBeVisible();
});

test("estimator does not see the New job button", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { name: "Jobs", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "New job" })).toHaveCount(0);
});
