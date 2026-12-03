export const JOB_REF_RE = /^[A-Z]\d-\d{4}-\d{2}(?:-(AV|CT|C)(\d+))?$/;

export type RevisionKindName = "amendment" | "correction" | "continuation";

const KINDS: Record<string, RevisionKindName> = { AV: "amendment", C: "correction", CT: "continuation" };

export function normaliseJobRef(input: string): string | null {
  const ref = input.trim().toUpperCase();
  return JOB_REF_RE.test(ref) ? ref : null;
}

export function jobRefFromParam(param: string): string | null {
  try {
    return normaliseJobRef(decodeURIComponent(param));
  } catch {
    return null;
  }
}

export function parseJobRef(
  ref: string,
): { base: string; kind: RevisionKindName | null; number: number | null } | null {
  const m = JOB_REF_RE.exec(ref);
  if (!m) return null;
  if (!m[1]) return { base: ref, kind: null, number: null };
  return { base: ref.slice(0, ref.lastIndexOf("-")), kind: KINDS[m[1]], number: Number(m[2]) };
}
