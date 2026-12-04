import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

const DRAWING = "../../services/designguard/samples/RCN_training_drawings.pdf";

test("reviewer uploads the training drawing and runs an assessment", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs/A1-0001-26");
  await expect(page.getByRole("heading", { name: "DesignGuard" })).toBeVisible();
  await expect(page.getByText("No drawings uploaded yet.")).toBeVisible();
  await page.getByLabel("Upload drawing (PDF or DXF)").setInputFiles(DRAWING);
  await expect(page.getByText("RCN_training_drawings.pdf")).toBeVisible();
  await page.getByRole("button", { name: "Run assessment" }).click();
  await expect(page.getByText(/Action required|Review required|No breaches found against the configured rules/)).toBeVisible();
  await expect(page.getByText(/compliant/i)).toHaveCount(0);
});

test("estimator does not see the DesignGuard panel", async ({ page }) => {
  await signInAs(page, "estimator@rcn.test");
  await page.goto("/jobs/A1-0001-26");
  await expect(page.getByText("A1-0001-26").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "DesignGuard" })).toHaveCount(0);
});

test("upload of a non-drawing shows the reason", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs/A1-0001-26");
  await page.getByLabel("Upload drawing (PDF or DXF)").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a drawing"),
  });
  await expect(page.getByText("Upload a PDF or DXF drawing.")).toBeVisible();
});
