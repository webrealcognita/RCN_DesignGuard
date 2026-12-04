import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./helpers";

const DRAWING = "../../services/designguard/samples/RCN_training_drawings.pdf";
const DRAWING_NAME = "RCN_training_drawings.pdf";
const SHOTS = "test-results/screens/task-2";

const workspace = (ref: string, step?: string) => `/jobs/${ref}/designguard${step ? `?step=${step}` : ""}`;

async function uploadInWorkspace(page: Page, ref: string): Promise<void> {
  await page.goto(workspace(ref, "drawings"));
  await page.getByLabel("Upload drawings (PDF or DXF)").setInputFiles(DRAWING);
  await expect(page.getByRole("link", { name: DRAWING_NAME })).toBeVisible();
}

/** Data the screenshots need, created through the platform routes when an earlier test has not made it. */
async function ensureScreenshotData(page: Page): Promise<void> {
  const vic = await (await page.request.get("/api/jobs/A1-0002-26/designguard")).json();
  if (!vic.project?.council) {
    const put = await page.request.put("/api/jobs/A1-0002-26/designguard", {
      data: { council: "sample-city-council", estate: "riverbend-estate", client: "demo-builder", overlays: [] },
    });
    expect(put.ok()).toBe(true);
  }
  const wa = await (await page.request.get("/api/jobs/A1-0001-26/designguard")).json();
  if (!wa.project?.files?.length) {
    const post = await page.request.post("/api/jobs/A1-0001-26/designguard/files", {
      multipart: { file: { name: DRAWING_NAME, mimeType: "application/pdf", buffer: fs.readFileSync(DRAWING) } },
    });
    expect(post.ok()).toBe(true);
  }
}

test("the job page links to the DesignGuard workspace instead of an upload control", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs/A1-0001-26");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "DesignGuard", exact: true })).toBeVisible();
  await expect(main.getByText("No drawings uploaded yet.")).toBeVisible();
  await expect(main.locator('input[type="file"]')).toHaveCount(0);
  await main.getByRole("link", { name: "Open DesignGuard" }).click();
  await expect(page).toHaveURL("/jobs/A1-0001-26/designguard");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("DesignGuard assessment");
  await expect(main.getByRole("link", { name: /^Property & rules/ })).toHaveAttribute("aria-current", "step");
});

test("reviewer sets council, estate and client on a VIC job and sees the rules preview", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto(workspace("A1-0002-26"));
  const main = page.getByRole("main");
  await expect(main.getByText("Save the details to see the rules")).toBeVisible();

  await main.getByRole("combobox", { name: /^Council/ }).click();
  await page.getByRole("option", { name: /Sample City Council/ }).click();
  await main.getByRole("combobox", { name: /^Estate/ }).click();
  await page.getByRole("option", { name: /Riverbend Estate/ }).click();
  await main.getByRole("combobox", { name: /^Client/ }).click();
  await page.getByRole("option", { name: /Demo Builder/i }).click();
  await main.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Details saved. Upload the drawings next.")).toBeVisible();

  const rules = main.getByRole("region", { name: "Rules that will be checked" });
  await expect(rules.getByRole("row", { name: /RB-2\.4/ })).toBeVisible();
  await expect(rules.getByRole("row", { name: /RB-2\.4/ }).getByRole("cell", { name: "Estate", exact: true })).toBeVisible();
  await expect(main.getByText(/^\d+ rules apply \(\d+ validated, \d+ draft\)\./)).toBeVisible();
  // Summary row and stepper follow the saved project.
  await expect(main.getByLabel("Assessment summary").getByText("Sample City Council (fictional training)")).toBeVisible();
  await expect(main.getByRole("link", { name: "Property & rules: Saved" })).toBeVisible();
  // Rules that do not apply stay collapsed until asked for.
  await expect(main.getByRole("region", { name: "Rules that do not apply" })).toHaveCount(0);
  await main.getByRole("button", { name: /^Show \d+ rules? that/ }).click();
  await expect(main.getByRole("region", { name: "Rules that do not apply" })).toBeVisible();
  await expect(page.getByText(/compliant/i)).toHaveCount(0);
});

test("reviewer uploads the training PDF in the workspace and sees it listed with pages", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await uploadInWorkspace(page, "A1-0001-26");
  const main = page.getByRole("main");
  const row = main.getByRole("row", { name: new RegExp(DRAWING_NAME) });
  await expect(row.getByRole("cell").nth(1)).toHaveText("2");
  await expect(main.getByRole("link", { name: "Drawings: 1 file" })).toBeVisible();

  // The original-file link reaches the job proxy's files/{fid} route and returns the PDF.
  const href = await row.getByRole("link", { name: DRAWING_NAME }).getAttribute("href");
  expect(href).toMatch(/^\/api\/jobs\/A1-0001-26\/designguard\/files\/[0-9a-f-]{36}$/);
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
  // PDFs open in the new tab rather than downloading.
  expect(res.headers()["content-disposition"]).toMatch(/^inline;/);

  await main.getByRole("button", { name: "Review measurements" }).click();
  await expect(page).toHaveURL(/\?step=measurements$/);
  await expect(main.getByRole("link", { name: /^Measurements/ })).toHaveAttribute("aria-current", "step");
  await page.goBack();
  await expect(main.getByRole("link", { name: /^Drawings/ })).toHaveAttribute("aria-current", "step");
});

test("upload of a non-drawing shows the reason", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto(workspace("A1-0001-26", "drawings"));
  await page.getByLabel("Upload drawings (PDF or DXF)").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a drawing"),
  });
  await expect(page.getByRole("alert").filter({ hasText: "Upload a PDF or DXF drawing." })).toBeVisible();
});

