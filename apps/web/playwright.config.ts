import "dotenv/config";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Test-only values; the dev server and the engine get the same service token.
const ENGINE_SERVICE_TOKEN = "e2e-service-token-not-a-secret-0123456789";
const SESSION_SECRET = "e2e-session-secret-not-a-secret-0123456789";

const FILE_STORE = path.join(os.tmpdir(), "rcn-platform-e2e", "files");

export default defineConfig({
  testDir: "e2e",
  // One session per person: parallel sign-ins as the same seeded user would end each other's sessions.
  fullyParallel: false,
  workers: 1,
  // Visual parity screenshots against the old UI are opt-in: npx playwright test --grep @parity
  // (--grep does not lift grepInvert, so the config checks the command line itself)
  grepInvert: process.argv.some((a) => a.includes('@parity')) ? undefined : /@parity/,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  globalSetup: "./e2e/global-setup.ts",
  reporter: [["list"]],
  use: {
    ...devices["Desktop Edge"],
    channel: "msedge",
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "npx next dev -H 127.0.0.1 -p 3100",
      url: "http://127.0.0.1:3100/signin",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        DESIGNGUARD_URL: "http://127.0.0.1:8766",
        ENGINE_SERVICE_TOKEN,
        SESSION_SECRET,
        FILE_STORE_DIR: FILE_STORE,
        COOKIE_SECURE: "false",
      },
    },
    {
      command: "python run.py",
      cwd: "../../services/designguard",
      url: "http://127.0.0.1:8766/",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        DG_PORT: "8766",
        DG_SERVICE_TOKEN: ENGINE_SERVICE_TOKEN,
        DG_DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        DG_FILE_STORE: FILE_STORE,
        DG_DATA: path.join(os.tmpdir(), "rcn-platform-e2e", "designguard"),
      },
    },
  ],
});
