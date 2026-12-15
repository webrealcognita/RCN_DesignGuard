import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteProject, getJobProject } from "@/lib/designguard";
import { err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { deleteJobEstimates } from "@/lib/est";
import { deleteJobAssessments } from "@/lib/l2h";
import { deleteStoredFile } from "@/lib/fileStore";
import { jobRefFromParam } from "@/lib/jobRef";
import { can } from "@/lib/permissions";
import { deleteJobRounds } from "@/lib/qg";

export const dynamic = "force-dynamic";

/**
 * Delete one job: its DesignGuard project (findings, measurements, actions), its Quality Gate markup rounds, its
 * estimates and concept estimates, stored
 * drawings and file rows, then the job. A job with revisions is refused (delete the revisions first). Activity entries are kept as the record.
 */
export async function DELETE(_req: Request, { params }: { params: { ref: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "jobs.delete")) return err("No access", 403);
  const ref = jobRefFromParam(params.ref);
  const job = ref
    ? await db.job.findUnique({ where: { jobRef: ref }, include: { files: true, revisions: { select: { jobRef: true } } } })
    : null;
  if (!job) return err("Job not found", 404);
  if (job.revisions.length) {
    return err(`Delete its revisions first: ${job.revisions.map((r) => r.jobRef).join(", ")}.`, 409);
  }
  const user = actingUser(s);
  try {
    const project = await getJobProject(job.jobRef, user);
    if (project) await deleteProject(project.id, user);
  } catch (e) {
    console.error("DesignGuard project delete failed", e);
    return err("DesignGuard could not be reached, so nothing was deleted. Try again.", 502);
  }
  try {
    await deleteJobRounds(job.jobRef, user);
  } catch (e) {
    console.error("Quality Gate rounds delete failed", e);
    return err("Quality Gate could not be reached, so the job was not deleted. Try again.", 502);
  }
  try {
    await deleteJobEstimates(job.jobRef, user);
  } catch (e) {
    console.error("AI Estimating delete failed", e);
    return err("AI Estimating could not be reached, so the job was not deleted. Try again.", 502);
  }
  try {
    await deleteJobAssessments(job.jobRef, user);
  } catch (e) {
    console.error("Land-to-Home delete failed", e);
    return err("Land-to-Home could not be reached, so the job was not deleted. Try again.", 502);
  }
  for (const f of job.files) await deleteStoredFile(f.key);
  await db.$transaction([db.file.deleteMany({ where: { jobId: job.id } }), db.job.delete({ where: { id: job.id } })]);
  await audit("job.delete", { userId: s.userId, jobRef: job.jobRef, detail: { title: job.title } });
  return NextResponse.json({ deleted: job.jobRef });
}
