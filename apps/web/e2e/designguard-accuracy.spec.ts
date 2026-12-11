import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

// The run reads nine demo PDFs: allow for a slow, busy machine.
test.setTimeout(240_000);

test.beforeAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

const SHOTS = "test-results/screens/governance";

test("reviewer runs the accuracy check and sees GATE MET with zero false passes", async ({ page }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard");
  await page.getByRole("navigation", { name: "DesignGuard sections" }).getByRole("link", { name: "Accuracy" }).click();
  await expect(page).toHaveURL(/\/designguard\/accuracy$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Accuracy (Gate 2)" })).toBeVisible();
  await expect(main.getByText("No accuracy runs yet")).toBeVisible();

  await main.getByRole("button", { name: "Run accuracy check" }).click();
  await expect(main.getByRole("button", { name: /Running/ })).toBeDisabled();
  await expect(main.getByText("GATE MET")).toBeVisible({ timeout: 180_000 });
  await expect(main.getByText("GATE NOT MET")).toHaveCount(0);
  await expect(main.getByText("False passes", { exact: true })).toBeVisible();
  await expect(main.getByRole("group", { name: "False passes" })).toContainText("0");
  await expect(main.getByRole("row", { name: /A1-0102-26/ })).toBeVisible();
  await expect(main.getByRole("list", { name: "Run history" }).getByRole("listitem")).toHaveCount(1);
  await expect(main.getByRole("group", { name: "Missed" })).toContainText("0");
  await expect(main.getByRole("group", { name: "Errors" })).toContainText("0");
  // Invariant 1: nothing on the page, case names included, ever says "compliant".
  await expect(main).not.toHaveText(/\bcompliant\b/i);

  for (const [w, h] of [[1870, 1000], [1440, 1000], [1024, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/accuracy-${w}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("design manager reads accuracy results but cannot run a check", async ({ page }) => {
  await signInAs(page, "manager@rcn.test");
  await page.goto("/designguard/accuracy");
  await expect(page.getByRole("heading", { name: "Accuracy (Gate 2)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run accuracy check" })).toHaveCount(0);
  await expect(page.getByText("A QA Reviewer runs new checks.")).toBeVisible();
  const res = await page.request.post("/api/designguard/accuracy/runs");
  expect(res.status()).toBe(403);
});