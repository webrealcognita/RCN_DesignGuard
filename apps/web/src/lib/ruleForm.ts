import type { DgRuleVersion } from "@/lib/dgTypes";

/** True when this person created the version or edited it in place (the engine will not let them validate it). */
export function wroteVersion(v: DgRuleVersion, userId: string, userName: string): boolean {
  const same = (name: string | null | undefined, id: string | null | undefined) =>
    id ? id === userId : (name ?? "").trim().toLowerCase() === userName.trim().toLowerCase();
  return same(v.created_by, v.created_by_id) || v.log.some((e) => e.action === "propose" && same(e.by, e.by_id));
}

/**
 * Fields the person changed from what the form showed (`start`), including a change back to the rule's base value:
 * the engine merges these over the open version's fields, so omitting a revert would keep the old open value.
 * Returns `{ error }` for a non-numeric value.
 */
export function diffChanges(
  editable: string[], vals: Record<string, string>, start: Record<string, string>,
): { changes: Record<string, string | number> } | { error: string } {
  const changes: Record<string, string | number> = {};
  for (const f of editable) {
    const v = vals[f] ?? "";
    if (v === (start[f] ?? "")) continue;
    if (f === "value") {
      if (v.trim() === "" || Number.isNaN(Number(v))) return { error: "Value must be a number." };
      changes[f] = Number(v);
    } else changes[f] = v;
  }
  return { changes };
}
