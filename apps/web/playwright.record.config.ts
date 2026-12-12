import { defineConfig, devices } from "@playwright/test";

// Screen recording for the DesignGuard walkthrough. Runs against the Docker stack that is already up on
// http://127.0.0.1:3000 (no webServer). Not part of the normal e2e suite: only *.walkthrough.ts files match.
export default defineConfig({
  testDir: "e2e/walkthrough",
  testMatch: "*.walkthrough.ts",
  outputDir: "recordings",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 15 * 60_000,
  expect: { timeout: 60_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Edge"],
    channel: "msedge",
    baseURL: "http://127.0.0.1:3000",
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    video: { mode: "on", size: { width: 1920, height: 1080 } },
    actionTimeout: 60_000,
    navigationTimeout: 90_000,
    launchOptions: { slowMo: 250 },
  },
});
