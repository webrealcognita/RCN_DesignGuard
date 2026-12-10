import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("reviewer opens the WA state guide, follows a rule to its page and downloads the PDF", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard");
  await page.getByRole("navigation", { name: "DesignGuard sections" }).getByRole("link", { name: "State guides" }).click();
  await expect(page).toHaveURL(/\/designguard\/state-guides$/);
  const main = page.getByRole("main");
  await expect(main.locator("tr[data-state]")).toHaveCount(8);
  await expect(main.locator('tr[data-state="NSW"]')).toContainText("No rules yet");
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

test("an unknown state is not found", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard/state-guides/XX");
  await expect(page.getByText(/not found|could not be found/i).first()).toBeVisible();
});
