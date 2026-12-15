import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { expect, test, type Browser, type Locator } from "@playwright/test";
import { Director, durations, finishRecording, glideText, hold, loadNarration, scrollToEl, signIn, signInQuietly, startRecording, videoPaths } from "./common";
import { glideClick, glideTo } from "./cursor";
import { card, cardOut, introScene, outroScene, preview, previewOut, roleCard, rolesScene, type Brand, type RoleTile } from "./overlay";

// Narrated, role-based AI Quality Gate walkthrough (CEO video). `npm run video:qualitygate` makes the narration
// (recordings/qualitygate/audio), records this, then muxes (scripts/walkthrough/mux.mjs qualitygate).
// View only: it opens the closed demo round, the client link, the knowledge base, AI accuracy and pilot measures, and
// never presses a button that changes anything (no AI runs, approvals, sign-offs, targets or entries).
// Secrets are read at runtime from the repo-root .env and never printed or logged.
dotenv.config({ path: path.resolve(__dirname, "../../../../.env"), quiet: true });

const NAME = "qualitygate";
const PATHS = videoPaths(NAME);
const { narration: NARRATION, text: TEXT } = loadNarration(NAME);

// The closed demo round (fictional data); its page and client link are found at run time.
const ROUND = { ref: "A1-0108-26", label: "A1-0108-26 · R1", title: "QG demo — Lot 14 Sample Estate (training)" };
const KB = { draft: "Revision cloud and next revision letter on every changed sheet", reviewed: "Garage door width dimensioned on every floor plan" };
const USERS = {
  intake: { email: "intake@rcn.test", name: "Intake (training)" },
  manager: { email: "manager@rcn.test", name: "Morgan Manager (training)" },
  drafting: { email: "drafting@rcn.test", name: "Drew Drafting (training)" },
  qa: { email: "qa@rcn.test", name: "Quinn QA Reviewer (training)" },
};
const QG: Brand = {
  product: "Quality Gate",
  title: "AI Quality Gate",
  tagline: "Every client markup, from the first redline to the final sign-off",
  mark: "gate",
  rolesTitle: "Who takes part",
  outcomes: [["list", "Every change accounted for"], ["person", "Every decision made by a person"], ["trail", "A full record ready for RDMS"]],
  next: "Next: <b>RDMS integration</b> · alongside <b>DesignGuard</b>",
};
const ROLE_TILES: RoleTile[] = [
  { icon: "intake", name: "Intake Coordinator", does: "Logs the markup and gets the client's approval" },
  { icon: "manager", name: "Design Manager", does: "Plans the work and leads the review as Team Leader" },
  { icon: "drafting", name: "Drafting Team", does: "Makes the changes, with the time recorded" },
  { icon: "qa", name: "QA Reviewer", does: "Gives the independent final check" },
  { icon: "client", name: "Client", does: "Approves the scope through a secure link" },
];

/**
 * Unrecorded set-up as the Intake Coordinator: find the round, read its client link from the approval request and
 * take a picture of that message for the client segment. Reads only.
 */
