/**
 * Delete EVERY job (the seeded and demo samples, and anything created since) to start clean: for each job its
 * DesignGuard engine project, Quality Gate markup rounds, estimates and concept estimates, Land-to-Home lot assessments, stored drawing files and core File rows, then the job rows themselves (revision children
 * first) and the activity entries that point at a job. Keeps users, roles, permissions, customers, clients,
 * compliance guides and rules. Prints what it deleted.
 * Refuses to run without `--yes`. Needs DATABASE_URL, FILE_STORE_DIR, DESIGNGUARD_URL, QUALITY_GATE_URL, ESTIMATING_URL, LAND_TO_HOME_URL, ENGINE_SERVICE_TOKEN.
 * Host: `npx tsx --conditions=react-server scripts/clearJobs.ts --yes`.
 * Docker stack: `docker compose --profile demo build demo`, then
 * `docker compose --profile demo run --rm demo sh -c "npx tsx --conditions=react-server scripts/clearJobs.ts --yes"`.
 * Note: the demo service's default command seeds the sample jobs again; this command bypasses it.
 */
import "dotenv/config";
import { db } from "../src/lib/db";
import { deleteProject, getJobProject } from "../src/lib/designguard";
import { actingUser } from "../src/lib/engine";
import { deleteJobEstimates } from "../src/lib/est";
import { deleteStoredFile } from "../src/lib/fileStore";
import { deleteJobAssessments } from "../src/lib/l2h";
import { deleteJobRounds } from "../src/lib/qg";

async function main(): Promise<void> {
  if (!process.argv.includes("--yes")) {
    throw new Error("Refusing to delete every job without --yes.");
  }
  const reviewer = await db.user.findUnique({
    where: { email: "reviewer@rcn.test" },
    include: { role: { include: { permissions: true } } },
  });
  if (!reviewer) throw new Error("Reviewer user not found: run `npm run db:seed` first (it is the acting user for the engine).");
  const user = actingUser({
    userId: reviewer.id,
    name: reviewer.name,
    permissions: reviewer.role.permissions.map((p) => p.permissionKey),
  } as Parameters<typeof actingUser>[0]);

  const jobs = await db.job.findMany({ include: { files: true }, orderBy: { jobRef: "asc" } });
  let projects = 0;
  let rounds = 0;
  let files = 0;
  for (const job of jobs) {
    const project = await getJobProject(job.jobRef, user);
    if (project) {
      await deleteProject(project.id, user);
      projects++;
    }
    const keys = await deleteJobRounds(job.jobRef, user);
    for (const k of keys) await deleteStoredFile(k);
    if (keys.length) rounds++;
    await deleteJobEstimates(job.jobRef, user);
    await deleteJobAssessments(job.jobRef, user);
    for (const f of job.files) await deleteStoredFile(f.key);
    files += (await db.file.deleteMany({ where: { jobId: job.id } })).count;
    console.log(`${job.jobRef}: cleared`);
  }
  // Revision children reference their parent (revisionOfId): detach, then delete everything.
  await db.job.updateMany({ data: { revisionOfId: null } });
  const deleted = await db.job.deleteMany();
  const activity = await db.auditLog.deleteMany({ where: { jobRef: { not: null } } });
  console.log(
    `Deleted ${deleted.count} jobs, ${projects} DesignGuard projects, Quality Gate rounds on ${rounds} jobs, ${files} file rows, ${activity.count} job activity entries.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
