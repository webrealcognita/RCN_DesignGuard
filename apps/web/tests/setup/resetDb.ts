import { execSync } from "node:child_process";
import pg from "pg";

export function assertTestDatabase(url: string): string {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!/_(test|e2e)$/.test(name)) {
    throw new Error(`Refusing to reset database ${name}: only *_test or *_e2e databases`);
  }
  return name;
}

/** Apply migrations, then empty every table in the core schema. Never touches non-test databases. */
export async function resetTestDatabase(url: string): Promise<void> {
  assertTestDatabase(url);
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'core' and table_type = 'BASE TABLE' and table_name <> '_prisma_migrations'`,
    );
    if (rows.length > 0) {
      const list = rows.map((r) => `"core"."${r.table_name}"`).join(", ");
      await client.query(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
    }
  } finally {
    await client.end();
  }
}
