import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { expect, test, type Page } from "@playwright/test";
import { glideClick, glideTo, installCursor } from "./cursor";

// Secrets are read at runtime from the repo-root .env and never printed or logged.
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });

const DEMO_DIR = path.resolve(__dirname, "../../../../services/designguard/samples/demo");
const SHOTS = "recordings/shots";
const CLEAN = "A1-0107-26"; // empty in the demo pack: the drawing is uploaded live
const FAILING = "A1-0106-26"; // FAIL + VERIFY findings
const workspace = (ref: string, step?: string) => `/jobs/${ref}/designguard${step ? `?step=${step}` : ""}`;

const hold = (page: Page, ms: number) => page.waitForTimeout(ms);
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

/** Scroll smoothly by `by` px over about `ms`, in small steps so it reads on video. */
async function smoothScroll(page: Page, by: number, ms = 3000): Promise<void> {
  await page.evaluate(
    ([dy, dur]) =>
      new Promise<void>((resolve) => {
        const start = performance.now();
        let done = 0;
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / dur);
          const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          const target = dy * eased;
          window.scrollBy(0, target - done);
          done = target;
          if (t < 1) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      }),
    [by, ms] as const,
  );
}
const scrollTop = (page: Page) => page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));

/** Mark the step on screen so the viewer knows where they are (small caption, bottom-left). */
async function caption(page: Page, text: string): Promise<void> {
  await page.evaluate((t) => {
    let el = document.getElementById("pw-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "pw-caption";
      el.setAttribute("aria-hidden", "true");
      el.style.cssText =
        "position:fixed;left:50%;transform:translateX(-50%);bottom:28px;padding:10px 18px;border-radius:8px;background:rgba(20,30,50,.88);color:#fff;font:600 20px system-ui,sans-serif;z-index:2147483645;pointer-events:none";
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
}

test("DesignGuard walkthrough for the CEO", async ({ page, browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error("SEED_PASSWORD missing from the repo-root .env");
  await installCursor(page);

  // Prep in a separate, unrecorded context: sign in, set the job details (same call the UI makes) and clear any
  // drawing left from an earlier take so the upload in step 2 is a real one. Its session cookies are then handed to
  // the recorded page, so the video starts signed in on the home page.
  const prep = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const pp = await prep.newPage();
  await pp.goto("/signin");
  await pp.getByLabel("Email").fill("reviewer@rcn.test");
  await pp.getByLabel("Password", { exact: true }).fill(password);
  await pp.getByRole("button", { name: "Sign in" }).click();
  await pp.waitForURL((u) => u.pathname !== "/signin");
  const api = (ref: string, p = "") => `/api/jobs/${ref}/designguard${p}`;
  const put = await pp.request.put(api(CLEAN), {
    data: { council: "sample-city-council", estate: "riverbend-estate", client: "demo-builder", zone: "GRZ1", overlays: [] },
  });
  expect(put.ok()).toBe(true);
  await pp.goto(workspace(CLEAN, "drawings"));
  const existing = pp.getByRole("main").getByRole("button", { name: `Remove ${CLEAN}.pdf` });
  if ((await existing.count()) > 0) {
    await existing.click();
    await pp.getByRole("dialog", { name: "Remove this drawing?" }).getByRole("button", { name: "Remove drawing" }).click();
    await expect(pp.getByRole("main").getByRole("link", { name: `${CLEAN}.pdf` })).toHaveCount(0);
  }
  await page.context().addCookies((await prep.storageState()).cookies);
  await prep.close();
  await page.goto("/designguard");
  await expect(page.getByRole("button", { name: /^Switch to (dark|light) mode$/ })).toBeVisible();

  const main = page.getByRole("main");

  // 1. Home / Jobs list ------------------------------------------------------------------------------------
  await page.goto("/designguard");
  await expect(main).toBeVisible();
  await caption(page, "1 · DesignGuard home: jobs and work waiting");
  await hold(page, 4000);
  await shot(page, "01-home");
  await smoothScroll(page, 500, 2500);
  await hold(page, 2500);
  await scrollTop(page);
  await page.goto("/jobs");
  const jobLink = main.getByRole("link", { name: CLEAN, exact: true });
  await expect(jobLink).toBeVisible();
  await caption(page, "1 · Jobs list");
  await hold(page, 3000);
  await jobLink.scrollIntoViewIfNeeded();
  await hold(page, 2000);
  await shot(page, "01-jobs");

  // 2. Open a demo job, upload drawings -------------------------------------------------------------------
  await glideClick(page, jobLink);
  await expect(page).toHaveURL(new RegExp(`/jobs/${CLEAN}`));
  await caption(page, "2 · Open a job");
  await hold(page, 3000);
  await page.goto(workspace(CLEAN, "drawings"));
  await caption(page, "2 · Upload the drawing package (PDF or DXF)");
  await hold(page, 1500);
  const link = main.getByRole("link", { name: `${CLEAN}.pdf` });
  if ((await link.count()) === 0) {
    await page.getByLabel("Upload drawings (PDF or DXF)").setInputFiles(path.join(DEMO_DIR, `${CLEAN}.pdf`));
  }
  await expect(link).toBeVisible();
  await link.scrollIntoViewIfNeeded();
  await glideTo(page, link);
  await hold(page, 5000);
  await shot(page, "02-drawings");

  // 3. Run the check ----------------------------------------------------------------------------------------
  await main.getByRole("button", { name: "Review measurements" }).click();
  await expect(page).toHaveURL(/step=measurements/);
  await caption(page, "3 · Measurements read from the drawing");
  await hold(page, 3500);
  await shot(page, "03-measurements");
  await glideClick(page, main.getByRole("link", { name: /^Results/ }));
  await caption(page, "3 · Run the check");
  await hold(page, 1500);
  await glideClick(page, main.getByRole("button", { name: "Run assessment" }));
  await expect(main.getByRole("status").filter({ hasText: /rules checked/ })).toBeVisible({ timeout: 180_000 });
  await caption(page, "3 · Results are in");
  await hold(page, 6000);
  await shot(page, "03-results");

  // 4. Findings list: a job with a real FAIL ----------------------------------------------------------------
  await page.goto(workspace(FAILING, "results"));
  const run = main.getByRole("button", { name: /Run assessment|Run again|Re-run/ }).first();
  if (await run.isVisible().catch(() => false)) await glideClick(page, run);
  await expect(main.getByRole("article").first()).toBeVisible({ timeout: 180_000 });
  await caption(page, "4 · Every finding: rule, clause, requirement, actual, location, action");
  await hold(page, 3500);
  await shot(page, "04-findings-top");
  await smoothScroll(page, 650, 3500);
  await hold(page, 2500);
  await shot(page, "04-findings-mid");
  await smoothScroll(page, 650, 3500);
  await hold(page, 2000);
  await shot(page, "04-findings-low");

  // 5. VERIFY cards only (the demo pack has no VIC job with a REVIEW finding).
  await scrollTop(page);
  await hold(page, 1500);
  const chip = (name: RegExp) => main.getByRole("button", { name }).or(main.getByRole("tab", { name })).or(main.getByRole("radio", { name })).first();
  await caption(page, "Missing or unclear values → VERIFY. It never guesses.");
  await glideClick(page, chip(/^VERIFY\s*\d+/));
  const verify = main.getByRole("article", { name: /: VERIFY$/ }).first();
  await expect(verify).toBeVisible();
  await verify.scrollIntoViewIfNeeded();
  await glideTo(page, verify);
  await hold(page, 6000);
  await shot(page, "05-verify");
  await smoothScroll(page, 500, 2500);
  await hold(page, 3000);
  await glideClick(page, chip(/^All\s*\d+/).or(chip(/^All/)));
  await hold(page, 500);

  // 6. Redline PDF (show the action only; the link opens in a new tab and is not followed) -------------------
  await page.goto(workspace(FAILING, "report"));
  const marked = main.getByRole("link", { name: `Open marked-up ${FAILING}.pdf` });
  await expect(marked).toBeVisible();
  await caption(page, "6 · Marked-up (redline) drawing and PDF report");
  await marked.scrollIntoViewIfNeeded();
  await glideTo(page, marked);
  await hold(page, 3000);
  const res = await page.request.get((await marked.getAttribute("href"))!, { timeout: 120_000 });
  expect(res.headers()["content-type"]).toContain("application/pdf");
  await glideTo(page, main.getByRole("link", { name: "Open PDF report" }));
  await hold(page, 3500);
  await glideTo(page, main.getByRole("link", { name: "Download CSV" }));
  await hold(page, 3000);
  await shot(page, "06-report");

  // 7. Compliance guide report ------------------------------------------------------------------------------
  await page.goto("/designguard/guides");
  await expect(main.getByRole("heading", { level: 1, name: "Compliance guides" })).toBeVisible();
  await caption(page, "7 · Compliance guides: checked figure by figure");
  await hold(page, 3500);
  await shot(page, "07-guides");
  await glideClick(page, main.getByRole("row", { name: /Armadale/ }).getByRole("link", { name: "Open" }).or(main.getByRole("row", { name: /Armadale/ }).getByRole("button", { name: "Open" })));
  await expect(main.getByRole("heading", { level: 1 })).toContainText("Armadale");
  const dl = main.getByRole("button", { name: /Download report \(PDF\)/ }).or(main.getByRole("link", { name: /Download report \(PDF\)/ })).first();
  await expect(dl).toBeVisible();
  await main.getByRole("button", { name: /^All$/ }).click();
  await caption(page, "7 · Each guide figure is checked; the report downloads as a PDF");
  await hold(page, 3500);
  await glideTo(page, dl);
  await hold(page, 4000);
  await shot(page, "07-guide-page");
  await page.goto("/designguard/state-guides");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await caption(page, "7 · State guides: one printable guide per state, built from the rule library");
  await hold(page, 4000);
  await smoothScroll(page, 500, 2500);
  await hold(page, 2500);
  await shot(page, "07-state-guides");

  // 8. Rule library -> a rule page ---------------------------------------------------------------------------
  await page.goto("/designguard/rules");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await caption(page, "8 · Rule library: every rule is versioned and reviewed");
  await hold(page, 3500);
  await shot(page, "08-rules");
  await page.goto("/designguard/rules/VIC/VIC-GRZ-H");
  await expect(main.getByText("VIC-GRZ-H", { exact: true })).toBeVisible();
  await caption(page, "8 · One rule: status, clause, value, corrective action and its source");
  await hold(page, 4500);
  await shot(page, "08-rule-top");
  await smoothScroll(page, 400, 2500);
  await hold(page, 3500);
  await shot(page, "08-rule-page");
  await page.goto("/designguard/sources");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await caption(page, "8 · Sources: the official documents behind the rules");
  await hold(page, 5000);
  await shot(page, "08-sources");

  // 9. Accuracy ------------------------------------------------------------------------------------------------
  await page.goto("/designguard/accuracy");
  await expect(main.getByRole("heading", { name: "Accuracy (Gate 2)" })).toBeVisible();
  const runAcc = main.getByRole("button", { name: "Run accuracy check" });
  if (await runAcc.isVisible().catch(() => false)) {
    await glideClick(page, runAcc);
    await expect(main.getByRole("button", { name: /Running/ })).toBeHidden({ timeout: 240_000 });
    await expect(main.getByText("GATE MET")).toBeVisible({ timeout: 240_000 });
  }
  await expect(main.getByRole("group", { name: "False passes" })).toContainText("0");
  await caption(page, "9 · Accuracy gate: zero false passes");
  await page.evaluate(() => window.scrollTo(0, 0));
  await glideTo(page, main.getByRole("group", { name: "False passes" }));
  await shot(page, "09-accuracy-top");
  await hold(page, 5500);
  await smoothScroll(page, 500, 2500);
  await hold(page, 2500);
  await shot(page, "09-accuracy");

  // 10. Back to the job summary --------------------------------------------------------------------------------
  await page.goto(`/jobs/${CLEAN}`);
  await expect(main.getByRole("heading").first()).toBeVisible();
  await caption(page, "10 · Back on the job: status, findings and sign-off in one place");
  await hold(page, 7000);
  await shot(page, "10-job-summary");

  await expect(page.getByText(/\bcompliant\b/i)).toHaveCount(0);
  await hold(page, 2000);
});
