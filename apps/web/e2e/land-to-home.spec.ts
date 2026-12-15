import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("training lot: designs matched, one chosen, plan checked, concept estimate started", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto("/land-to-home");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Try the training example" }).click();
  await expect(page).toHaveURL(/\/land-to-home\/[0-9a-f]{32}$/);
  await expect(main.getByText(/Training example: a fictional lot/)).toBeVisible();

  await main.getByRole("tab", { name: "Designs" }).click();
  await main.getByRole("button", { name: "Match designs" }).click();
  // The V4 prototype's demonstration lot: four of the five fictional designs fit.
  await expect(main.getByText(/4 of 5 designs fit the supplied limits/)).toBeVisible();
  await main.getByRole("button", { name: "Choose" }).first().click();
  await expect(main.getByText("Chosen", { exact: true })).toBeVisible();

  await main.getByRole("tab", { name: "Floor plan" }).click();
  await main.getByRole("button", { name: "Check the plan" }).click();
  await expect(main.getByText(/Review required/).first()).toBeVisible();
  await expect(main.getByText(/compliant/i)).toHaveCount(0);

  await main.getByRole("tab", { name: "Report & next steps" }).click();
  const href = await main.getByRole("link", { name: "Feasibility report (PDF)" }).getAttribute("href");
  const pdf = await page.request.get(href ?? "");
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  await expect(main.getByText("Training examples stay off jobs.")).toBeVisible();
  await main.getByRole("button", { name: "Start a concept estimate" }).click();
  await expect(page).toHaveURL(/\/rapid-estimate\/[0-9a-f]{32}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("concept");
});

test("a product range is reviewed by someone other than its editor", async ({ page }) => {
  await signInAs(page, "manager@rcn.test");
  await page.goto("/land-to-home/ranges");
  const main = page.getByRole("main");
  await main.locator("#range-name").fill("E2E builder range");
  await main.getByRole("button", { name: "Start range" }).click();
  await expect(page).toHaveURL(/\/land-to-home\/ranges\/[0-9a-f]{32}$/);
  await main.getByRole("button", { name: "Add a design" }).click();
  const cells: [string, string][] = [
    ["Design", "E2E 160"], ["Width (m)", "10"], ["Depth (m)", "18"], ["Area (m²)", "160"], ["Beds", "3"],
    ["Storeys", "1"], ["Height (m)", "4.5"], ["Base price ($)", "250000"],
  ];
  for (const [label, value] of cells) await main.getByLabel(`Design 1 ${label}`, { exact: true }).fill(value);
  await main.getByRole("button", { name: "Save range" }).click();
  await expect(main.getByText("Draft · v2")).toBeVisible();
  await expect(main.getByRole("button", { name: "Mark reviewed" })).toBeDisabled();
  const url = page.url();

  await page.context().clearCookies();
  await signInAs(page, "qa@rcn.test");
  await page.goto(url);
  await main.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(main.getByText(/Reviewed · v2/)).toBeVisible();
});

test("a lot assessment becomes a job", async ({ page }) => {
  await signInAs(page, "manager@rcn.test");
  await page.goto("/land-to-home");
  const main = page.getByRole("main");
  await main.locator("#new-title").fill("Lot 7 Sample Road (e2e)");
  await main.getByRole("button", { name: "Start assessment" }).click();
  await expect(page).toHaveURL(/\/land-to-home\/[0-9a-f]{32}$/);

  await main.getByRole("tab", { name: "Report & next steps" }).click();
  await main.locator("#job-customer").fill("E2E Buyer");
  await main.locator("#job-address").fill("7 Sample Road");
  await main.locator("#job-suburb").fill("Sampleville");
  await page.locator("#job-state").click();
  await page.getByRole("option", { name: "VIC", exact: true }).click();
  await main.locator("#job-postcode").fill("3000");
  await main.getByRole("button", { name: "Create job" }).click();
  await expect(main.getByText("This assessment belongs to job")).toBeVisible();
  const ref = (await main.getByRole("link", { name: /^A1-\d{4}-\d{2}$/ }).textContent()) ?? "";

  await page.goto(`/jobs/${ref}`);
  await expect(main.getByRole("link", { name: "Lot 7 Sample Road (e2e)" })).toBeVisible();
});

test("intake has no access to Land-to-Home", async ({ page }) => {
  await signInAs(page, "intake@rcn.test");
  await page.goto("/land-to-home");
  await expect(page.getByText("You don't have access to this page.")).toBeVisible();
  expect((await page.request.get("/api/land-to-home/assessments")).status()).toBe(403);
});
