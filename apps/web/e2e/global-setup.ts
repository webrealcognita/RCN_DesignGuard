import { execSync } from "node:child_process";
import { resetTestDatabase } from "../tests/setup/resetDb";
import { E2E_PASSWORD } from "./helpers";

// Fresh e2e database for every run: migrate, empty the core tables, seed the training users and jobs.
// Seeding runs in a tsx child process: Playwright loads this file as CommonJS, and the generated Prisma client is ESM-only.
export default async function globalSetup(): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set");
  await resetTestDatabase(url);
  execSync("npx prisma db seed", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, SEED_PASSWORD: E2E_PASSWORD },
  });
}
