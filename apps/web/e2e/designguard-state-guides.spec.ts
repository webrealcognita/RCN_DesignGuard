import { expect, test } from "@playwright/test";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

test("reviewer opens the WA state guide, follows a rule to its page and downloads the PDF", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard");
  await page.getByRole("navigation", { name: "DesignGuard sections" }).getByRole("link", { name: "State guides" }).click();
  await expect(page).toHaveURL(/\/designguard\/state-guides$/);
  const main = page.getByRole("main");
  await expect(main.locator("tr[data-state]")).toHaveCount(8);
  await expect(main.locator('tr[data-state="SA"]')).toContainText("19 rules");
  await expect(main.locator('tr[data-state="TAS"]')).toContainText("24 rules");
  await expect(main.locator('tr[data-state="ACT"]')).toContainText("9 rules");
  await expect(main.locator('tr[data-state="QLD"]')).toContainText("7 rules");
  await expect(main.locator('tr[data-state="NT"]')).toContainText("9 rules");
  await expect(main.locator('tr[data-state="NSW"]')).toContainText("10 rules");
  await expect(main.locator('tr[data-state="WA"]')).toContainText("7 rules");

  await main.getByRole("link", { name: "Western Australia" }).click();
  await expect(page).toHaveURL(/\/designguard\/state-guides\/WA$/);
  await expect(main.getByRole("heading", { name: "Western Australia compliance guide" })).toBeVisible();
  const setback = main.locator('tr[data-rule="WA-RC-STREET-SETBACK"]');
  await expect(setback).toContainText("R40: 4 m");
  await expect(main.locator('tr[data-rule="NCC-RH-01"]')).toBeVisible();

  const download = page.waitForEvent("download");
  await main.getByRole("link", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toBe("state-guide-WA.pdf");

  await setback.getByRole("link", { name: "Primary street setback (minimum)" }).click();
  await expect(page).toHaveURL(/\/designguard\/rules\/WA\/WA-RC-STREET-SETBACK$/);
});

test("NSW guide shows Housing Code tables; a drafter corrects one table figure on the rule page", async ({ page }) => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
  await signInAs(page, "drafter@rcn.test");
  await page.goto("/designguard/state-guides/NSW");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "New South Wales compliance guide" })).toBeVisible();
  await expect(main.locator('tr[data-rule="NSW-HC-GFA"]')).toContainText("0.25 × site area + 150");
  await expect(main.locator('tr[data-rule="NSW-HC-REAR-SETBACK"]')).toContainText("under 3 m is a shortfall");

  await main.locator('tr[data-rule="NSW-HC-PPOS"]').getByRole("link", { name: "Principal private open space (minimum)" }).click();
  await expect(page).toHaveURL(/\/designguard\/rules\/NSW\/NSW-HC-PPOS$/);
  await expect(main.getByText("lot frontage over 10 m: 24 m²")).toBeVisible();
  await main.getByLabel("lot frontage over 10 m", { exact: true }).fill("25");
  await main.getByLabel("Reason for change").fill("E2E: checking the table edit path.");
  await main.getByRole("button", { name: "Save change" }).click();
  await expect(main.getByText("Open change: version 1")).toBeVisible();
  await expect(main.getByText(/value_table: limit table: 16 \| 24 → limit table: 16 \| 25/).first()).toBeVisible();
});

test("an unknown state is not found", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard/state-guides/XX");
  await expect(page.getByText(/not found|could not be found/i).first()).toBeVisible();
});
