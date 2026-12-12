import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { glideClick, glideTo, installCursor } from "./cursor";
import { BLANK_PAGE, caption, card, cardOut, installOverlay, introScene, outroScene, preview, previewOut, roleCard, rolesScene, type RoleTile } from "./overlay";

// Narrated, role-based DesignGuard walkthrough (CEO video). `npm run video:designguard` makes the narration first
// (recordings/audio), records this, then muxes (scripts/walkthrough/mux.mjs). Without narration it still runs, with
// holds estimated from the text. Writes recordings/walkthrough.webm, recordings/timeline.json and recordings/shots/.
// Secrets are read at runtime from the repo-root .env and never printed or logged.
dotenv.config({ path: path.resolve(__dirname, "../../../../.env"), quiet: true });

const WEB = path.resolve(__dirname, "../..");
const REC = path.join(WEB, "recordings");
const SHOTS = path.join(REC, "shots");
const TMP = path.join(REC, "tmp");
const DEMO_PDF = path.resolve(WEB, "../../services/designguard/samples/demo/A1-0106-26.pdf"); // FAIL + VERIFY findings

// The job the Design Manager creates on camera. Deleted and made again on every take (only when its title matches).
const JOB = {
  ref: "A1-0108-26", title: "Single storey home, Lot 108 (training)", customer: "Demo Builder Co (training)",
  address: "Lot 108 Example Court", suburb: "Riverbend", postcode: "3999", lot: "108",
};
// The rule change: wording of a corrective action only (never a limit), alternating between two takes.
const RULE = { library: "demo-builder", id: "DB-02" };
const WORDING = [
  "Change ceiling heights to the builder's 2550 mm standard unless the client has approved a variation.",
  "Raise ceiling heights to the builder's 2550 mm standard unless the client has approved a variation.",
];
const USERS = {
  manager: { email: "manager@rcn.test", name: "Morgan Manager (training)" },
  drafting: { email: "drafting@rcn.test", name: "Drew Drafting (training)" },
  qa: { email: "qa@rcn.test", name: "Quinn QA Reviewer (training)" },
};
const ROLE_TILES: RoleTile[] = [
  { icon: "manager", name: "Design Manager", does: "Sets up jobs and compliance guides; proposes rule changes" },
  { icon: "drafting", name: "Drafting Team", does: "Uploads drawings, runs the check, fixes what it finds" },
  { icon: "qa", name: "QA Reviewer", does: "Approves rule changes and signs work off" },
  { icon: "admin", name: "Administrator", does: "Controls who can do what" },
];

type Seg = { id: string; text: string };
const NARRATION: Seg[] = JSON.parse(fs.readFileSync(path.join(WEB, "scripts/walkthrough/narration.json"), "utf8"));
const TEXT = Object.fromEntries(NARRATION.map((s) => [s.id, s.text]));

/** Audio lengths from tts.mjs, or an estimate (2.6 words a second) when the narration has not been made. */
function durations(): Record<string, number> {
  const file = path.join(REC, "audio/durations.json");
  const made = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")).segments as Record<string, number>) : {};
  return Object.fromEntries(NARRATION.map((s) => [s.id, made[s.id] ?? Math.round((s.text.split(/\s+/).length / 2.6) * 1000)]));
}

const hold = (page: Page, ms: number) => page.waitForTimeout(ms);
const workspace = (step?: string) => `/jobs/${JOB.ref}/designguard${step ? `?step=${step}` : ""}`;

/** Narration clock: each segment starts after the previous one has finished (audio length + 0.8 s). */
class Director {
  readonly timeline: { id: string; startMs: number; durMs: number }[] = [];
  private until = 0;
  constructor(private page: Page, private videoStart: number, private dur: Record<string, number>) {}
  async settle(): Promise<void> {
    const wait = this.until - Date.now();
    if (wait > 0) await this.page.waitForTimeout(wait);
  }
  async say(id: string): Promise<number> {
    await this.settle();
    const start = Date.now();
    this.timeline.push({ id, startMs: start - this.videoStart, durMs: this.dur[id] });
    await caption(this.page, TEXT[id], start, this.dur[id]);
    this.until = start + this.dur[id] + 800;
    return this.dur[id];
  }
}

