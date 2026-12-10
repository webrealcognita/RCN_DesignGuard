import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { PERMISSIONS, PERMISSION_KEYS, type Permission } from "../src/lib/permissions";

export function assertSeedPassword(pw: string | undefined): string {
  if (!pw || pw.length < 12) throw new Error("SEED_PASSWORD must be at least 12 characters");
  return pw;
}

const ROLES: { key: string; name: string; permissions: Permission[] }[] = [
  { key: "reviewer", name: "Reviewer", permissions: PERMISSION_KEYS },
  {
    key: "drafter",
    name: "Drafter",
    permissions: ["jobs.view", "jobs.create", "designguard.view", "designguard.assess", "designguard.rules.edit", "qg.view"],
  },
  { key: "estimator", name: "Estimator", permissions: ["jobs.view"] },
];

const USERS = [
  { email: "reviewer@rcn.test", name: "Riley Reviewer (training)", role: "reviewer" },
  { email: "drafter@rcn.test", name: "Dana Drafter (training)", role: "drafter" },
  { email: "estimator@rcn.test", name: "Eli Estimator (training)", role: "estimator" },
];

/** Demo jobs A1-0101-26 .. A1-0107-26; the drawings come from services/designguard/samples/demo (see scripts/demoLoad.ts). */
export const DEMO_REFS = ["A1-0101-26", "A1-0102-26", "A1-0103-26", "A1-0104-26", "A1-0105-26", "A1-0106-26", "A1-0107-26"];
const DEMO_JOBS = [
  "Setback infringement",
  "Excessive building height",
  "Site coverage over the limit",
  "Missing measurements",
  "Conflicting drawing information",
  "Incorrect or missing design details",
  "Clean package",
];

export async function seed(db: PrismaClient, password: string): Promise<void> {
  for (const key of PERMISSION_KEYS) {
    await db.permission.upsert({
      where: { key },
      update: { label: PERMISSIONS[key] },
      create: { key, label: PERMISSIONS[key] },
    });
  }

  const roleIds: Record<string, string> = {};
  for (const r of ROLES) {
    const role = await db.role.upsert({
      where: { key: r.key },
      update: { name: r.name },
      create: { key: r.key, name: r.name },
    });
    roleIds[r.key] = role.id;
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({
      data: r.permissions.map((permissionKey) => ({ roleId: role.id, permissionKey })),
    });
  }

  for (const u of USERS) {
    const passwordHash = await hashPassword(password);
    await db.user.upsert({
      where: { email: u.email },
      update: { name: u.name, roleId: roleIds[u.role], passwordHash, active: true },
      create: { email: u.email, name: u.name, roleId: roleIds[u.role], passwordHash },
    });
  }

  const one = await db.customer.upsert({
    where: { name: "Sample Builder One (training)" },
    update: {},
    create: { name: "Sample Builder One (training)" },
  });
  const two = await db.customer.upsert({
    where: { name: "Sample Builder Two (training)" },
    update: {},
    create: { name: "Sample Builder Two (training)" },
  });

  const clientFor = async (name: string, customerId: string) =>
    (await db.client.findFirst({ where: { name, customerId } })) ??
    (await db.client.create({ data: { name, customerId } }));
  const alex = await clientFor("Alex Sample (training)", one.id);
  const jordan = await clientFor("Jordan Example (training)", two.id);

  const home1 = {
    customerId: one.id,
    clientId: alex.id,
    address: "Lot 12 Example Street",
    suburb: "Sampleton",
    state: "WA",
    postcode: "6999",
    lot: "12",
  };
  const base = await db.job.upsert({
    where: { jobRef: "A1-0001-26" },
    update: {},
    create: { jobRef: "A1-0001-26", title: "Single storey home (training)", ...home1 },
  });
  await db.job.upsert({
    where: { jobRef: "A1-0001-26-AV1" },
    update: {},
    create: {
      jobRef: "A1-0001-26-AV1",
      title: "Single storey home amendment 1 (training)",
      ...home1,
      revisionOfId: base.id,
      revisionKind: "amendment",
    },
  });
  await db.job.upsert({
    where: { jobRef: "A1-0002-26" },
    update: {},
    create: {
      jobRef: "A1-0002-26",
      title: "Double storey home (training)",
      customerId: two.id,
      clientId: jordan.id,
      address: "Lot 7 Training Avenue",
      suburb: "Demoville",
      state: "VIC",
      postcode: "3999",
      lot: "7",
    },
  });

  // Demo pack: one job per Bill's section 4B case, plus a clean job for the live upload.
  const demoCustomer = await db.customer.upsert({
    where: { name: "Demo Builder Co (training)" },
    update: {},
    create: { name: "Demo Builder Co (training)" },
  });
  const casey = await clientFor("Casey Demo (training)", demoCustomer.id);
  for (const [i, title] of DEMO_JOBS.entries()) {
    const lot = String(101 + i);
    await db.job.upsert({
      where: { jobRef: DEMO_REFS[i] },
      update: {},
      create: {
        jobRef: DEMO_REFS[i],
        title: `${title} (training)`,
        customerId: demoCustomer.id,
        clientId: casey.id,
        address: `Lot ${lot} Example Court`,
        suburb: "Riverbend",
        state: "VIC",
        postcode: "3999",
        lot,
      },
    });
  }
}

async function main(): Promise<void> {
  const password = assertSeedPassword(process.env.SEED_PASSWORD);
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    await seed(db, password);
    console.log("Seeded training data.");
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