async function prepare(browser: Browser, password: string): Promise<{ roundUrl: string; clientLink: string; emailPng: string }> {
  const { ctx, page } = await signInQuietly(browser, USERS.intake.email, password, { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  await page.goto("/quality-gate");
  const link = page.getByRole("main").getByRole("link").filter({ hasText: ROUND.label }).first();
  await expect(link).toBeVisible();
  const roundUrl = (await link.getAttribute("href"))!;
  await page.goto(roundUrl);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(ROUND.title);
  await page.getByRole("tab", { name: /^Client messages/ }).click();
  const message = page.locator("#qg-panel-messages li").filter({ hasText: "Approval request" }).first();
  await expect(message).toContainText("Client approved via the link");
  const clientLink = (await message.innerText()).match(/\/client\/approve\/[\w-]+/)?.[0];
  if (!clientLink) throw new Error("No client approval link in the approval request");
  await message.locator("pre").evaluate((el) => { (el as HTMLElement).style.maxHeight = "none"; });
  const png = await message.screenshot();
  await ctx.close();
  return { roundUrl, clientLink, emailPng: `data:image/png;base64,${png.toString("base64")}` };
}

test("Quality Gate walkthrough for the CEO: roles, intro and outro", async ({ browser }) => {
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error("SEED_PASSWORD missing from the repo-root .env");
  fs.rmSync(PATHS.shots, { recursive: true, force: true });
  fs.mkdirSync(PATHS.shots, { recursive: true });
  const dur = durations(NAME, NARRATION);
  const prep = await prepare(browser, password);

  const { ctx, page, videoStart } = await startRecording(browser, NAME);
  const d = new Director(page, videoStart, dur, TEXT);
  const shot = (name: string) => page.screenshot({ path: path.join(PATHS.shots, `${name}.png`) });
  const main = page.getByRole("main");
  const tabs = page.locator("#qg-tabs");
  const rows = page.getByRole("list", { name: "Change register" }).getByRole("listitem");
  const noCompliant = () => expect(page.getByText(/\bcompliant\b/i)).toHaveCount(0);

  const openTab = async (name: RegExp) => {
    const t = page.getByRole("tab", { name });
    await glideClick(page, t);
    await expect(t).toHaveAttribute("aria-selected", "true");
    await hold(page, 500);
  };
  const toTabs = () => scrollToEl(page, tabs, 1000, 90);
  const home = async () => {
    await glideClick(page, page.getByRole("link", { name: "Quality Gate", exact: true }).first());
    await expect(main.getByRole("heading", { name: "Markup rounds", level: 1 })).toBeVisible();
    await hold(page, 500);
  };
  const roundOpen = async () => {
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(ROUND.title);
    await hold(page, 700);
  };
  const signOut = async () => {
    await glideClick(page, page.getByRole("button", { name: "Sign out" }));
    await page.waitForURL(/\/signin/);
  };
  /** Role title card, then sign in on camera (to `next`, else the default page); the sidebar must show the role's user. */
  const enter = async (user: keyof typeof USERS, html: string, shotName: string, next?: string) => {
    await card(page, html);
    await hold(page, 2100);
    await shot(shotName);
    await page.goto(next ? `/signin?next=${encodeURIComponent(next)}` : "/signin");
    await cardOut(page);
    await hold(page, 700);
    await signIn(page, USERS[user].email, password);
    await expect(page.getByText(USERS[user].name, { exact: true }).first()).toBeVisible();
  };
  const glideAll = async (id: string, steps: [string, Locator][]) => {
    for (const [word, target] of steps) {
      await d.cue(id, word);
      // The demo round's AI output varies from run to run: a target it did not produce is skipped, not failed.
      if (await target.count()) await glideText(page, target);
    }
  };

  // Intro -------------------------------------------------------------------------------------------------------
  await card(page, introScene(QG));
  const introAt = Date.now() - videoStart;
  await hold(page, 1400);
  await d.say("intro");
  await hold(page, 3500);
  await shot("00-intro");
  await d.settle();
  const named = ["Intake Coordinator", "Design Manager", "Drafting Team", "QA Reviewer", "And the client"];
  await card(page, rolesScene(ROLE_TILES, named.map((w) => d.at("roles", w) + 600), QG));
  await hold(page, 600);
  await d.say("roles");
  await d.settle();
  await shot("01-roles");

  // Intake Coordinator: the round, the change register, the scan and the AI's suggestions --------------------------
  await enter("intake", roleCard("intake", "Intake Coordinator", "Logs the markup and gets the client's approval", USERS.intake.name, QG), "02-role-intake");
  await home();
  await glideClick(page, main.locator(`a[href="${prep.roundUrl}"]`).first());
  await roundOpen();
  await openTab(/^Documents/);
  await d.say("intake-register");
  await glideText(page, main.getByText(ROUND.label, { exact: true }).first());
  await hold(page, 600);
  await glideText(page, page.locator("#qg-panel-documents").getByText("original_markup_DEMO.pdf").first());
  await d.cue("intake-register", "Every redline");
  await openTab(/^Change register/);
  await toTabs();
  const first = rows.first();
  await glideAll("intake-register", [
    ["with its sheet", first.getByText("Sheet 1", { exact: true })],
    ["the file it came", first.getByText("original_markup_DEMO.pdf", { exact: false }).first()],
    ["what the client", first.getByText("Confirm bedroom door swing meets client instruction", { exact: true })],
  ]);
  await shot("03-intake-register");
  await noCompliant();
  await d.say("intake-scan");
  const suggested = main.getByRole("region", { name: "Suggested by AI" });
  await glideText(page, first.getByText("From scan", { exact: true }));
  await glideAll("intake-scan", [
    ["comments", first.getByText("PDF annotation: Text", { exact: false }).first()],
    ["redline notes", rows.nth(1).getByText(/REDLINE:/).first()],
    ["The AI reads", suggested.getByText("Suggested by AI", { exact: true })],
    ["only a suggestion", suggested.getByText("The AI may be wrong", { exact: false })],
    ["add or dismiss", suggested.getByText(/\d+ dismissed/).first()],
  ]);
  await shot("04-intake-scan");
  await d.settle();

  // Design Manager: the AI task plan ----------------------------------------------------------------------------
  await signOut();
  await enter("manager", roleCard("manager", "Design Manager", "Plans the work and leads the review", USERS.manager.name, QG), "05-role-manager", prep.roundUrl);
  await roundOpen();
  await openTab(/^Change register/);
  const plan = main.getByRole("region", { name: "AI task plan", exact: true });
  await scrollToEl(page, plan, 1500, 100);
  await d.say("manager-plan");
  const table = plan.getByRole("table", { name: "AI task plan by change" });
  await glideText(page, table.getByRole("columnheader", { name: "Instruction" }));
  await hold(page, 500);
  await glideText(page, table.getByRole("row").nth(1).getByRole("cell").nth(3));
  await glideAll("manager-plan", [
    ["reviewed knowledge", plan.getByText(/^Reviewed knowledge sent as reference/).first()],
    ["asks a question", table.getByRole("columnheader", { name: "Question" })],
  ]);
  await hold(page, 900);
  await glideText(page, plan.getByText("Questions for the client or Team Leader", { exact: true }));
  await shot("06-manager-plan");
  await d.settle();

  // Client: the approval request and the link (no sign-in; the demo link is already used) ------------------------
  await signOut();
  await card(page, roleCard("client", "Client", "Approves the scope through a secure link", null, QG));
  await hold(page, 1200);
  await page.goto(prep.clientLink);
  await expect(page.getByText("A decision is already recorded")).toBeVisible();
  await hold(page, 1200);
  await shot("07-role-client");
  await preview(page, prep.emailPng, "Approval request · prepared for the client");
  await cardOut(page);
  await hold(page, 900);
  await d.say("client-approval");
  await d.cue("client-approval", "until the client approves");
  await hold(page, 500);
  await shot("08-client-email");
  await previewOut(page);
  await hold(page, 700);
  await glideText(page, page.getByText("A decision is already recorded"));
  await hold(page, 1200);
  await glideText(page, page.getByText(/it works once/).first());
  await shot("09-client-link");
  await d.settle();

  // Drafting Team: time, changes done, the AI instruction rating; then the quality check -------------------------
  await enter("drafting", roleCard("drafting", "Drafting Team", "Makes the changes, with the time recorded", USERS.drafting.name, QG), "10-role-drafting", prep.roundUrl);
  await roundOpen();
  await openTab(/^Time & RDMS/);
  await d.say("drafter");
  await glideTo(page, main.getByRole("list", { name: "Time entries" }).getByRole("listitem").first());
  await d.cue("drafter", "marks each change");
  await openTab(/^Change register/);
  await toTabs();
  await glideText(page, first.getByText(/^Done by/).first());
  await d.cue("drafter", "records whether");
  await glideText(page, first.getByText("the AI instruction needed rewriting", { exact: false }).first());
  await shot("11-drafter");
  await d.settle();

  await scrollToEl(page, tabs, 600, 90);
  await openTab(/^Quality check/);
  const change1 = page.locator("#qg-panel-checks li").filter({ hasText: "Change 1: compare with the client redline" }).first();
  await scrollToEl(page, change1, 1200, 150);
  await d.say("check");
  await glideAll("check", [
    ["second opinion", change1.getByText(/^AI opinion:/).first()],
    ["against the revised", change1.getByText(/^Compared:/).first()],
    ["a person makes", change1.getByText(/^QA\/QC evidence/).first()],
  ]);
  await shot("12-check");
  await noCompliant();
  await d.settle();

  // Design Manager as Team Leader: the AI handover and the decision ----------------------------------------------
  await signOut();
  await enter("manager", roleCard("manager", "Design Manager", "Leads the review as Team Leader", USERS.manager.name, QG), "13-role-lead", prep.roundUrl);
  await roundOpen(); // a closed round opens on Sign-off
  await expect(page.getByRole("tab", { name: /^Sign-off/ })).toHaveAttribute("aria-selected", "true");
  const handover = main.getByRole("region", { name: "AI Team Leader handover" });
  await scrollToEl(page, handover, 1200, 110);
  await d.say("lead");
  await glideText(page, handover.getByText("AI Team Leader handover", { exact: true }));
  await hold(page, 500);
  await glideTo(page, handover.getByRole("list", { name: "Open checks" }));
  const leadCard = main.getByRole("region", { name: "Team Leader", exact: true });
  await d.cue("lead", "then approves");
  await scrollToEl(page, leadCard, 1000, 480);
  await glideText(page, leadCard.getByText(/^Team Leader approved/).first());
  await shot("14-lead");
  await noCompliant();
  await d.settle();

  // QA Reviewer: sign-off and the completion message; then knowledge, accuracy, measures ---------------------------
  await signOut();
  await enter("qa", roleCard("qa", "QA Reviewer", "Gives the independent final check", USERS.qa.name, QG), "15-role-qa", prep.roundUrl);
  await roundOpen();
  const qaCard = main.getByRole("region", { name: "QA/QC", exact: true });
  await scrollToEl(page, qaCard, 1400, 480);
  await d.say("qa");
  await glideText(page, qaCard.getByText(/^Independent of the Team Leader/).first());
  await hold(page, 500);
  await glideText(page, qaCard.getByText(/^QA\/QC approved/).first());
  await d.cue("qa", "and the completion");
  await scrollToEl(page, tabs, 700, 90);
  await openTab(/^Client messages/);
  const completion = page.locator("#qg-panel-messages li").filter({ hasText: "Completion message" }).first();
  await glideText(page, completion.getByText("Sent", { exact: true }));
  await glideText(page, completion.getByText(/^Recorded as sent by/).first());
  await shot("16-qa");
  await d.settle();

  await home();
  await glideClick(page, main.getByRole("link", { name: "Knowledge base" }));
  await expect(main.getByRole("heading", { name: "Knowledge base", level: 1 })).toBeVisible();
  const entries = main.getByRole("list", { name: "Knowledge entries" });
  await hold(page, 400);
  await d.say("knowledge");
  await glideAll("knowledge", [
    ["client standards", entries.getByText(/^Client standard ·/).first()],
    ["regional requirements", entries.getByText(/^Regional requirement ·/).first()],
    ["past errors", entries.getByText(/^Historical error ·/).first()],
  ]);
  await d.cue("knowledge", "A second person");
  await glideClick(page, entries.getByRole("link", { name: KB.draft }));
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(KB.draft);
  await glideText(page, main.getByText(/^Not sent to the AI/).first());
  await hold(page, 700);
  await glideText(page, main.getByText("Not reviewed", { exact: true }));
  await shot("17-kb-draft");
  await d.cue("knowledge", "each client's");
  await page.goBack();
  await glideClick(page, entries.getByRole("link", { name: KB.reviewed }));
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(KB.reviewed);
  await glideText(page, main.getByText(/^Sent to the AI as reference only/).first());
  await hold(page, 300);
  await glideText(page, main.getByText("Sample Builder Pty Ltd (fictional)", { exact: true }).first());
  await shot("18-kb-reviewed");
  await noCompliant();
  await d.settle();

  await home();
  await glideClick(page, main.getByRole("link", { name: "AI accuracy" }));
  await expect(main.getByRole("heading", { name: "AI accuracy (synthetic test set)", level: 1 })).toBeVisible();
  await expect(main.getByText("Gate not met").first()).toBeVisible();
  await hold(page, 400);
  await d.say("accuracy");
  await glideText(page, main.getByText(/fictional markups with a known answer key/).first());
  const gate = main.getByRole("status", { name: "Gate" }).first();
  await glideAll("accuracy", [
    ["zero silent misses", gate.getByText(/^\d+ silent miss/).first()],
    ["The local model", main.getByText("AI assist: local model on this machine", { exact: true }).first()],
    ["does not meet it", gate.getByText("Gate not met", { exact: true })],
  ]);
  await shot("19-accuracy");
  await noCompliant();
  await d.settle();

  await home();
  await glideClick(page, main.getByRole("link", { name: "Pilot measures" }));
  await expect(main.getByRole("heading", { name: "Pilot measures", level: 1 })).toBeVisible();
  const measures = main.getByRole("table");
  await scrollToEl(page, measures, 1200, 170);
  await d.say("measures");
  const measure = (name: string) => measures.getByRole("row").filter({ hasText: name }).first().getByText(name, { exact: true });
  await glideAll("measures", [
    ["silent misses", measure("No silent misses")],
    ["task accuracy", measure("Task accuracy")],
    ["false alarms", measure("False alarms")],
    ["turnaround", measure("Turnaround")],
    ["time capture", measure("Time capture")],
    ["each against a target", measures.getByRole("columnheader", { name: "Target" })],
  ]);
  await hold(page, 700);
  await glideText(page, measures.getByText("To agree", { exact: true }).first());
  await shot("20-measures");
  await d.settle();

  // Outro -------------------------------------------------------------------------------------------------------
  await card(page, outroScene(["Every change", "every decision", "a full record"].map((w) => d.at("outro", w) + 500), d.at("outro", "Next") + 500, QG));
  await hold(page, 500);
  await d.say("outro");
  await hold(page, Math.min(dur.outro, 9000));
  await shot("21-outro");
  await d.settle();
  await hold(page, 1500);

  await finishRecording(NAME, ctx, page, d, videoStart, introAt - 100);
});

