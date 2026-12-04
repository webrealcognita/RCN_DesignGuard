import { expect, test } from "@playwright/test";
import { fillSignIn, signInAs } from "./helpers";

test("a signed-out deep link returns to the job after sign-in", async ({ page }) => {
  await page.goto("/jobs/A1-0002-26");
  await expect(page).toHaveURL("/signin?next=%2Fjobs%2FA1-0002-26");
  await fillSignIn(page, "reviewer@rcn.test");
  await expect(page).toHaveURL("/jobs/A1-0002-26");
});

test("a wrong password is refused", async ({ page }) => {
  await page.goto("/signin");
  await fillSignIn(page, "reviewer@rcn.test", "wrong-password-123");
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await expect(page).toHaveURL("/signin");
});

test("an external next target is ignored", async ({ page }) => {
  await page.goto("/signin?next=https://evil.test");
  await fillSignIn(page, "reviewer@rcn.test");
  await page.waitForURL((u) => u.pathname !== "/signin");
  const url = new URL(page.url());
  expect(url.origin).toBe("http://127.0.0.1:3100");
  expect(url.pathname).toBe("/jobs");
});

test("sign out with an invalid session cookie still lands on sign-in", async ({ page, context }) => {
  await signInAs(page, "reviewer@rcn.test");
  const garbage = { name: "rcn_session", value: "not-a-valid-token", url: "http://127.0.0.1:3100" };

  await context.addCookies([garbage]);
  const res = await page.request.post("/api/auth/signout", { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers()["location"]).toBe("/signin");

  await context.addCookies([garbage]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/signin");
  expect((await context.cookies()).some((c) => c.name === "rcn_session")).toBe(false);
});

test("sign out ends the session", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/signin");
  await page.goto("/jobs");
  await expect(page).toHaveURL("/signin?next=%2Fjobs");
});
