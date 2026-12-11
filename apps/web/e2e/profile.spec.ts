import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

const SEEDED = "Eli Estimator (training)";
const NEW = "Elias Montgomery-Estimator, Senior Estimating Lead (training)";

test("a user opens their profile from the sidebar and changes their display name", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAs(page, "estimator@rcn.test");
  await page.setViewportSize({ width: 1600, height: 900 }); // sidebar open (no icon rail)
  await page.goto("/jobs");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: new RegExp(`^Your profile: ${SEEDED.replace(/[()]/g, "\\$&")}`) }).click();

  await expect(page).toHaveURL(/\/profile$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Your profile" })).toBeVisible();
  await expect(main.getByText("estimator@rcn.test")).toBeVisible();
  await expect(main.getByText("View jobs")).toBeVisible();

  const field = main.getByRole("textbox", { name: "Name", exact: true });
  await field.fill(" x ");
  await main.getByRole("button", { name: "Save name" }).click();
  await expect(main.getByText("Your name needs at least 2 characters.")).toBeVisible();

  try {
    await field.fill(NEW);
    await main.getByRole("button", { name: "Save name" }).click();
    await expect(page.getByText("Name updated")).toBeVisible();
    // The sidebar shows the whole name (two lines, not cut to one line), with the new initials.
    const link = nav.getByRole("link", { name: /^Your profile: Elias Montgomery-Estimator/ });
    await expect(link).toBeVisible();
    await expect(link.getByText("EM", { exact: true })).toBeVisible();
    const name = link.locator("b");
    const box = await name.boundingBox();
    expect(box!.height).toBeGreaterThan(20); // wrapped onto a second line
  } finally {
    await field.fill(SEEDED);
    await main.getByRole("button", { name: "Save name" }).click();
    await expect(nav.getByRole("link", { name: /^Your profile: Eli Estimator \(training\)/ })).toBeVisible();
  }
});
