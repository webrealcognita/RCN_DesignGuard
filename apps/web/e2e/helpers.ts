import { expect, type Page } from "@playwright/test";

export const E2E_PASSWORD = "e2e-password-123";

export async function fillSignIn(page: Page, email: string, password = E2E_PASSWORD): Promise<void> {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Sign in from the sign-in page and wait until the app has redirected away from it. */
export async function signInAs(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await fillSignIn(page, email);
  await page.waitForURL((u) => u.pathname !== "/signin");
  await shellReady(page);
}

/** The theme button is relabelled once the shell has hydrated, so keyboard shortcuts and buttons work from here on. */
export async function shellReady(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: /^Switch to (dark|light) mode$/ })).toBeVisible();
}
