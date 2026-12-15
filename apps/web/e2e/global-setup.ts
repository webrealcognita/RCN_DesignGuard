import { execSync } from "node:child_process";
import pg from "pg";
import { assertTestDatabase, resetTestDatabase } from "../tests/setup/resetDb";
import { E2E_PASSWORD } from "./helpers";

// Fresh e2e database for every run: migrate, empty the core tables, seed the training users and jobs.
// Seeding runs in a tsx child process: Playwright loads this file as CommonJS, and the generated Prisma client is ESM-only.
export default async function globalSetup(): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set");
  await resetTestDatabase(url);
  await resetEngineTables(url);
  execSync("npx prisma db seed", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, SEED_PASSWORD: E2E_PASSWORD },
  });
}

/** The engines create their schemas on start; empty them when they exist (same _e2e name guard). */
export async function resetEngineTables(url: string): Promise<void> {
  assertTestDatabase(url);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      "DO $$ BEGIN IF to_regclass('designguard.projects') IS NOT NULL THEN TRUNCATE designguard.projects, designguard.activity RESTART IDENTITY CASCADE; END IF; " +
        "IF to_regclass('designguard.rule_versions') IS NOT NULL THEN TRUNCATE designguard.rule_versions, designguard.accuracy_runs RESTART IDENTITY CASCADE; END IF; " +
        "IF to_regclass('quality_gate.rounds') IS NOT NULL THEN TRUNCATE quality_gate.rounds, quality_gate.events RESTART IDENTITY CASCADE; END IF; " +
        "IF to_regclass('quality_gate.accuracy_runs') IS NOT NULL THEN TRUNCATE quality_gate.accuracy_runs CASCADE; END IF; " +
        "IF to_regclass('quality_gate.kb_entries') IS NOT NULL THEN TRUNCATE quality_gate.kb_entries CASCADE; END IF; " +
        "IF to_regclass('quality_gate.measure_targets') IS NOT NULL THEN TRUNCATE quality_gate.measure_targets; END IF; " +
        "IF to_regclass('estimating.estimates') IS NOT NULL THEN TRUNCATE estimating.estimates, estimating.rate_libraries, " +
        "estimating.rapid_projects CASCADE; END IF; " +
        "IF to_regclass('intelligence.entries') IS NOT NULL THEN TRUNCATE intelligence.entries, intelligence.module_sync, " +
        "intelligence.sync_runs RESTART IDENTITY; END IF; " +
        "IF to_regclass('land_to_home.assessments') IS NOT NULL THEN TRUNCATE land_to_home.history, land_to_home.assessments, " +
        "land_to_home.catalogues RESTART IDENTITY CASCADE; END IF; END $$;",
    );
  } finally {
    await client.end();
  }
}
