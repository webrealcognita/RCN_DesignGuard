import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { ENGINE_TIMEOUT, EngineError, LONG_MS } from "@/lib/designguard";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { getJob } from "@/lib/jobs";
import { normaliseJobRef } from "@/lib/jobRef";
import { can } from "@/lib/permissions";
import { jsonBody, qgJson } from "@/lib/qg";
import { consentScope } from "@/lib/qgAi";
import { checkUploads, QG_MAX_FILES, QG_MAX_MB } from "@/lib/qgFiles";
import type { RoundDetail } from "@/lib/qgTypes";
import { discardUploads, formFiles, storeUploads, type StoredUpload } from "@/lib/qgUpload";

export const dynamic = "force-dynamic";

const MAX_BODY = QG_MAX_FILES * QG_MAX_MB * 1024 * 1024 + 1024 * 1024;
const text = (form: FormData, k: string) => String(form.get(k) ?? "").trim();

/** New markup round: store the client's markups on the job, then open the round in the engine. */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "qg.intake") || !can(s, "jobs.view")) return err("No access", 403);
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY) return err("The upload is too large.", 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return err("Send the round as a form with the markup files.", 400);
  }
  const ref = normaliseJobRef(text(form, "job_ref"));
  const job = ref ? await getJob(ref) : null;
  if (!job) return err("Choose a job for this markup round.", 400);
  const files = formFiles(form);
  const problem = checkUploads(files);
  if (problem) return err(problem, 400);
  const dueDate = text(form, "due_date");
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return err("Enter the due date as a date.", 400);

  const user = actingUser(s);
  let stored: StoredUpload[] = [];
  try {
    stored = await storeUploads(job.jobRef, files, s.userId);
    const round = await qgJson<RoundDetail>("/api/rounds", user, jsonBody({
      job_ref: job.jobRef,
      client: job.customer,
      job_name: job.title,
      region: text(form, "region") || job.state,
      client_email: text(form, "client_email"),
      due_date: dueDate || null,
      rdms_job_id: text(form, "rdms_job_id") || null,
      ai_consent_scope: consentScope(text(form, "ai_consent_scope")),
      follows_missed: text(form, "follows_missed") === "true",
      files: stored.map((f) => ({ key: f.key, filename: f.filename })),
    }), LONG_MS);
    await audit("qg.round.create", {
      userId: s.userId, jobRef: job.jobRef, detail: { roundId: round.id, roundNo: round.round_no, files: stored.length },
    }).catch((e) => console.error("qg.round.create audit failed", e));
    return NextResponse.json({ id: round.id }, { status: 201 });
  } catch (e) {
    // On a timeout the engine may still open the round with these files: keep them.
    if (!(e instanceof EngineError && e.status === ENGINE_TIMEOUT)) await discardUploads(stored);
    if (e instanceof EngineError) return engineErr(e);
    console.error("qg intake failed", e);
    return err("The files could not be stored. Try again.", 500);
  }
}
