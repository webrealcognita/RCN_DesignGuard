import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { resetEngineTables } from "./global-setup";
import { signInAs } from "./helpers";

// Other DesignGuard specs share job A1-0002-26; start this file from an empty engine.
test.beforeAll(async () => {
  await resetEngineTables(process.env.E2E_DATABASE_URL!);
});

const DRAWING = "../../services/designguard/samples/RCN_training_drawings.pdf";
const DRAWING_NAME = "RCN_training_drawings.pdf";
const SHOTS = "test-results/screens/task-2";

const workspace = (ref: string, step?: string) => `/jobs/${ref}/designguard${step ? `?step=${step}` : ""}`;

async function uploadInWorkspace(page: Page, ref: string): Promise<void> {
  // Step 1 first: Drawings stays locked until the job's details are saved.
  if (!(await (await page.request.get(`/api/jobs/${ref}/designguard`)).json()).project) {
    const put = await page.request.put(`/api/jobs/${ref}/designguard`, { data: { council: "", estate: "", client: "", overlays: [] } });
    expect(put.ok()).toBe(true);
  }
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

test("intake coordinator cannot open the workspace", async ({ page }) => {
  await signInAs(page, "intake@rcn.test");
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

// ---------------------------------------------------------------- task 3: measurements, results, report
const VIC = "A1-0002-26";
const SHOTS3 = "test-results/screens/task-3";
const api = (path = "") => `/api/jobs/${VIC}/designguard${path}`;

/** VIC job with details, the training drawing and a fresh assessment (or none when `assess` is false). */
async function prepareVic(page: Page, assess = true): Promise<void> {
  await ensureScreenshotData(page);
  const proj = await (await page.request.get(api())).json();
  if (!proj.project?.files?.length) {
    const post = await page.request.post(api("/files"), {
      multipart: { file: { name: DRAWING_NAME, mimeType: "application/pdf", buffer: fs.readFileSync(DRAWING) } },
    });
    expect(post.ok()).toBe(true);
  }
  // Saving an empty measurement set clears manual entries and results.
  expect((await page.request.put(api("/measurements"), { data: {} })).ok()).toBe(true);
  if (assess) expect((await page.request.post(api("/assess"))).ok()).toBe(true);
}

test("reviewer runs the training assessment and reads a FAIL finding with clause and corrective action", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await prepareVic(page, false);
  await page.goto(workspace(VIC, "results"));
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Not run yet" })).toBeVisible();
  const run = main.getByRole("button", { name: "Run assessment" });
  await run.click();
  // No second run can start while the first is still landing.
  await expect(run).toBeDisabled();
  await expect(main.getByRole("status").filter({ hasText: /rules checked/ })).toBeVisible();
  await expect(main.getByRole("link", { name: /^Results: / })).toHaveAttribute("aria-current", "step");

  const card = main.getByRole("article", { name: /: FAIL$/ }).first();
  await expect(card).toBeVisible();
  for (const label of ["Required", "Design", "Location", "Clause", "Why it was flagged", "Corrective action"]) {
    await expect(card.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(card.getByRole("heading", { level: 3 })).toHaveText(/^F-\d+ \S/);
  // Default view is "Needs attention": no PASS card until it is asked for.
  await expect(main.getByRole("article", { name: /: PASS$/ })).toHaveCount(0);
  await main.getByRole("button", { name: /^PASS \d+$/ }).click();
  await expect(main.getByRole("article", { name: /: PASS$/ }).first()).toBeVisible();
  await expect(main.getByRole("button", { name: /^Create tracked action$/ })).toHaveCount(0);
  await expect(page.getByText(/compliant/i)).toHaveCount(0);

  // Creating a tracked action marks the finding as tracked.
  await main.getByRole("button", { name: /^FAIL \d+$/ }).click();
  const first = main.getByRole("article", { name: /: FAIL$/ }).first();
  await first.getByRole("button", { name: "Create tracked action" }).click();
  // An owner is required.
  await expect(page.getByRole("button", { name: "Create action" })).toBeDisabled();
  await page.getByRole("button", { name: "Drafting team" }).click();
  await expect(page.getByRole("button", { name: "Create action" })).toBeEnabled();
  await page.getByRole("button", { name: "Create action" }).click();
  await expect(first.getByText("Tracked on Actions board")).toBeVisible();
});

test("manual measurement that differs is flagged and re-run shows it", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await prepareVic(page, false);
  const measures = (await (await page.request.get(api("/measurements"))).json()) as Record<
    string,
    { label: string; unit: string; drawing_value: number | null; derived: boolean }
  >;
  const m = Object.values(measures).find((x) => !x.derived && x.drawing_value !== null)!;
  expect(m, "the training drawing yields at least one value").toBeTruthy();

  await page.goto(workspace(VIC, "measurements"));
  const main = page.getByRole("main");
  const row = main.getByRole("row", { name: new RegExp(`^${m.label}`) });
  await expect(row.getByRole("cell").nth(1)).toContainText(DRAWING_NAME);
  await expect(main.getByRole("heading", { name: "Calculated" })).toBeVisible();

  const input = main.getByLabel(new RegExp(`^${m.label}, manual entry`));
  await input.fill(String(m.drawing_value! + 1));
  await expect(main.getByText("Unsaved changes")).toBeVisible();
  await main.getByRole("button", { name: "Save and run assessment" }).click();
  await expect(page).toHaveURL(/\?step=results$/);
  await expect(main.getByRole("status").filter({ hasText: /rules checked/ })).toBeVisible();

  await main.getByRole("link", { name: /^Measurements/ }).click();
  const again = main.getByRole("row", { name: new RegExp(`^${m.label}`) });
  await expect(again.getByRole("cell").nth(3)).toContainText("differs from drawing");
  await expect(main.getByLabel(new RegExp(`^${m.label}, manual entry`))).toHaveValue(String(m.drawing_value! + 1));

  // The engine's validation errors show inline.
  await main.getByLabel(new RegExp(`^${m.label}, manual entry`)).fill("-3");
  await main.getByRole("button", { name: "Save measurements" }).click();
  await expect(main.getByRole("alert").filter({ hasText: "Measurements cannot be negative." })).toBeVisible();
  await main.getByLabel(new RegExp(`^${m.label}, manual entry`)).fill("abc");
  await main.getByRole("button", { name: "Save measurements" }).click();
  await expect(main.getByRole("alert").filter({ hasText: "enter a number" })).toBeVisible();
});

test("report PDF and marked-up drawing download with application/pdf", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await prepareVic(page);
  await page.goto(workspace(VIC, "report"));
  const main = page.getByRole("main");
  const pdf = main.getByRole("link", { name: "Open PDF report" });
  await expect(pdf).toHaveAttribute("target", "_blank");
  const res = await page.request.get((await pdf.getAttribute("href"))!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");

  const marked = main.getByRole("link", { name: `Open marked-up ${DRAWING_NAME}` });
  await expect(main.getByText(`Marked-up ${DRAWING_NAME}`)).toBeVisible();
  const mres = await page.request.get((await marked.getAttribute("href"))!);
  expect(mres.status()).toBe(200);
  expect(mres.headers()["content-type"]).toContain("application/pdf");

  const csv = await page.request.get((await main.getByRole("link", { name: "Download CSV" }).getAttribute("href"))!);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
});

test("changing details clears results and Results says Not run yet", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await prepareVic(page);
  await page.goto(workspace(VIC, "details"));
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: /^Results: / })).toBeVisible();
  await main.getByLabel("Revision").fill(`R${Date.now() % 1000}`);
  await main.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Details saved. Re-run the assessment to update the results.")).toBeVisible();
  await expect(main.getByRole("link", { name: "Results: Not run yet" })).toBeVisible();
  await main.getByRole("link", { name: /^Results/ }).click();
  await expect(main.getByRole("heading", { name: "Not run yet" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Run assessment" })).toBeVisible();
  // Report is locked until the check runs again; the next-step banner says what to do.
  const report = main.getByRole("link", { name: "Report: locked. Run the check first" });
  await expect(report).toHaveAttribute("aria-disabled", "true");
  await page.goto(workspace(VIC, "report"));
  // A typed URL lands on the furthest open step, with the next step named.
  await expect(main.getByRole("status", { name: "Next step" })).toContainText("Step 3 of 5: check the measurements");
  await expect(main.getByRole("link", { name: "Open PDF report" })).toHaveCount(0);
});

test("the Results step is coloured by the outcome, not a plain green tick", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await prepareVic(page);
  await page.goto(workspace(VIC, "drawings"));
  const results = page.getByRole("main").getByRole("link", { name: /^Results: / });
  const tone = await results.locator("[data-tone]").getAttribute("data-tone");
  expect(["fail", "verify", "pass"]).toContain(tone);
});

test("the outcome banner sits under the stepper on every step", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await prepareVic(page);
  const tops: number[] = [];
  for (const step of ["details", "drawings", "measurements", "results"]) {
    await page.goto(workspace(VIC, step));
    const nav = page.getByRole("navigation", { name: "Assessment steps" });
    const banner = page.getByRole("main").getByRole("status").filter({ hasText: /rules checked/ });
    await expect(banner).toBeVisible();
    const n = (await nav.boundingBox())!;
    const b = (await banner.boundingBox())!;
    expect(b.y, `${step}: banner below stepper`).toBeGreaterThan(n.y + n.height - 1);
    tops.push(Math.round(b.y - n.y));
  }
  expect(new Set(tops).size, "same offset on every step").toBe(1);
});

for (const v of VARIANTS.slice(0, 3)) {
  test.describe(`task-3 screenshots ${v.name}`, () => {
    test.use({ viewport: v.viewport, colorScheme: v.colorScheme, reducedMotion: "reduce" });

    test(`measurements, results and report steps (${v.name})`, async ({ page }) => {
      fs.mkdirSync(SHOTS3, { recursive: true });
      await signInAs(page, "reviewer@rcn.test");
      await prepareVic(page);
      for (const step of ["measurements", "results", "report"]) {
        await page.goto(workspace(VIC, step));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        if (step === "results") await expect(page.getByRole("article").first()).toBeVisible();
        await page.screenshot({ path: `${SHOTS3}/${step}-${v.name}.png`, fullPage: true });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${step} scrolls sideways at ${v.name}`).toBeLessThanOrEqual(0);
      }
    });
  });
}
