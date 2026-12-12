import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { deleteStoredFile, jobFileKey, writeStoredFile } from "@/lib/fileStore";

export type StoredUpload = { id: string; key: string; filename: string };

/** Files from a multipart form field (`files`), ignoring empty entries. */
export function formFiles(form: FormData, field = "files"): File[] {
  return form.getAll(field).filter((v): v is File => v instanceof File && v.name !== "");
}

/** Write each file to the store and record it on the job (core.files), so deleting the job removes the bytes. */
export async function storeUploads(jobRef: string, files: File[], userId: string): Promise<StoredUpload[]> {
  const job = await db.job.findUnique({ where: { jobRef }, select: { id: true } });
  if (!job) throw new Error(`No job ${jobRef}`);
  const stored: StoredUpload[] = [];
  try {
    for (const file of files) {
      const id = randomUUID();
      const key = jobFileKey(jobRef, id);
      await writeStoredFile(key, new Uint8Array(await file.arrayBuffer()));
      stored.push({ id, key, filename: file.name });
      await db.file.create({
        data: {
          id, jobId: job.id, key, name: file.name, size: file.size,
          contentType: file.type || "application/octet-stream", uploadedById: userId,
        },
      });
    }
  } catch (e) {
    await discardUploads(stored);
    throw e;
  }
  return stored;
}

/** Undo `storeUploads` (engine refused the set): bytes and file rows. Never throws. */
export async function discardUploads(stored: StoredUpload[]): Promise<void> {
  for (const s of stored) {
    await db.file.deleteMany({ where: { id: s.id } }).catch(() => undefined);
    await deleteStoredFile(s.key).catch(() => undefined);
  }
}
