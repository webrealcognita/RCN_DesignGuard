import { expect, test } from "@playwright/test";
import { shellReady, signInAs } from "./helpers";

test("reviewer menu lists every module, coming-soon ones disabled", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Jobs", "DesignGuard", "Quality Gate"]) {
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(nav.getByRole("button", { name: /Soon/, disabled: true })).toHaveText([
    /AI Estimating/,
    /AI Rapid Estimate/,
    /AI Intelligence Engine/,
  ]);
  await nav.getByRole("link", { name: "Quality Gate", exact: true }).click();
  await expect(page.getByText("Quality Gate moves into the platform in step 3.")).toBeVisible();
});

test("dark mode is remembered after reload", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await shellReady(page);
  await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the sidebar is a drawer behind the menu button", async ({ page }) => {
    await signInAs(page, "reviewer@rcn.test");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav).toBeHidden();
    const menu = page.getByRole("button", { name: "Open menu" });
    await menu.click();
    await expect(nav.getByRole("link", { name: "Jobs", exact: true })).toBeVisible();
    await expect(nav.getByRole("link").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(nav).toBeHidden();
    await expect(menu).toBeFocused();

    await menu.click();
    await nav.getByRole("button", { name: "Close menu" }).click();
    await expect(nav).toBeHidden();
    await expect(menu).toBeFocused();
  });
});

test("reviewer activity lists sign-ins", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.getByRole("button", { name: /^Activity/ }).click();
  await expect(page.getByRole("region", { name: "Activity" }).getByText("Signed in", { exact: true }).first()).toBeVisible();
});

test("estimator has no activity feed", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await expect(page.getByRole("button", { name: /Activity/ })).toHaveCount(0);
  expect((await page.request.get("/api/activity")).status()).toBe(403);
});
