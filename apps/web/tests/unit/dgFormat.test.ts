import { describe, expect, test } from "vitest";
import { libraryStatusNote } from "@/lib/dgFormat";
import type { DgLibrary } from "@/lib/dgTypes";

const lib = (name: string, status: string): DgLibrary => ({ id: "x", name, status, rule_count: 1 });

describe("libraryStatusNote", () => {
  test("names the status of draft and training libraries", () => {
    expect(libraryStatusNote(lib("NCC / ABCB Housing Provisions - candidate rules", "draft"))).toBe("draft");
    expect(libraryStatusNote(lib("Demo Council", "training"))).toBe("training");
  });

  test("adds nothing when the name already says it, so no word repeats", () => {
    expect(libraryStatusNote(lib("Sample City Council (fictional training)", "training"))).toBeUndefined();
    expect(libraryStatusNote(lib("Riverbend Estate Design Guidelines (fictional training)", "training"))).toBeUndefined();
    expect(libraryStatusNote(lib("Victoria - ResCode / VPP candidate rules (Draft)", "draft"))).toBeUndefined();
  });

  test("validated libraries get no note", () => {
    expect(libraryStatusNote(lib("R-Codes Volume 1 (WA)", "validated"))).toBeUndefined();
  });
});
