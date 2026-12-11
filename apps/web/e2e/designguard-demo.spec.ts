import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// The engine reads and annotates PDFs: allow for slow runs on a busy machine.
test.setTimeout(180_000);

// The clean demo job: A1-0107-26 stays empty in the demo pack so the drawing is uploaded live.
const REF = "A1-0107-26";
const DRAWING = `../../services/designguard/samples/demo/${REF}.pdf`;
const DRAWING_NAME = `${REF}.pdf`;
const workspace = (step?: string) => `/jobs/${REF}/designguard${step ? `?step=${step}` : ""}`;

test("drafter runs the full flow on the clean demo job and gets 'Review required' for the items the drawing cannot show", async ({ page }) => {
  await signInAs(page, "drafter@rcn.test");

  // Details
  await page.goto(workspace());
  const main = page.getByRole("main");
  for (const [label, option] of [
    ["Council", /Sample City Council/],
    ["Estate", /Riverbend Estate/],
    ["Client", /Demo Builder/i],
    ["Zone", /^GRZ1$/],
  ] as const) {
    await main.getByRole("combobox", { name: new RegExp(`^${label}`) }).click();
    await page.getByRole("option", { name: option }).click();
  }
  await main.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Details saved. Upload the drawings next.")).toBeVisible();

  // Drawings
  await page.goto(workspace("drawings"));
  await page.getByLabel("Upload drawings (PDF or DXF)").setInputFiles(DRAWING);
  await expect(main.getByRole("link", { name: DRAWING_NAME })).toBeVisible();

  // Measurements
  await main.getByRole("button", { name: "Review measurements" }).click();
  await expect(page).toHaveURL(/\?step=measurements$/);
  await expect(main.getByRole("row", { name: /^Site area/ })).toContainText(DRAWING_NAME);
  await expect(main.getByRole("row", { name: /^Building height/ })).toContainText(DRAWING_NAME);

  // Results
  await main.getByRole("link", { name: /^Results/ }).click();
  await main.getByRole("button", { name: "Run assessment" }).click();
  await expect(main.getByRole("status").filter({ hasText: /rules checked/ })).toBeVisible();
  // VIC-A2-1 is always VERIFY: a zone schedule can set a larger street setback and DesignGuard has no schedule data.
  await expect(main.getByText(/^Review required - /).first()).toBeVisible();
  await expect(main.getByRole("article", { name: /: (FAIL|REVIEW)$/ })).toHaveCount(0);
  // The street setback needs the neighbours; the drawing shows no garden area or private open space (VERIFY).
  await expect(main.getByRole("article", { name: /: VERIFY$/ })).toHaveCount(3);
  await expect(main.getByRole("article", { name: /Minimum front street setback: VERIFY$/ })).toHaveCount(1);
  await expect(main.getByRole("article", { name: /Minimum garden area - General Residential Zone: VERIFY$/ })).toHaveCount(1);
  await expect(main.getByRole("article", { name: /Private open space \(minimum area\): VERIFY$/ })).toHaveCount(1);
  await expect(page.getByText(/compliant/i)).toHaveCount(0);

  // Report
  await main.getByRole("link", { name: /^Report/ }).click();
  const pdf = main.getByRole("link", { name: "Open PDF report" });
  await expect(pdf).toBeVisible();
  // VERIFY findings block the ready-for-issue sign-off
  await expect(main.getByText("Not ready for issue yet")).toBeVisible();
  await expect(main.getByText(/Clear 3 VERIFY finding\(s\)/)).toBeVisible();
  await expect(main.getByRole("button", { name: "Sign off as ready for issue" })).toHaveCount(0);
  const res = await page.request.get((await pdf.getAttribute("href"))!, { timeout: 120_000 });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
});

test("reviewer loads the setback job, creates an action from its FAIL finding and closes it on the board", async ({ page }) => {
  const SET = "A1-0101-26";
  const api = (p = "") => `/api/jobs/${SET}/designguard${p}`;
  await signInAs(page, "reviewer@rcn.test");
  const put = await page.request.put(api(), {
    data: { council: "sample-city-council", estate: "riverbend-estate", client: "demo-builder", zone: "GRZ1", overlays: [] },
  });
  expect(put.ok()).toBe(true);
  const post = await page.request.post(api("/files"), {
    multipart: {
      file: { name: `${SET}.pdf`, mimeType: "application/pdf", buffer: fs.readFileSync(`../../services/designguard/samples/demo/${SET}.pdf`) },
    },
  });
  expect(post.ok()).toBe(true);

  await page.goto(`/jobs/${SET}/designguard?step=results`);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Run assessment" }).click();
  const card = main.getByRole("article", { name: /: FAIL$/ });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Create tracked action" }).click();
  await page.getByRole("button", { name: "Drafting team" }).click();
  await page.getByRole("button", { name: "Create action" }).click();
  await expect(card.getByText("Tracked on Actions board")).toBeVisible({ timeout: 60_000 });

  await page.goto("/designguard/actions");
  const act = main.locator("article[data-action-id]").filter({ hasText: "RB-3.1" }).filter({ hasText: SET });
  await expect(act).toBeVisible();
  for (const stage of ["Sign-off", "Closed"]) {
    await act.getByRole("combobox", { name: /^Stage for / }).click();
    await page.getByRole("option", { name: stage }).click();
  }
  await expect(act.getByText("Signed off by Riley Reviewer (training)")).toBeVisible();
});
