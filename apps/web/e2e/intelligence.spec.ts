import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("reviewer refreshes the Engine and finds a rule, labelled as never fact", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/intelligence");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Shared knowledge", level: 1 })).toBeVisible();
  await main.getByRole("button", { name: "Refresh from modules" }).click();
  await expect(main.getByRole("button", { name: "Collecting…" })).toBeVisible();

  // The collection runs in the background; search until DesignGuard's training rules are in.
  await expect(async () => {
    await page.goto("/intelligence?q=title+block");
    await expect(main.getByRole("link", { name: /DB-01: Revision shown in title block/ })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  const result = main.getByRole("listitem").filter({ has: page.getByRole("link", { name: /DB-01/ }) });
  await expect(result.getByText("Draft", { exact: true })).toBeVisible();
  await expect(result.getByText(/Fictional training rule/)).toBeVisible();
  await expect(main.getByRole("cell", { name: "Not connected" })).toHaveCount(0);
});

test("an intake coordinator searches but cannot refresh, and sees no rule library", async ({ page }) => {
  await signInAs(page, "intake@rcn.test");
  await page.goto("/intelligence?q=title+block");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Shared knowledge", level: 1 })).toBeVisible();
  await expect(main.getByRole("button", { name: "Refresh from modules" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: /DB-01/ })).toHaveCount(0);
});
