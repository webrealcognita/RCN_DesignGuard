import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// The clean demo job: A1-0107-26 stays empty in the demo pack so the drawing is uploaded live.
const REF = "A1-0107-26";
const DRAWING = `../../services/designguard/samples/demo/${REF}.pdf`;
const DRAWING_NAME = `${REF}.pdf`;
const workspace = (step?: string) => `/jobs/${REF}/designguard${step ? `?step=${step}` : ""}`;

test("drafter runs the full flow on the clean demo job and gets 'No breaches found'", async ({ page }) => {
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
  await expect(main.getByText("No breaches found against the configured rules").first()).toBeVisible();
  await expect(main.getByRole("article", { name: /: (FAIL|REVIEW|VERIFY)$/ })).toHaveCount(0);
  await expect(page.getByText(/compliant/i)).toHaveCount(0);

  // Report
  await main.getByRole("link", { name: /^Report/ }).click();
  const pdf = main.getByRole("link", { name: "Open PDF report" });
  await expect(pdf).toBeVisible();
  const res = await page.request.get((await pdf.getAttribute("href"))!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
});
