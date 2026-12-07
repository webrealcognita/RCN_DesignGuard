import fs from "node:fs";
import { expect, type Page } from "@playwright/test";

const DRAWING = "../../services/designguard/samples/RCN_training_drawings.pdf";
const DRAWING_NAME = "RCN_training_drawings.pdf";

export const VIC = "A1-0002-26";
export const jobApi = (path = "") => `/api/jobs/${VIC}/designguard${path}`;

export const VARIANTS = [
  { name: "1440-light", viewport: { width: 1440, height: 900 }, colorScheme: "light" },
  { name: "1440-dark", viewport: { width: 1440, height: 900 }, colorScheme: "dark" },
  { name: "390-light", viewport: { width: 390, height: 844 }, colorScheme: "light" },
] as const;

/** VIC job with council/estate/client, the training drawing and a fresh assessment, made through the platform routes. */
export async function assessedVic(page: Page): Promise<void> {
  const vic = await (await page.request.get(jobApi())).json();
  if (!vic.project?.council) {
    const put = await page.request.put(jobApi(), {
      data: { council: "sample-city-council", estate: "riverbend-estate", client: "demo-builder", overlays: [] },
    });
    expect(put.ok()).toBe(true);
  }
  const again = await (await page.request.get(jobApi())).json();
  if (!again.project?.files?.length) {
    const post = await page.request.post(jobApi("/files"), {
      multipart: { file: { name: DRAWING_NAME, mimeType: "application/pdf", buffer: fs.readFileSync(DRAWING) } },
    });
    expect(post.ok()).toBe(true);
  }
  expect((await page.request.put(jobApi("/measurements"), { data: {} })).ok()).toBe(true);
  expect((await page.request.post(jobApi("/assess"))).ok()).toBe(true);
}

/** Create a tracked action from the first FAIL finding; returns its id and rule id. */
export async function trackFirstFail(page: Page, owner: string): Promise<{ id: string; rule: string }> {
  const proj = await (await page.request.get(jobApi())).json();
  const fail = proj.project.results.findings.find((f: { status: string }) => f.status === "FAIL");
  expect(fail, "the training drawing yields a FAIL finding").toBeTruthy();
  const res = await page.request.post(jobApi("/actions"), { data: { fid: fail.fid, owner } });
  expect(res.ok()).toBe(true);
  const a = await res.json();
  return { id: a.id, rule: fail.rule_id };
}