test("the job page summary shows the outcome and status tags after an assessment", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await ensureScreenshotData(page);
  const run = await page.request.post("/api/jobs/A1-0001-26/designguard/assess");
  expect(run.ok()).toBe(true);
  await page.goto("/jobs/A1-0001-26");
  const main = page.getByRole("main");
  await expect(main.getByText(/^(Action required|Review required|No breaches found against the configured rules)/).first()).toBeVisible();
  await expect(page.getByText(/compliant/i)).toHaveCount(0);
  for (const s of ["FAIL", "REVIEW", "VERIFY", "PASS"]) {
    await expect(main.getByText(new RegExp(`^${s}\\s*\\d+$`))).toBeVisible();
  }
  // The status colour variables resolve: the tag has a real background and a colour unlike body text.
  const style = await main.getByText(/^FAIL\s*\d+$/).evaluate((el) => {
    const t = getComputedStyle(el);
    return { bg: t.backgroundColor, color: t.color, body: getComputedStyle(document.body).color };
  });
  expect(style.bg).not.toBe("rgba(0, 0, 0, 0)");
  expect(style.color).not.toBe(style.body);
  // The workspace opens on Results once assessed.
  await main.getByRole("link", { name: "Open DesignGuard" }).click();
  await expect(main.getByRole("link", { name: /^Results/ })).toHaveAttribute("aria-current", "step");
});

test("estimator cannot open the workspace", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto(workspace("A1-0001-26"));
  await expect(page.getByText("You don't have access to this page.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "DesignGuard assessment" })).toHaveCount(0);
  await page.goto("/jobs/A1-0001-26");
  await expect(page.getByRole("link", { name: "Open DesignGuard" })).toHaveCount(0);
});

test("drafter can upload a drawing and remove it after confirming", async ({ page }) => {
  await signInAs(page, "drafter@rcn.test");
  await uploadInWorkspace(page, "A1-0001-26-AV1");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: `Remove ${DRAWING_NAME}` }).click();
  const dialog = page.getByRole("dialog", { name: "Remove this drawing?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(main.getByRole("link", { name: DRAWING_NAME })).toBeVisible();
  await main.getByRole("button", { name: `Remove ${DRAWING_NAME}` }).click();
  await dialog.getByRole("button", { name: "Remove drawing" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("link", { name: DRAWING_NAME })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Drawings: Upload drawings" })).toBeVisible();
});

test("no sideways page scroll on the job page and workspace at 1440, 1180, 860 and 390", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await ensureScreenshotData(page);
  for (const width of [1440, 1180, 860, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const url of ["/jobs", "/jobs/A1-0001-26", workspace("A1-0002-26", "details"), workspace("A1-0001-26", "drawings")]) {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${url} at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
});

test("all five steps and the chosen libraries are fully visible at 1440, 1180, 860 and 390", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await ensureScreenshotData(page);
  const names = {
    Council: "Sample City Council (fictional training)",
    Estate: "Riverbend Estate Design Guidelines (fictional training)",
    Client: "Demo Builder Co - drafting standards (fictional training)",
  };
  for (const width of [1440, 1180, 860, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(workspace("A1-0002-26", "details"));
    const main = page.getByRole("main");
    const nav = main.getByRole("navigation", { name: "Assessment steps" });
    const box = (await nav.boundingBox())!;
    const links = nav.getByRole("link");
    await expect(links).toHaveCount(5);
    for (let i = 0; i < 5; i++) {
      const b = (await links.nth(i).boundingBox())!;
      expect(b.x, `step ${i + 1} left edge at ${width}px`).toBeGreaterThanOrEqual(box.x);
      expect(b.x + b.width, `step ${i + 1} right edge at ${width}px`).toBeLessThanOrEqual(box.x + box.width);
    }
    for (const [label, name] of Object.entries(names)) {
      const select = main.getByRole("combobox", { name: new RegExp(`^${label}`) });
      await expect(select, `${label} at ${width}px`).toHaveText(name);
      // Nothing inside the select is cut off with an ellipsis.
      const clipped = await select.evaluate((el) =>
        [el, ...el.querySelectorAll("*")].some((n) => n.scrollWidth > n.clientWidth + 1),
      );
      expect(clipped, `${label} value clipped at ${width}px`).toBe(false);
    }
  }
});

const VARIANTS = [
  { name: "1440-light", viewport: { width: 1440, height: 900 }, colorScheme: "light" },
  { name: "1440-dark", viewport: { width: 1440, height: 900 }, colorScheme: "dark" },
  { name: "390-light", viewport: { width: 390, height: 844 }, colorScheme: "light" },
  // Laptop (icon rail) and tablet (drawer) widths from the responsive checklist.
  { name: "1180-light", viewport: { width: 1180, height: 820 }, colorScheme: "light" },
  { name: "860-dark", viewport: { width: 860, height: 1000 }, colorScheme: "dark" },
] as const;

for (const v of VARIANTS) {
  test.describe(`screenshots ${v.name}`, () => {
    test.use({ viewport: v.viewport, colorScheme: v.colorScheme, reducedMotion: "reduce" });

    test(`job page, workspace steps and jobs list (${v.name})`, async ({ page }) => {
      fs.mkdirSync(SHOTS, { recursive: true });
      await signInAs(page, "reviewer@rcn.test");
      await ensureScreenshotData(page);
      const shots: [string, string][] = [
        ["job-page", "/jobs/A1-0001-26"],
        ["workspace-details", workspace("A1-0002-26", "details")],
        ["workspace-drawings", workspace("A1-0001-26", "drawings")],
        ["jobs-list", "/jobs"],
      ];
      for (const [name, url] of shots) {
        await page.goto(url);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${SHOTS}/${name}-${v.name}.png`, fullPage: true });
      }
    });
  });
}
