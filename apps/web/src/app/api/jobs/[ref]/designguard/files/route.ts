import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { addStoredDrawing, ENGINE_TIMEOUT, EngineError, ensureJobProject, type DgFile } from "@/lib/designguard";
import { engineErr, err, guard } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { deleteStoredFile, jobFileKey, writeStoredFile } from "@/lib/fileStore";

export const dynamic = "force-dynamic";

const MAX_BYTES = 50 * 1024 * 1024;
const MULTIPART_ALLOWANCE = 1024 * 1024;

export async function POST(req: Request, { params }: { params: { ref: string } }) {
  const g = await guard(params.ref, "designguard.assess");
  if (g instanceof NextResponse) return g;
  const { s, job } = g;

  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES + MULTIPART_ALLOWANCE) {
    return err("File is larger than 50 MB.", 413);
  }

  let upload: FormDataEntryValue | null = null;
  try {
    upload = (await req.formData()).get("file");
  } catch {
    /* handled below */
  }
  if (!(upload instanceof File) || !/\.(pdf|dxf)$/i.test(upload.name)) return err("Upload a PDF or DXF drawing.", 400);
  if (upload.size > MAX_BYTES) return err("File is larger than 50 MB.", 413);

  const row = await db.job.findUnique({ where: { jobRef: job.jobRef }, select: { id: true } });
  if (!row) return err("No job with that reference.", 404);
  const user = actingUser(s);
  const id = randomUUID();
  const key = jobFileKey(job.jobRef, id);
  let stored = false;
  let recorded = false;
  let file: DgFile;
  try {
    const project = await ensureJobProject(job, user);
    await writeStoredFile(key, new Uint8Array(await upload.arrayBuffer()));
    stored = true;
    await db.file.create({
      data: {
        id, jobId: row.id, key, name: upload.name, size: upload.size,
        contentType: upload.type || "application/octet-stream", uploadedById: s.userId,
      },
    });
    recorded = true;
    file = await addStoredDrawing(project.id, id, key, upload.name, user);
  } catch (e) {
    // On a timeout the engine may still register the file: keep the row and bytes it will point at.
    const stillReading = e instanceof EngineError && e.status === ENGINE_TIMEOUT;
    if (recorded && !stillReading) await db.file.delete({ where: { id } }).catch(() => undefined);
    if (stored && !stillReading) await deleteStoredFile(key).catch(() => undefined);
    return engineErr(e);
  }
  // The engine has accepted the file: never clean up from here on; an audit failure is not fatal.
  await audit("designguard.upload", {
    userId: s.userId, jobRef: job.jobRef, detail: { fileId: id, name: upload.name },
  }).catch((e) => console.error("designguard.upload audit failed", e));
  return NextResponse.json({ file });
}
