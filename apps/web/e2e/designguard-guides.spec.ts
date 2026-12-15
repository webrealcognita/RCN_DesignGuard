import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./helpers";

const SHOTS = "test-results/screens/task-6";
const GUIDE_NAME = "Sample City Compliance Guide (fictional)";
const SLUG = "sample-city-e2e";
const ENGINE_DIR = path.resolve(__dirname, "../../../services/designguard");

let pdfPath = "";
let pdfV2Path = "";

test.beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rcn-guide-"));
  // Same synthetic guide the engine tests use (reportlab table: item | sub | R20 | R40 | R60).
  execFileSync(
    "python",
    ["-c", "import sys, pathlib; from tests.guide_fixtures import make_table_pdf; make_table_pdf(pathlib.Path(sys.argv[1]))", dir],
    { cwd: ENGINE_DIR },
  );
  pdfPath = path.join(dir, "guide.pdf");
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "rcn-guide-v2-"));
  execFileSync(
    "python",
    ["-c", "import sys, pathlib; from tests.guide_fixtures import make_table_pdf; make_table_pdf(pathlib.Path(sys.argv[1]), blank='R60')", dir2],
    { cwd: ENGINE_DIR },
  );
  pdfV2Path = path.join(dir2, "guide.pdf");
});

async function guideId(page: Page): Promise<string> {
  await page.goto("/designguard/guides");
  const href = await page.getByRole("link", { name: `Open ${GUIDE_NAME}` }).getAttribute("href");
  return href!.split("/").pop()!;
}

test.describe.configure({ mode: "serial" });

test("reviewer uploads a guide, checks it, verifies the reference, decides and publishes", async ({ page }) => {
  test.setTimeout(240_000); // cold dev-server compiles of each guide page
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/designguard/guides");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Compliance guides" })).toBeVisible();
  await expect(main.getByText("1 · DesignGuard checks")).toBeVisible();
  await expect(main.getByText("No guides yet")).toBeVisible();
  await expect(main.getByText("Not verified")).toBeVisible();

  // Upload
  await main.getByRole("button", { name: "Upload guide" }).click();
  await main.getByLabel("Guide name").fill(GUIDE_NAME);
  await main.getByLabel("Short name").fill("Bad Slug!");
  await main.getByLabel("Guide PDF").setInputFiles(pdfPath);
  await main.getByRole("button", { name: "Upload and read rows" }).click();
  await expect(main.getByText(/Short name: lower-case letters/).first()).toBeVisible();
  await main.getByLabel("Short name").fill(SLUG);
  await main.getByRole("button", { name: "Upload and read rows" }).click();

  // Rows
  await expect(page).toHaveURL(/\/designguard\/guides\/[^/]+\?tab=rows/, { timeout: 60_000 }); // first compile of the guide page is slow
  await expect(main.getByRole("heading", { level: 1, name: GUIDE_NAME })).toBeVisible();
  await expect(main.getByText(/R-Codes reference is not yet verified/)).toBeVisible();
  await expect(main.locator('iframe[title="Guide PDF"]')).toBeVisible();
  await expect(main.getByLabel("Item").first()).toHaveValue("Street Setbacks");

  // Confirm rows -> check results
  await main.getByRole("button", { name: "Confirm rows" }).click();
  await expect(main.getByRole("heading", { name: "Check results" })).toBeVisible();
  await expect(main.getByRole("button", { name: /^Decide/ })).toHaveCount(0);
  // What the R-Codes can't settle, by the local document each row cites (the fixture cites LPP 4.19).
  await expect(main.getByRole("heading", { name: "Beyond the R-Codes" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Local documents" }).or(main.getByText("Every checked figure matches the R-Codes reference."))).toBeVisible();

  // Verify the reference
  await main.getByRole("link", { name: "Open the reference" }).click();
  await expect(page).toHaveURL(/\/designguard\/guides\/reference/);
  await expect(main.getByRole("table")).toBeVisible();
  await main.getByRole("button", { name: "Verify reference library" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/signed-in reviewer/)).toBeVisible();
  await dialog.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByText("Reference library verified.")).toBeVisible();
  await expect(main.getByText(/^Verified by/)).toBeVisible();
  await expect(main.getByRole("button", { name: "Verify reference library" })).toHaveCount(0);

  // Decide two cells
  await page.goto(`/designguard/guides/${await guideId(page)}`);
  await main.getByRole("button", { name: "All", exact: true }).click();
  await main.getByRole("button", { name: /^Decide/ }).first().click();
  await main.getByLabel("Not applicable").check();
  await main.getByRole("button", { name: "Save decision" }).click();
  await expect(main.getByText("Not applicable", { exact: true }).first()).toBeVisible();
  await expect(main.getByRole("button", { name: "Save decision" })).toHaveCount(0);

  await main.getByRole("button", { name: /^Decide/ }).first().click();
  await main.getByLabel("Accept guide value").check();
  await main.getByLabel(/^Citation/).fill("Sample LPP 4.19 clause 3 (fictional)");
  await main.getByRole("button", { name: "Save decision" }).click();
  await expect(main.getByText(/Sample LPP 4.19 clause 3/)).toBeVisible();

  // Publish
  await main.getByRole("tab", { name: "Publish" }).click();
  await expect(main.getByText("Undecided", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Publish verified rules" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText(/\d+ rules published/)).toBeVisible();

  // Corrected guide: upload edition 2 of the same guide
  await main.getByRole("button", { name: "Upload new edition" }).click();
  await main.getByLabel("Corrected guide PDF").setInputFiles(pdfV2Path);
  await main.getByRole("button", { name: "Upload and compare" }).click();
  await expect(main.getByText(/Edition 2 uploaded .*: 1 figure\(s\) changed/)).toBeVisible({ timeout: 60_000 });
  await expect(main.getByText(/Changed: Street Setbacks – Primary Street \(R60\) 3\.0m → blank/)).toBeVisible();
  await expect(main.getByText(/^Edition 2 ·/)).toBeVisible();
  // The new edition's rows need confirming again: the later tabs lock until then.
  await expect(main.getByRole("tab", { name: /Publish: locked/ })).toBeDisabled();
  await expect(main.getByRole("status", { name: "Next step" })).toContainText("Step 1 of 3: confirm the rows");
  await main.getByRole("tab", { name: /Rows/ }).click();
  await main.getByRole("button", { name: "Confirm rows" }).click();
  await expect(main.getByRole("tab", { name: /Publish$/ })).toBeEnabled({ timeout: 30_000 });

  // Guide accuracy: the confirmed rows are the answer key for DesignGuard's first reading of edition 2.
  await page.goto("/designguard/guides");
  await main.getByRole("link", { name: "Guide accuracy" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Guide accuracy" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Accuracy by state" })).toContainText("WA");
  await main.getByRole("link", { name: GUIDE_NAME }).click();
  await expect(main.getByRole("heading", { level: 1, name: GUIDE_NAME })).toBeVisible();
  await expect(main.getByText("None. Every value DesignGuard read was confirmed as read.")).toBeVisible();
  await expect(main.getByRole("heading", { name: "False matches" })).toBeVisible();
});

test("drafter sees guides without any write control", async ({ page }) => {
  await signInAs(page, "drafter@rcn.test");
  await page.goto("/designguard/guides");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Compliance guides" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Upload guide" })).toHaveCount(0);
  await main.getByRole("link", { name: `Open ${GUIDE_NAME}` }).click();
  await expect(main.getByRole("heading", { level: 1, name: GUIDE_NAME })).toBeVisible();
  for (const name of ["Edit details", "Delete guide", "Check against R-Codes", "Confirm rows"]) {
    await expect(main.getByRole("button", { name })).toHaveCount(0);
  }
  await expect(main.getByRole("button", { name: /^Decide|^Change/ })).toHaveCount(0);
  await main.getByRole("tab", { name: "Publish" }).click();
  await expect(main.getByRole("button", { name: "Publish verified rules" })).toHaveCount(0);
  await page.goto("/designguard/guides/reference");
  await expect(main.getByRole("table")).toBeVisible();
  await expect(main.getByRole("button", { name: "Verify reference library" })).toHaveCount(0);
});

