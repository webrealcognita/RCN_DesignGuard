import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deleteStoredFile, fileStoreRoot, jobFileKey, writeStoredFile } from "@/lib/fileStore";

const UUID = "123e4567-e89b-42d3-a456-426614174000";
let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "fs-"));
  vi.stubEnv("FILE_STORE_DIR", tmp);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(tmp, { recursive: true, force: true });
});

it("builds job keys", () => expect(jobFileKey("A1-0001-26", UUID)).toBe(`jobs/A1-0001-26/${UUID}`));

it("jobFileKey rejects bad refs", () => {
  for (const ref of ["a1-0001-26", "A1-1-26", "../x", "A1-0001-26/../.."]) expect(() => jobFileKey(ref, UUID)).toThrow();
  expect(() => jobFileKey("A1-0001-26", "../../etc")).toThrow();
});

it("defaults the root to ../../data/files", () => {
  vi.stubEnv("FILE_STORE_DIR", "");
  expect(fileStoreRoot()).toBe(path.resolve(process.cwd(), "../../data/files"));
});

it("writes inside the root and deletes", async () => {
  const key = jobFileKey("A1-0001-26", UUID);
  await writeStoredFile(key, new Uint8Array([1, 2, 3]));
  expect([...(await readFile(path.join(tmp, key)))]).toEqual([1, 2, 3]);
  await deleteStoredFile(key);
  await expect(stat(path.join(tmp, key))).rejects.toThrow();
  await deleteStoredFile(key);
});

it("refuses keys that escape the root", async () => {
  await expect(writeStoredFile("../evil", new Uint8Array([1]))).rejects.toThrow();
  await expect(deleteStoredFile("jobs/../../evil")).rejects.toThrow();
});
