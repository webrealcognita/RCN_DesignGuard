/**
 * Load the DesignGuard demo pack: for A1-0101-26 .. A1-0106-26 set the details, store the drawing, register it with the
 * engine and run the assessment, acting as the seeded reviewer. A1-0107-26 stays empty for the live upload.
 * Needs the stack up and DATABASE_URL, FILE_STORE_DIR, DESIGNGUARD_URL, ENGINE_SERVICE_TOKEN (apps/web/.env).
 * Run with `npm run demo:load`. Safe to repeat: a job that already has files is skipped.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../src/lib/db";
import { addStoredDrawing, ensureJobProject, runAssessment, saveJobDetails } from "../src/lib/designguard";
import { actingUser } from "../src/lib/engine";
import { jobFileKey, writeStoredFile } from "../src/lib/fileStore";

const LOAD_REFS = ["A1-0101-26", "A1-0102-26", "A1-0103-26", "A1-0104-26", "A1-0105-26", "A1-0106-26"];
const DRAWINGS = path.resolve(process.cwd(), "../../services/designguard/samples/demo");
const DETAILS = {
  council: "sample-city-council",
  estate: "riverbend-estate",
  client: "demo-builder",
  zone: "GRZ1",
  overlays: [] as string[],
  density_code: "",
  drafter: "Dana Drafter (training)",
  revision: "B",
};

async function main(): Promise<void> {
  const reviewer = await db.user.findUnique({
    where: { email: "reviewer@rcn.test" },
    include: { role: { include: { permissions: true } } },
  });
  if (!reviewer) throw new Error("Reviewer user not found: run `npm run db:seed` first.");
  const user = actingUser({
    userId: reviewer.id,
    name: reviewer.name,
    permissions: reviewer.role.permissions.map((p) => p.permissionKey),
  } as Parameters<typeof actingUser>[0]);

  for (const ref of LOAD_REFS) {
    const job = await db.job.findUnique({ where: { jobRef: ref }, include: { files: { select: { id: true } } } });
    if (!job) throw new Error(`Job ${ref} not found: run \`npm run db:seed\` first.`);
    if (job.files.length) {
      console.log(`${ref}: already loaded, skipped`);
      continue;
    }
    const like = { jobRef: ref, title: job.title, state: job.state, address: job.address, suburb: job.suburb, lot: job.lot };
    await saveJobDetails(like, DETAILS, user);
    const project = await ensureJobProject(like, user);

    const name = `${ref}.pdf`;
    const bytes = await readFile(path.join(DRAWINGS, name));
    const id = randomUUID();
    const key = jobFileKey(ref, id);
    await writeStoredFile(key, new Uint8Array(bytes));
    await db.file.create({
      data: { id, jobId: job.id, key, name, size: bytes.length, contentType: "application/pdf", uploadedById: reviewer.id },
    });
    await addStoredDrawing(project.id, id, key, name, user);
    const r = await runAssessment(project.id, user);
    console.log(`${ref}: ${r.outcome_text}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
