import "server-only";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { JOB_REF_RE } from "@/lib/jobRef";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function fileStoreRoot(): string {
  return process.env.FILE_STORE_DIR || path.resolve(process.cwd(), "../../data/files");
}

export function jobFileKey(jobRef: string, fileId: string): string {
  if (!JOB_REF_RE.test(jobRef)) throw new Error("Invalid job reference");
  if (!UUID_RE.test(fileId)) throw new Error("Invalid file id");
  return `jobs/${jobRef}/${fileId}`;
}

function resolveInside(key: string): string {
  const root = path.resolve(fileStoreRoot());
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Key escapes the file store");
  return full;
}

export async function writeStoredFile(key: string, data: Uint8Array): Promise<void> {
  const full = resolveInside(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
}

export async function deleteStoredFile(key: string): Promise<void> {
  await rm(resolveInside(key), { force: true });
}