/** Scroll smoothly so an element sits about a third down the screen. */
async function scrollToEl(page: Page, target: Locator, ms = 1200): Promise<void> {
  const box = await target.boundingBox();
  if (!box) return;
  await smoothScroll(page, box.y - 300, ms);
}
async function smoothScroll(page: Page, by: number, ms = 1500): Promise<void> {
  await page.evaluate(
    ([dy, dur]) =>
      new Promise<void>((resolve) => {
        const start = performance.now();
        let done = 0;
        const step = (now: number) => {
          const t = Math.min(1, (now - start) / dur);
          const target = dy * (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
          window.scrollBy(0, target - done);
          done = target;
          if (t < 1) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      }),
    [by, ms] as const,
  );
}

/** Type like a person: glide to the field, then key in the value. */
async function typeIn(page: Page, field: Locator, value: string, delay = 28): Promise<void> {
  await glideClick(page, field);
  await field.fill("");
  await field.pressSequentially(value, { delay });
}

/** A MUI select: open it, then pick the option. */
async function choose(page: Page, select: Locator, option: RegExp): Promise<void> {
  await glideClick(page, select);
  await glideClick(page, page.getByRole("option", { name: option }).first());
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

/** First page that is not past the end, rendered to a PNG data URL for the preview overlay. */
function pdfPage(pdf: Buffer, name: string, pageNo: number): string {
  fs.mkdirSync(TMP, { recursive: true });
  const src = path.join(TMP, `${name}.pdf`);
  const png = path.join(TMP, `${name}.png`);
  fs.writeFileSync(src, pdf);
  execFileSync("python", [path.join(WEB, "scripts/walkthrough/pdf2png.py"), src, png, String(pageNo), "2000"], { stdio: "pipe" });
  return `data:image/png;base64,${fs.readFileSync(png).toString("base64")}`;
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  const field = page.getByLabel("Email");
  await expect(field).toBeVisible();
  await typeIn(page, field, email, 32);
  await glideClick(page, page.getByLabel("Password", { exact: true }));
  await page.keyboard.type(password, { delay: 18 }); // masked field; never logged
  await glideClick(page, page.getByRole("button", { name: "Sign in" }));
  await page.waitForURL((u) => u.pathname !== "/signin");
  await expect(page.getByRole("button", { name: /^Switch to (dark|light) mode$/ })).toBeVisible();
}

/**
 * Unrecorded set-up as the administrator: remove the job from an earlier take (only if it is the walkthrough's own),
 * settle any rule change an earlier take left open, make sure there is an accuracy run, and pick this take's wording.
 */
async function prepare(browser: Browser, password: string): Promise<string> {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto("/signin");
  await p.getByLabel("Email").fill("reviewer@rcn.test");
  await p.getByLabel("Password", { exact: true }).fill(password);
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.waitForURL((u) => u.pathname !== "/signin");

  await p.goto(`/jobs/${JOB.ref}`);
  const pm = p.getByRole("main");
  const missing = pm.getByRole("heading", { name: "No job with that reference." });
  const h1el = pm.getByRole("heading", { level: 1 }).first();
  await expect(missing.or(h1el)).toBeVisible();
  if (!(await missing.isVisible())) {
    const h1 = (await h1el.textContent())?.trim();
    if (h1 !== JOB.title) throw new Error(`${JOB.ref} exists and is not the walkthrough job ("${h1}"); not deleting it.`);
    const del = await p.request.delete(`/api/jobs/${JOB.ref}`);
    expect(del.ok(), "delete the walkthrough job from the last take").toBe(true);
  }

  const api = `/api/designguard/rules/${RULE.library}/${RULE.id}`;
  type Version = { version: number; status: string; log: unknown[] };
  const detail = async () => (await (await p.request.get(api)).json()) as { rule: { corrective_action?: string }; versions: Version[] };
  let open = (await detail()).versions.find((v) => v.status === "draft" || v.status === "reviewed");
  if (open?.status === "draft") {
    expect((await p.request.post(`${api}/versions/${open.version}/submit`, { data: { expected_log: open.log.length } })).ok()).toBe(true);
    open = (await detail()).versions.find((v) => v.version === open!.version);
  }
  if (open) expect((await p.request.post(`${api}/versions/${open.version}/validate`, { data: { expected_log: open.log.length } })).ok()).toBe(true);
  const current = (await detail()).rule.corrective_action;

  const runs = (await (await p.request.get("/api/designguard/accuracy/runs")).json()) as { summary?: { gate_met?: boolean } }[];
  if (!runs[0]?.summary?.gate_met) {
    const run = await p.request.post("/api/designguard/accuracy/runs", { timeout: 300_000 });
    expect(run.ok()).toBe(true);
  }
  await ctx.close();
  return current === WORDING[1] ? WORDING[0] : WORDING[1];
}

test("DesignGuard walkthrough for the CEO: roles, intro and outro", async ({ browser }) => {
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error("SEED_PASSWORD missing from the repo-root .env");
  fs.rmSync(SHOTS, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const dur = durations();
  const wording = await prepare(browser, password);
  fs.mkdirSync(TMP, { recursive: true });
  const upload = path.join(TMP, `${JOB.ref}.pdf`);
  fs.copyFileSync(DEMO_PDF, upload);

  const rawDir = path.join(REC, "raw");
  fs.rmSync(rawDir, { recursive: true, force: true });
  const ctx = await browser.newContext({ recordVideo: { dir: rawDir, size: { width: 1920, height: 1080 } } });
  const page = await ctx.newPage();
  const videoStart = Date.now(); // the video's first frame is the page's creation
  await page.route("**/__walkthrough", (r) => r.fulfill({ contentType: "text/html", body: BLANK_PAGE }));
  await installCursor(page);
  await installOverlay(page);
  await page.goto("/__walkthrough");
  const d = new Director(page, videoStart, dur);
  const shot = (name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const main = page.getByRole("main");
  const share = (id: string, word: string) => Math.max(0, (TEXT[id].indexOf(word) / TEXT[id].length) * dur[id] - 250);

  // Intro -------------------------------------------------------------------------------------------------------
  await card(page, introScene());
  const introAt = Date.now() - videoStart;
  await hold(page, 1400);
  await d.say("intro");
  await hold(page, 3500);
  await shot("00-intro");
  await d.settle();
  await card(page, rolesScene(ROLE_TILES, ["Design Manager", "Drafting Team", "QA Reviewer", "administrator"].map((w) => share("roles", w) + 600)));
  await hold(page, 600);
  await d.say("roles");
  await d.settle();
  await shot("01-roles");

  // Design Manager: job, then compliance guides -------------------------------------------------------------
  await card(page, roleCard("manager", "Design Manager", "Sets up jobs and compliance guides", USERS.manager.name));
  await hold(page, 2600);
  await shot("02-role-card");
  await page.goto("/signin");
  await cardOut(page);
  await hold(page, 800);
  await signIn(page, USERS.manager.email, password);
  await glideClick(page, page.getByRole("link", { name: "Jobs", exact: true }).first());
  await expect(main.getByRole("heading", { name: "Jobs", level: 1 })).toBeVisible();
  await glideClick(page, main.getByRole("button", { name: "New job" }));
  await d.say("manager-job");
  await typeIn(page, page.getByLabel("Job number"), JOB.ref);
  await page.getByLabel("Title").fill(JOB.title);
  await page.getByLabel("Customer name").fill(JOB.customer);
  await page.getByLabel("Address").fill(JOB.address);
  await page.getByLabel("Suburb").fill(JOB.suburb);
  await page.getByLabel("Postcode").fill(JOB.postcode);
  await typeIn(page, page.getByLabel("Lot (optional)"), JOB.lot, 40);
  await shot("03-manager-new-job");
  await glideClick(page, main.getByRole("button", { name: "Create job" }));
  await expect(page).toHaveURL(`/jobs/${JOB.ref}`);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(JOB.title);
  await hold(page, 500);
  await glideClick(page, main.getByRole("link", { name: "Open DesignGuard" }));
  await expect(page.locator("#dg-council")).toBeVisible();
  await scrollToEl(page, page.locator("#dg-council"), 900);
  await choose(page, page.locator("#dg-council"), /Sample City Council/);
  await choose(page, page.locator("#dg-estate"), /Riverbend Estate/);
  await choose(page, page.locator("#dg-client"), /Demo Builder/);
  await choose(page, page.locator("#dg-zone"), /GRZ1/);
  await glideClick(page, main.getByRole("button", { name: "Save details" }));
  await expect(page.getByText(/Details saved/)).toBeVisible();
  await hold(page, 500);
  await shot("04-manager-details");

  await glideClick(page, page.getByRole("link", { name: "DesignGuard", exact: true }).first());
  await d.say("manager-guide");
  await glideClick(page, main.getByRole("link", { name: "Compliance guides" }).or(page.getByRole("tab", { name: "Compliance guides" })).first());
  await expect(main.getByRole("heading", { level: 1, name: "Compliance guides" })).toBeVisible();
  await hold(page, 500);
  const row = main.getByRole("row", { name: /Armadale/ });
  await glideClick(page, row.getByRole("link", { name: "Open" }).or(row.getByRole("button", { name: "Open" })).first());
  await expect(main.getByRole("heading", { level: 1 })).toContainText("Armadale");
  const gid = page.url().split("/").pop()!.split("?")[0];
  await main.getByRole("button", { name: /^All$/ }).click();
  await hold(page, 900);
  await smoothScroll(page, 420, 1600);
  await hold(page, 600);
  await shot("05-manager-guide");
  const dl = main.getByRole("button", { name: /Download report \(PDF\)/ }).or(main.getByRole("link", { name: /Download report \(PDF\)/ })).first();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await hold(page, 700);
  await glideTo(page, dl);
  const guidePdf = await page.request.get(`/api/designguard/guides/${gid}/report.pdf`, { timeout: 120_000 });
  expect(guidePdf.headers()["content-type"]).toContain("application/pdf");
  await preview(page, pdfPage(await guidePdf.body(), "guide-report", 1), "Guide report (PDF) · in the compliance team's format");
  await hold(page, 3200);
  await shot("06-guide-report");
  await d.settle();
  await previewOut(page);
  await hold(page, 500);

  // Drafting Team: upload, run, findings, VERIFY, redline -----------------------------------------------------
  await glideClick(page, page.getByRole("button", { name: "Sign out" }));
  await page.waitForURL(/\/signin/);
  await card(page, roleCard("drafting", "Drafting Team", "Uploads drawings and fixes what the check finds", USERS.drafting.name));
  await hold(page, 2300);
  await cardOut(page);
  await hold(page, 600);
  await signIn(page, USERS.drafting.email, password);
  await glideClick(page, page.getByRole("link", { name: "Jobs", exact: true }).first());
  const jobLink = main.getByRole("link", { name: JOB.ref, exact: true });
  await expect(jobLink).toBeVisible();
  await glideClick(page, jobLink);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(JOB.title);
  await d.say("drafter-upload");
  await hold(page, 500);
  await page.goto(workspace("drawings"));
  const upArea = page.getByLabel("Upload drawings (PDF or DXF)");
  await hold(page, 400);
  await glideTo(page, main.getByText(/Upload drawings/).first());
  await hold(page, 600);
  await upArea.setInputFiles(upload);
  const drawing = main.getByRole("link", { name: `${JOB.ref}.pdf` });
  await expect(drawing).toBeVisible({ timeout: 120_000 });
  await glideTo(page, drawing);
  await hold(page, 1500);
  await shot("07-drafter-upload");
  await d.settle();

  await glideClick(page, main.getByRole("button", { name: "Review measurements" }));
  await expect(page).toHaveURL(/step=measurements/);
  await d.say("drafter-run");
  await hold(page, 1200);
  await smoothScroll(page, 520, 2200);
  await hold(page, 1600);
  await shot("08-drafter-measurements");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await hold(page, 600);
  await glideClick(page, main.getByRole("link", { name: /^Results/ }));
  await glideClick(page, main.getByRole("button", { name: "Run assessment" }));
  await expect(main.getByRole("status").filter({ hasText: /rules checked/ })).toBeVisible({ timeout: 180_000 });
  const fail = main.getByRole("article", { name: /: FAIL$/ }).first();
  await expect(fail).toBeVisible({ timeout: 60_000 });
  await hold(page, 1200);
  await shot("09-drafter-results");
  await d.settle();

  await scrollToEl(page, fail, 1200);
  await d.say("findings");
  const fact = (label: string) => fail.getByText(label, { exact: true }).first();
  for (const label of ["Clause", "Required", "Design", "Location", "Corrective action"]) {
    await glideTo(page, fact(label));
    await hold(page, 900);
  }
  await shot("10-drafter-finding");
  await d.settle();
  await glideClick(page, fail.getByRole("button", { name: "Create tracked action" }));
  const dialog = page.getByRole("dialog");
  await glideClick(page, dialog.getByRole("button", { name: "Drafting team" }));
  await glideClick(page, dialog.getByRole("button", { name: "Create action" }));
  await expect(fail.getByRole("link", { name: "Tracked on Actions board" })).toBeVisible();
  await hold(page, 900);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await hold(page, 700);
  const chip = (name: RegExp) => main.getByRole("button", { name }).or(main.getByRole("tab", { name })).or(main.getByRole("radio", { name })).first();
  await glideClick(page, chip(/^VERIFY\s*\d+/));
  const verify = main.getByRole("article", { name: /Private open space.*: VERIFY$/ }).first();
  await expect(verify).toBeVisible();
  await d.say("verify");
  await scrollToEl(page, verify, 1000);
  await glideTo(page, verify.getByText("Design", { exact: true }).first());
  await hold(page, 1600);
  await glideTo(page, verify.getByText("Location", { exact: true }).first());
  await hold(page, 1000);
  await shot("11-drafter-verify");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await hold(page, 800);
  await glideTo(page, main.getByText(/breaches of validated rules found/).first());
  await d.settle();
  await glideClick(page, chip(/^All\s*\d+/));

  await glideClick(page, main.getByRole("link", { name: /^Report/ }));
  const marked = main.getByRole("link", { name: `Open marked-up ${JOB.ref}.pdf` });
  await expect(marked).toBeVisible();
  await d.say("redline");
  await scrollToEl(page, marked, 900);
  await glideTo(page, marked);
  const redline = await page.request.get((await marked.getAttribute("href"))!, { timeout: 120_000 });
  expect(redline.headers()["content-type"]).toContain("application/pdf");
  await preview(page, pdfPage(await redline.body(), "redline", 2), `Marked-up drawing · ${JOB.ref}.pdf`);
  await hold(page, 3200);
  await shot("12-drafter-redline");
  await previewOut(page);
  await hold(page, 500);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await glideTo(page, main.getByRole("link", { name: "Open PDF report" }));
  await d.settle();

  // Design Manager: propose a rule change ---------------------------------------------------------------------
  await glideClick(page, page.getByRole("button", { name: "Sign out" }));
  await page.waitForURL(/\/signin/);
  await card(page, roleCard("manager", "Design Manager", "Proposes rule changes", USERS.manager.name));
  await hold(page, 2300);
  await cardOut(page);
  await hold(page, 600);
  await signIn(page, USERS.manager.email, password);
  await page.goto(`/designguard/rules/${RULE.library}/${RULE.id}`);
  await expect(main.getByText(RULE.id, { exact: true })).toBeVisible();
  const action = page.locator("#rule-field-corrective_action");
  await scrollToEl(page, action, 1000);
  await d.say("manager-rule");
  await glideClick(page, action);
  await page.keyboard.press("Control+A");
  await action.pressSequentially(wording, { delay: 6 });
  await typeIn(page, page.locator("#rule-note"), "Clearer wording for the drafting team.", 14);
  await glideClick(page, main.getByRole("button", { name: "Save change" }));
  await expect(main.getByText(/^Open change: version \d+$/)).toBeVisible();
  await glideClick(page, main.getByRole("button", { name: "Submit for validation" }));
  await expect(main.getByText("Awaiting validation").first()).toBeVisible();
  const openCard = main.getByText(/^Open change: version \d+$/);
  await scrollToEl(page, openCard, 900);
  await glideTo(page, main.getByText(/corrective_action/).first());
  await hold(page, 600);
  await shot("13-manager-rule");
  await d.settle();

  // QA Reviewer: validate, close the action, accuracy ----------------------------------------------------------
  await glideClick(page, page.getByRole("button", { name: "Sign out" }));
  await page.waitForURL(/\/signin/);
  await card(page, roleCard("qa", "QA Reviewer", "Validates rule changes and signs work off", USERS.qa.name));
  await hold(page, 2300);
  await cardOut(page);
  await hold(page, 600);
  await signIn(page, USERS.qa.email, password);
  await page.goto("/designguard/rules");
  await d.say("qa-validate");
  await glideClick(page, main.getByRole("button", { name: /^Open change \d+$/ }));
  const pending = main.getByRole("row", { name: new RegExp(RULE.id) });
  await expect(pending).toContainText("Change pending");
  await glideClick(page, pending.getByRole("link").first());
  await expect(main.getByRole("button", { name: "Validate" })).toBeVisible();
  await scrollToEl(page, main.getByText(/^Open change: version \d+$/), 1000);
  await glideTo(page, main.getByText(/corrective_action/).first());
  await hold(page, 1200);
  await glideClick(page, main.getByRole("button", { name: "Validate" }));
  await expect(main.getByText("Change pending")).toHaveCount(0);
  const history = main.getByText(new RegExp(`validated by ${USERS.qa.name.replace(/[()]/g, "\\$&")}`)).first();
  await expect(history).toBeVisible();
  await scrollToEl(page, history, 1200);
  await glideTo(page, history);
  await hold(page, 1200);
  await shot("14-qa-validate");
  await d.settle();

  await glideClick(page, main.getByRole("link", { name: "Actions" }).or(page.getByRole("tab", { name: "Actions" })).first());
  const actionCard = main.locator("article", { has: page.getByRole("link", { name: JOB.ref }) }).first();
  await expect(actionCard).toBeVisible();
  await d.say("qa-signoff");
  await glideClick(page, actionCard.getByRole("combobox", { name: /^Stage for / }));
  await glideClick(page, page.getByRole("option", { name: "Closed" }));
  await expect(actionCard.getByText(`Signed off by ${USERS.qa.name}`)).toBeVisible();
  await glideTo(page, actionCard.getByRole("link", { name: JOB.ref }));
  await hold(page, 1200);
  await shot("15-qa-signoff");
  await d.settle();

  await glideClick(page, main.getByRole("link", { name: "Accuracy" }).or(page.getByRole("tab", { name: "Accuracy" })).first());
  await expect(main.getByRole("heading", { name: "Accuracy (Gate 2)" })).toBeVisible();
  await expect(main.getByText("GATE MET")).toBeVisible();
  await expect(main.getByRole("group", { name: "False passes" })).toContainText("0");
  await d.say("accuracy");
  await glideTo(page, main.getByText("GATE MET"));
  await hold(page, 1500);
  await glideTo(page, main.getByRole("group", { name: "False passes" }));
  await hold(page, 1500);
  await shot("16-qa-accuracy");
  await expect(page.getByText(/\bcompliant\b/i)).toHaveCount(0);
  await d.settle();

  // Outro -------------------------------------------------------------------------------------------------------
  await card(page, outroScene(["Fewer", "faster", "clear audit"].map((w) => share("outro", w) + 500), share("outro", "Next") + 500));
  await hold(page, 500);
  await d.say("outro");
  await hold(page, Math.min(dur.outro, 9000));
  await shot("17-outro");
  await d.settle();
  await hold(page, 1500);

  const end = Date.now() - videoStart;
  fs.writeFileSync(path.join(REC, "timeline.json"), JSON.stringify({ trimMs: Math.max(0, introAt - 100), endMs: end, segments: d.timeline }, null, 2));
  const video = page.video()!;
  await ctx.close();
  await video.saveAs(path.join(REC, "walkthrough.webm"));
  fs.rmSync(rawDir, { recursive: true, force: true });
});
