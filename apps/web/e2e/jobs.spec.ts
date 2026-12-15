import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test.describe("as reviewer", () => {
  test.beforeEach(async ({ page }) => signInAs(page, "reviewer@rcn.test"));

  test("job list opens a job with its customer, client, revision and engine status", async ({ page }) => {
    await page.goto("/jobs");
    await page.getByRole("link", { name: "A1-0001-26", exact: true }).click();
    await expect(page).toHaveURL("/jobs/A1-0001-26");
    const main = page.getByRole("main");
    await expect(main.getByText("Sample Builder One (training)")).toBeVisible();
    await expect(main.getByText("Alex Sample (training)", { exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: "A1-0001-26-AV1" })).toBeVisible();
    await expect(main.getByText("DesignGuard engine connected")).toBeVisible();
  });

  test("a lower-case job ref opens the job under its canonical ref", async ({ page }) => {
    await page.goto("/jobs/a1-0001-26");
    const main = page.getByRole("main");
    await expect(main.getByText("A1-0001-26", { exact: true })).toBeVisible();
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("Single storey home (training)");
  });

  test("an unknown job ref says so", async ({ page }) => {
    await page.goto("/jobs/not-a-ref");
    await expect(page.getByText("No job with that reference.")).toBeVisible();
  });

  test("the job list filters by suburb", async ({ page }) => {
    await page.goto("/jobs?q=demoville");
    await expect(page.getByRole("table").getByRole("link")).toHaveText(["A1-0002-26"]);
  });

  test("Ctrl+K search opens a job with Enter", async ({ page }) => {
    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Search jobs" });
    await expect(search).toBeFocused();
    await page.keyboard.type("A1-0002");
    await expect(page.getByRole("option")).toHaveCount(1);
    await expect(page.getByRole("option", { name: /A1-0002-26/ })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/jobs/A1-0002-26");
  });

  test("Enter pressed before the results arrive opens the typed job", async ({ page }) => {
    await page.keyboard.press("Control+k");
    await page.keyboard.type("A1-0002");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/jobs/A1-0002-26");
  });

  test("Enter right after typing on never opens a result of the earlier text", async ({ page }) => {
    await page.keyboard.press("Control+k");
    await page.keyboard.type("A1-00");
    await expect(page.getByRole("option")).toHaveCount(3); // A1-0001-26 highlighted
    await page.keyboard.type("02");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/jobs/A1-0002-26");
  });

  test("search results are picked with the arrow keys", async ({ page }) => {
    await page.keyboard.press("/");
    await page.keyboard.type("A1-00");
    await expect(page.getByRole("option")).toHaveCount(3);
    await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp"); // wraps to the last result
    await expect(page.getByRole("option", { name: /A1-0002-26/ })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/jobs/A1-0002-26");
  });
});

test("intake coordinator sees jobs but not DesignGuard", async ({ page }) => {
  await signInAs(page, "intake@rcn.test");
  await expect(page.getByRole("link", { name: "DesignGuard" })).toHaveCount(0);
  await page.goto("/designguard");
  await expect(page.getByText("You don't have access to this page.")).toBeVisible();
  await page.goto("/jobs/A1-0001-26");
  await expect(page.getByText("Sample Builder One (training)")).toBeVisible();
  await expect(page.getByText(/DesignGuard engine/)).toHaveCount(0);
});
