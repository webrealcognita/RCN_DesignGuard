import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Test-only values; the dev server and the engine get the same service token.
const ENGINE_SERVICE_TOKEN = "e2e-service-token-not-a-secret-0123456789";
const SESSION_SECRET = "e2e-session-secret-not-a-secret-0123456789";

const FILE_STORE = path.join(os.tmpdir(), "rcn-platform-e2e", "files");

// Guide, published-rule and reference files live in a fresh temp dir per run (never repo data/). Only the main
// process resets it: Playwright workers load this config again while the engine is running.
const DG_TMP = path.join(os.tmpdir(), "rcn-platform-e2e", "guides");
const REFERENCE_FILE = path.join(DG_TMP, "wa_rcodes_vol1.json");
if (!process.env.TEST_WORKER_INDEX) {
  fs.rmSync(DG_TMP, { recursive: true, force: true });
  fs.mkdirSync(DG_TMP, { recursive: true });
  fs.copyFileSync(path.resolve(__dirname, "../../services/designguard/rules/reference/wa_rcodes_vol1.json"), REFERENCE_FILE);
}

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
        QUALITY_GATE_URL: "http://127.0.0.1:8771",
        ESTIMATING_URL: "http://127.0.0.1:8791",
        INTELLIGENCE_URL: "http://127.0.0.1:8796",
        LAND_TO_HOME_URL: "http://127.0.0.1:8801",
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
        DG_GUIDES: path.join(DG_TMP, "guides"),
        DG_PUBLISHED_RULES: path.join(DG_TMP, "published_rules"),
        DG_REFERENCE_FILE: REFERENCE_FILE,
        DG_REFERENCE_VERIFY_FILE: path.join(DG_TMP, "reference", "wa_rcodes_vol1.verify.json"),
      },
    },
    {
      command: "python run.py",
      cwd: "../../services/quality_gate",
      url: "http://127.0.0.1:8771/api/health",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        QG_PORT: "8771",
        QG_SERVICE_TOKEN: ENGINE_SERVICE_TOKEN,
        QG_DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        QG_FILE_STORE: FILE_STORE,
        QG_PUBLIC_BASE_URL: "http://127.0.0.1:3100",
        // AI off and RDMS in CSV mode, whatever the developer's shell has set.
        QG_AI_GATEWAY_URL: "",
        QG_RDMS_WEBHOOK_URL: "",
      },
    },
    {
      command: "python run.py",
      cwd: "../../services/estimating",
      url: "http://127.0.0.1:8791/api/health",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        EST_PORT: "8791",
        EST_SERVICE_TOKEN: ENGINE_SERVICE_TOKEN,
        EST_DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        EST_AI_GATEWAY_URL: "",
      },
    },
    {
      command: "python run.py",
      cwd: "../../services/intelligence",
      url: "http://127.0.0.1:8796/api/health",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        INTEL_PORT: "8796",
        INTEL_SERVICE_TOKEN: ENGINE_SERVICE_TOKEN,
        INTEL_DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        INTEL_DESIGNGUARD_URL: "http://127.0.0.1:8766",
        INTEL_QUALITY_GATE_URL: "http://127.0.0.1:8771",
        INTEL_ESTIMATING_URL: "http://127.0.0.1:8791",
        INTEL_LAND_TO_HOME_URL: "http://127.0.0.1:8801",
        INTEL_SYNC_MINUTES: "0",
      },
    },
    {
      command: "python run.py",
      cwd: "../../services/land_to_home",
      url: "http://127.0.0.1:8801/api/health",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        L2H_PORT: "8801",
        L2H_SERVICE_TOKEN: ENGINE_SERVICE_TOKEN,
        L2H_DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        L2H_DESIGNGUARD_URL: "http://127.0.0.1:8766",
        L2H_ESTIMATING_URL: "http://127.0.0.1:8791",
        L2H_AI_GATEWAY_URL: "",
      },
    },
  ],
});