test("drafter downloads the comparison report PDF from the header and the results tab", async ({ page }) => {
  await signInAs(page, "drafter@rcn.test");
  await page.goto(`/designguard/guides/${await guideId(page)}?tab=results`);
  const main = page.getByRole("main");
  const names = ["Download report (PDF)"];
  await expect(main.getByRole("link", { name: names[0] })).toHaveCount(2);
  fs.mkdirSync("test-results/screens/zoning-estates", { recursive: true });
  await page.screenshot({ path: "test-results/screens/zoning-estates/report-button-guide.png" });
  const [download] = await Promise.all([page.waitForEvent("download"), main.getByRole("link", { name: names[0] }).first().click()]);
  const file = path.join(os.tmpdir(), "rcn-guide-report.pdf");
  await download.saveAs(file);
  const bytes = fs.readFileSync(file);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(download.suggestedFilename()).toMatch(/-compliance-guide\.pdf$/);
  const [detailed] = await Promise.all([page.waitForEvent("download"), main.getByRole("link", { name: "Detailed check (PDF)" }).click()]);
  expect(detailed.suggestedFilename()).toMatch(/^guide-check-.+\.pdf$/);
});

const VARIANTS = [
  { name: "1440-light", viewport: { width: 1440, height: 900 }, colorScheme: "light" },
  { name: "1440-dark", viewport: { width: 1440, height: 900 }, colorScheme: "dark" },
  { name: "390-light", viewport: { width: 390, height: 844 }, colorScheme: "light" },
] as const;

for (const v of VARIANTS) {
  test.describe(`screenshots ${v.name}`, () => {
    test.use({ viewport: v.viewport, colorScheme: v.colorScheme, reducedMotion: "reduce" });

    test(`guides list, guide view and reference (${v.name})`, async ({ page }) => {
      fs.mkdirSync(SHOTS, { recursive: true });
      await signInAs(page, "reviewer@rcn.test");
      const id = await guideId(page);
      const shots: [string, string][] = [
        ["guides-list", "/designguard/guides"],
        ["guide-results", `/designguard/guides/${id}?tab=results`],
        ["guide-rows", `/designguard/guides/${id}?tab=rows`],
        ["guide-publish", `/designguard/guides/${id}?tab=publish`],
        ["reference", "/designguard/guides/reference"],
      ];
      for (const [name, url] of shots) {
        await page.goto(url);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${name} horizontal page overflow`).toBeLessThanOrEqual(0);
        await page.screenshot({ path: `${SHOTS}/${name}-${v.name}.png`, fullPage: true });
      }
    });
  });
}
