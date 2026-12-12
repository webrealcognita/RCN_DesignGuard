import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { ENGINE_TIMEOUT, EngineError, LONG_MS } from "@/lib/designguard";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { getRound, jsonBody, qgJson } from "@/lib/qg";
import { checkUploads, QG_MAX_FILES, QG_MAX_MB } from "@/lib/qgFiles";
import type { RoundDetail } from "@/lib/qgTypes";
import { discardUploads, formFiles, storeUploads, type StoredUpload } from "@/lib/qgUpload";

export const dynamic = "force-dynamic";

const MAX_BODY = QG_MAX_FILES * QG_MAX_MB * 1024 * 1024 + 1024 * 1024;

/** Revised drawings for a round in drafting: stored on the job, then registered with the engine (it supersedes the last set). */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "qg.draft") || !can(s, "qg.view")) return err("No access", 403);
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY) return err("The upload is too large.", 413);
  const user = actingUser(s);

  let round: RoundDetail | null;
  try {
    round = await getRound(user, params.id);
  } catch (e) {
    return engineErr(e);
  }
  if (!round) return err("Markup round not found.", 404);
  if (round.status !== "IN_PROGRESS") return err("Revised drawings can be uploaded while the round is in drafting.", 409);

  let files: File[];
  try {
    files = formFiles(await req.formData());
  } catch {
    return err("Send the revised drawings as a form upload.", 400);
  }
  const problem = checkUploads(files);
  if (problem) return err(problem, 400);

  let stored: StoredUpload[] = [];
  try {
    stored = await storeUploads(round.job_ref, files, s.userId);
    const updated = await qgJson<RoundDetail>(`/api/rounds/${round.id}/revisions`, user, jsonBody({
      files: stored.map((f) => ({ key: f.key, filename: f.filename })),
    }), LONG_MS);
    await audit("qg.revisions.upload", {
      userId: s.userId, jobRef: round.job_ref, detail: { roundId: round.id, files: stored.length },
    }).catch((e) => console.error("qg.revisions.upload audit failed", e));
    return NextResponse.json(updated);
  } catch (e) {
    if (!(e instanceof EngineError && e.status === ENGINE_TIMEOUT)) await discardUploads(stored);
    if (e instanceof EngineError) return engineErr(e);
    console.error("qg revisions failed", e);
    return err("The files could not be stored. Try again.", 500);
  }
}
