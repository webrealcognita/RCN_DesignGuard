import { defineConfig, devices } from "@playwright/test";

// Screen recordings for the narrated walkthroughs (npm run record:designguard / record:qualitygate pick one file).
// Runs against the Docker stack that is already up on http://127.0.0.1:3000 (no webServer). Not part of the normal e2e
// suite: only *.walkthrough.ts files match. Each walkthrough records its own video (recordings/<name>/walkthrough.webm)
// so it knows when the video starts; Playwright's output folder is cleaned on every run, so it is kept apart from
// recordings/<name>/ and the finished MP4s.
export default defineConfig({
  testDir: "e2e/walkthrough",
  testMatch: "*.walkthrough.ts",
  outputDir: "recordings/test-output",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 20 * 60_000,
  expect: { timeout: 60_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Edge"],
    channel: "msedge",
    baseURL: "http://127.0.0.1:3000",
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    colorScheme: "light",
    video: "off",
    actionTimeout: 60_000,
    navigationTimeout: 90_000,
    launchOptions: { slowMo: 80 },
  },
});
