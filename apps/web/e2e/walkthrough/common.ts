import fs from "node:fs";
import path from "node:path";
import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { glideClick, installCursor } from "./cursor";
import { BLANK_PAGE, caption, installOverlay } from "./overlay";

// Shared by the narrated walkthroughs. Same layout as scripts/walkthrough/videos.mjs: narration in
// scripts/walkthrough/narration/<name>.json; audio/, walkthrough.webm, timeline.json, shots/ in recordings/<name>/.

const WEB = path.resolve(__dirname, "../..");
export type VideoName = "designguard" | "qualitygate";
export type Seg = { id: string; text: string };

export function videoPaths(name: VideoName) {
  const dir = path.join(WEB, "recordings", name);
  return {
    web: WEB,
    dir,
    narration: path.join(WEB, "scripts/walkthrough/narration", `${name}.json`),
    durations: path.join(dir, "audio/durations.json"),
    shots: path.join(dir, "shots"),
    tmp: path.join(dir, "tmp"),
    raw: path.join(dir, "raw"),
    webm: path.join(dir, "walkthrough.webm"),
    timeline: path.join(dir, "timeline.json"),
  };
}

export function loadNarration(name: VideoName): { narration: Seg[]; text: Record<string, string> } {
  const narration: Seg[] = JSON.parse(fs.readFileSync(videoPaths(name).narration, "utf8"));
  return { narration, text: Object.fromEntries(narration.map((s) => [s.id, s.text])) };
}

/** Audio lengths from tts.mjs, or an estimate (2.6 words a second) when the narration has not been made. */
export function durations(name: VideoName, narration: Seg[]): Record<string, number> {
  const file = videoPaths(name).durations;
  const made = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")).segments as Record<string, number>) : {};
  return Object.fromEntries(narration.map((s) => [s.id, made[s.id] ?? Math.round((s.text.split(/\s+/).length / 2.6) * 1000)]));
}

export const hold = (page: Page, ms: number) => page.waitForTimeout(ms);

/** Narration clock: each segment starts after the previous one has finished (audio length + 0.8 s). */
export class Director {
  readonly timeline: { id: string; startMs: number; durMs: number }[] = [];
  private until = 0;
  private starts: Record<string, number> = {};
  constructor(private page: Page, private videoStart: number, private dur: Record<string, number>, private text: Record<string, string>) {}
  async settle(): Promise<void> {
    const wait = this.until - Date.now();
    if (wait > 0) await this.page.waitForTimeout(wait);
  }
  /** Wait until the narration of segment `id` (already started) reaches `word`. */
  async cue(id: string, word: string): Promise<void> {
    if (!this.text[id]?.includes(word)) throw new Error(`"${word}" is not in the ${id} narration`);
    const wait = this.starts[id] + this.at(id, word) - Date.now();
    if (wait > 0) await this.page.waitForTimeout(wait);
  }
  async say(id: string): Promise<number> {
    await this.settle();
    const start = Date.now();
    this.starts[id] = start;
    this.timeline.push({ id, startMs: start - this.videoStart, durMs: this.dur[id] });
    await caption(this.page, this.text[id], start, this.dur[id]);
    this.until = start + this.dur[id] + 800;
    return this.dur[id];
  }
  /** Milliseconds into a segment's audio where `word` is spoken (by text position), a little early. */
  at(id: string, word: string): number {
    const t = this.text[id];
    return Math.max(0, (t.indexOf(word) / t.length) * this.dur[id] - 250);
  }
}

/** Scroll smoothly so an element sits about `offset` px down the screen. */
export async function scrollToEl(page: Page, target: Locator, ms = 1200, offset = 300): Promise<void> {
  const box = await target.boundingBox();
  if (!box) return;
  await smoothScroll(page, box.y - offset, ms);
}
export async function smoothScroll(page: Page, by: number, ms = 1500): Promise<void> {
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
export async function scrollTop(page: Page, ms = 800): Promise<void> {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await page.waitForTimeout(ms);
}

/** Glide to a text's first line, near its start (a full-width block's centre can be empty space). Does not click. */
export async function glideText(page: Page, target: Locator): Promise<void> {
  const p = await target.evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = [...r.getClientRects()].find((x) => x.width > 0) ?? el.getBoundingClientRect();
    return { x: b.left + Math.min(b.width / 2, 200), y: b.top + b.height / 2 };
  });
  await page.mouse.move(p.x, p.y, { steps: 20 });
}

/** Type like a person: glide to the field, then key in the value. */
export async function typeIn(page: Page, field: Locator, value: string, delay = 28): Promise<void> {
  await glideClick(page, field);
  await field.fill("");
  await field.pressSequentially(value, { delay });
}

/** Sign in on camera. The password goes into the masked field and is never logged. */
export async function signIn(page: Page, email: string, password: string): Promise<void> {
  const field = page.getByLabel("Email");
  await expect(field).toBeVisible();
  await typeIn(page, field, email, 32);
  await glideClick(page, page.getByLabel("Password", { exact: true }));
  await page.keyboard.type(password, { delay: 18 });
  await glideClick(page, page.getByRole("button", { name: "Sign in" }));
  await page.waitForURL((u) => u.pathname !== "/signin");
  await expect(page.getByRole("button", { name: /^Switch to (dark|light) mode$/ })).toBeVisible();
}

/** Sign in off camera, in a context of its own (set-up before the recording). */
export async function signInQuietly(
  browser: Browser, email: string, password: string, options: Parameters<Browser["newContext"]>[0] = {},
): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => u.pathname !== "/signin");
  return { ctx, page };
}

/** On the jobs list, hide every row that is not sample data ("(training)" or "(fictional)"): videos show sample data only. */
async function installSampleOnly(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const hide = () => {
      if (location.pathname !== "/jobs") return;
      for (const tr of document.querySelectorAll<HTMLTableRowElement>("main tbody tr")) {
        if (!/\((training|fictional)\)/.test(tr.textContent ?? "")) tr.style.display = "none";
      }
    };
    new MutationObserver(hide).observe(document, { childList: true, subtree: true });
  });
}

/** A recorded 1920×1080 context on the blank walkthrough page, with the cursor and overlays installed. */
export async function startRecording(browser: Browser, name: VideoName): Promise<{ ctx: BrowserContext; page: Page; videoStart: number }> {
  const p = videoPaths(name);
  fs.rmSync(p.raw, { recursive: true, force: true });
  const ctx = await browser.newContext({ recordVideo: { dir: p.raw, size: { width: 1920, height: 1080 } } });
  const page = await ctx.newPage();
  const videoStart = Date.now(); // the video's first frame is the page's creation
  await page.route("**/__walkthrough", (r) => r.fulfill({ contentType: "text/html", body: BLANK_PAGE }));
  await installCursor(page);
  await installOverlay(page);
  await installSampleOnly(page);
  await page.goto("/__walkthrough");
  return { ctx, page, videoStart };
}

/** Write timeline.json (narration offsets for mux.mjs) and save the video. */
export async function finishRecording(name: VideoName, ctx: BrowserContext, page: Page, d: Director, videoStart: number, trimMs: number): Promise<void> {
  const p = videoPaths(name);
  const endMs = Date.now() - videoStart;
  fs.writeFileSync(p.timeline, JSON.stringify({ trimMs: Math.max(0, trimMs), endMs, segments: d.timeline }, null, 2));
  const video = page.video()!;
  await ctx.close();
  await video.saveAs(p.webm);
  fs.rmSync(p.raw, { recursive: true, force: true });
}
