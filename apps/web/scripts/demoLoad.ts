/**
 * Load the DesignGuard demo pack: for A1-0101-26 .. A1-0106-26 set the details, store the drawing, register it with the
 * engine and run the assessment, acting as the seeded reviewer. A1-0107-26 stays empty for the live upload.
 * Needs the stack up and DATABASE_URL, FILE_STORE_DIR, DESIGNGUARD_URL, ENGINE_SERVICE_TOKEN.
 * Docker stack: `docker compose --profile demo run --rm demo` (seeds, then loads). Host dev: `npm run demo:load`.
 * Safe to repeat: a job whose engine project already has results is skipped; a partial load is completed.
 * Reset the live-upload job (A1-0107-26) after a rehearsal: `--reset` (or DEMO_RESET=1); it then does nothing else.
 * Start every demo job over: `--reset-all` (or DEMO_RESET=all) clears A1-0101-26 .. A1-0107-26 (engine project, file rows,
 * stored files), then loads A1-0101 .. A1-0106 again and leaves A1-0107 empty. Docker: `DEMO_ARGS=--reset-all`.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../src/lib/db";
import { addStoredDrawing, deleteProject, ensureJobProject, getJobProject, runAssessment, saveJobDetails } from "../src/lib/designguard";
import { actingUser } from "../src/lib/engine";
import { deleteStoredFile, jobFileKey, writeStoredFile } from "../src/lib/fileStore";

const LOAD_REFS = ["A1-0101-26", "A1-0102-26", "A1-0103-26", "A1-0104-26", "A1-0105-26", "A1-0106-26"];
const LIVE_REF = "A1-0107-26";
const DRAWINGS = process.env.DEMO_DRAWINGS ?? path.resolve(process.cwd(), "../../services/designguard/samples/demo");
const DETAILS = {
  council: "sample-city-council",
  estate: "riverbend-estate",
  client: "demo-builder",
  zone: "GRZ1",
  overlays: [] as string[],
  density_code: "",
  building_class: "1a",
  building_type: "single-dwelling",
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

  if (process.argv.includes("--reset") || process.env.DEMO_RESET === "1") {
    await resetJobs([LIVE_REF], user);
    return;
  }
  if (process.argv.includes("--reset-all") || process.env.DEMO_RESET === "all") await resetJobs([...LOAD_REFS, LIVE_REF], user);
  for (const ref of LOAD_REFS) {
    const job = await db.job.findUnique({ where: { jobRef: ref }, include: { files: true } });
    if (!job) throw new Error(`Job ${ref} not found: run \`npm run db:seed\` first.`);
    const like = { jobRef: ref, title: job.title, state: job.state, address: job.address, suburb: job.suburb, lot: job.lot };
    const existing = await getJobProject(ref, user);
    if (existing?.results) {
      console.log(`${ref}: already loaded, skipped`);
      continue;
    }
    await saveJobDetails(like, DETAILS, user);
    const project = await ensureJobProject(like, user);

    const name = `${ref}.pdf`;
    let row = job.files.find((f) => f.name === name);
    if (!row) {
      const bytes = await readFile(path.join(DRAWINGS, name));
      const id = randomUUID();
      const key = jobFileKey(ref, id);
      await writeStoredFile(key, new Uint8Array(bytes));
      row = await db.file.create({
        data: { id, jobId: job.id, key, name, size: bytes.length, contentType: "application/pdf", uploadedById: reviewer.id },
      });
    }
    if (!project.files.length) await addStoredDrawing(project.id, row.id, row.key, name, user);
    const r = await runAssessment(project.id, user);
    console.log(`${ref}: ${r.outcome_text}`);
  }
}

/** Make demo jobs empty again: engine project, core File rows and stored bytes. */
async function resetJobs(refs: string[], user: ReturnType<typeof actingUser>): Promise<void> {
  for (const ref of refs) {
    const job = await db.job.findUnique({ where: { jobRef: ref }, include: { files: true } });
    if (!job) throw new Error(`Job ${ref} not found: run \`npm run db:seed\` first.`);
    const project = await getJobProject(ref, user);
    if (project) await deleteProject(project.id, user);
    for (const f of job.files) await deleteStoredFile(f.key);
    await db.file.deleteMany({ where: { jobId: job.id } });
    console.log(`${ref}: reset${ref === LIVE_REF ? ", ready for the live upload" : ""}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
