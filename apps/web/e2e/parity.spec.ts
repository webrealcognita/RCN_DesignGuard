import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// Visual parity check: the old DesignGuard UI (run standalone, no service token) next to the new app.
// Not part of the normal run: npx playwright test --grep @parity   (the old engine must be listening on PARITY_OLD_URL)
const OLD = process.env.PARITY_OLD_URL ?? "http://127.0.0.1:8765";
const OUT = "test-results/parity";
const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;
const SCHEMES = ["light", "dark"] as const;

for (const { width, height } of SIZES) {
  for (const scheme of SCHEMES) {
    test.describe(`@parity ${width} ${scheme}`, () => {
      test.use({ viewport: { width, height }, colorScheme: scheme });

      test("signin", async ({ page }) => {
        fs.mkdirSync(OUT, { recursive: true });
        await page.goto(`${OLD}/signin.html`);
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${OUT}/old-signin-${width}-${scheme}.png`, fullPage: true });
        await page.goto("/signin");
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${OUT}/new-signin-${width}-${scheme}.png`, fullPage: true });
      });

      test("home", async ({ page }) => {
        fs.mkdirSync(OUT, { recursive: true });
        await page.goto(`${OLD}/`);
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${OUT}/old-home-${width}-${scheme}.png`, fullPage: true });
        await signInAs(page, "reviewer@rcn.test");
        await page.goto("/jobs");
        await page.waitForLoadState("networkidle");
        await expect(page.getByRole("navigation", { name: "Main" }).or(page.getByRole("button", { name: /menu/i })).first()).toBeVisible();
        await page.screenshot({ path: `${OUT}/new-home-${width}-${scheme}.png`, fullPage: true });
      });
    });
  }
}