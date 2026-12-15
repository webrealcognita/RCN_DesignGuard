import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./helpers";

const GENERATED = /\/jobs\/A1-\d{4}-\d{2}$/;

async function fill(page: Page, title: string) {
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Customer name").fill("E2E Customer");
  await page.getByLabel("Address").fill("9 Example St");
  await page.getByLabel("Suburb").fill("Demoville");
  await page.getByLabel("Postcode").fill("3000");
  await page.getByRole("button", { name: "Create job" }).click();
}

test("reviewer creates a job without typing a job number and lands on its page", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs");
  await page.getByRole("button", { name: "New job" }).click();
  await expect(page.getByLabel("Job number")).toHaveCount(0);
  await fill(page, "E2E new house");
  await expect(page).toHaveURL(GENERATED);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("E2E new house");
});

test("reviewer deletes a job after confirming", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs");
  await page.getByRole("button", { name: "New job" }).click();
  await fill(page, "E2E job to delete");
  await expect(page).toHaveURL(GENERATED);
  const ref = page.url().split("/").pop()!;
  await page.getByRole("button", { name: "Delete job" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(ref);
  await dialog.getByRole("button", { name: "Delete job" }).click();
  await expect(page).toHaveURL("/jobs");
  await expect(page.getByRole("main").getByText(ref)).toHaveCount(0);
});

test("drafter sees no Delete job button", async ({ page }) => {
  await signInAs(page, "drafter@rcn.test");
  await page.goto("/jobs/A1-0001-26");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete job" })).toHaveCount(0);
});

test("estimator does not see the New job button", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { name: "Jobs", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "New job" })).toHaveCount(0);
});
