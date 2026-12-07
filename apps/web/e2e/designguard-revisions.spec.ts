import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

test.setTimeout(240_000);

test.beforeAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

const SHOTS = "test-results/screens/governance";
const REF = "A1-0102-26";
const api = (p = "") => `/api/jobs/${REF}/designguard${p}`;
const demo = (ref: string) => `../../services/designguard/samples/demo/${ref}.pdf`;

test("drafter starts revision B, uploads a revised drawing and sees resolved and new issues", async ({ page }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await signInAs(page, "drafter@rcn.test");

  // Rev A: the height-breach drawing, assessed (set up through the API, as the demo spec does).
  // The stored revision is old free text ("Rev C"): the engine reads it as A, and every screen must say A.
  const put = await page.request.put(api(), {
    data: { council: "sample-city-council", estate: "riverbend-estate", client: "demo-builder", zone: "GRZ1", overlays: [], revision: "Rev C" },
  });
  expect(put.ok()).toBe(true);
  const up = await page.request.post(api("/files"), {
    multipart: { file: { name: `${REF}.pdf`, mimeType: "application/pdf", buffer: fs.readFileSync(demo(REF)) } },
    timeout: 120_000,
  });
  expect(up.ok()).toBe(true);
  const assess = await page.request.post(api("/assess"), { timeout: 120_000 });
  expect(assess.ok()).toBe(true);

  // Details: the revision field takes a letter only, and a drawing set with one is not blocked.
  await page.goto(`/jobs/${REF}/designguard?step=details`);
  const main = page.getByRole("main");
  const field = main.getByLabel("Revision", { exact: true });
  await expect(field).toHaveValue("A");
  await expect(field).toBeEditable();
  await field.fill("rev c1");
  await expect(field).toHaveValue("REV");
  await field.fill("A");

  // Drawings: start revision B through the confirm dialog.
  await page.goto(`/jobs/${REF}/designguard?step=drawings`);
  await expect(main.getByRole("heading", { name: /^Revision A/ })).toContainText("current");
  await main.getByRole("button", { name: "Start new revision" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Revision A keeps its drawings and last results for comparison.");
  await expect(dialog).toContainText("The new revision starts with no drawings; manual measurements carry over.");
  await dialog.getByRole("button", { name: "Start new revision" }).click();
  await expect(main.getByRole("heading", { name: /^Revision B/ })).toContainText("current");
  await expect(main.getByRole("link", { name: `${REF}.pdf` })).toHaveCount(0);

  // The original file stays listed under Earlier revisions.
  await main.getByRole("button", { name: /Show 1 earlier revision/ }).click();
  await expect(main.getByRole("list", { name: "Revision A drawings" }).getByRole("link", { name: `${REF}.pdf` })).toBeVisible();

  // Rev B: the clean drawing.
  await page.getByLabel("Upload drawings (PDF or DXF)").setInputFiles(demo("A1-0107-26"));
  await expect(main.getByRole("link", { name: "A1-0107-26.pdf" })).toBeVisible({ timeout: 120_000 });

  // Results: before the run there is a prompt, after it SCC-H-01 shows as resolved.
  await main.getByRole("link", { name: /^Results/ }).click();
  await expect(main.getByText("Run the assessment on Rev B to compare findings.")).toBeVisible();
  await main.getByRole("button", { name: "Run assessment" }).click();
  const card = main.locator("section", { has: page.getByRole("heading", { name: "Changes since Rev A" }) });
  await expect(card).toBeVisible({ timeout: 120_000 });
  await expect(card.getByRole("list", { name: "Resolved" }).getByText("SCC-H-01")).toBeVisible();
  await expect(card.getByRole("group", { name: "Compare with revision" })).toHaveCount(0);
  await expect(card.getByRole("row", { name: /Building height/ })).toBeVisible();

  // Details now shows the label read-only.
  await page.goto(`/jobs/${REF}/designguard?step=details`);
  await expect(main.getByLabel("Revision", { exact: true })).not.toBeEditable();
  await expect(main.getByLabel("Revision", { exact: true })).toHaveValue("B");

  for (const [w, h] of [[1870, 1000], [1440, 1000], [1024, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    for (const step of ["results", "drawings", "details"]) {
      await page.goto(`/jobs/${REF}/designguard?step=${step}`);
      if (step === "drawings") {
        await main.getByRole("button", { name: /Show 1 earlier revision/ }).click();
        await expect(main.getByRole("list", { name: "Revision A drawings" })).toBeVisible();
      }
      if (step === "results") await expect(main.getByRole("list", { name: "Resolved" })).toBeVisible();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${SHOTS}/revisions-${step}-${w}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }
});
