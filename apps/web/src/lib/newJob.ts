import { normaliseJobRef, parseJobRef } from "@/lib/jobRef";

export const AU_STATES = ["NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"] as const;

export type NewJobInput = {
  jobRef: string;
  title: string;
  customer: string;
  address: string;
  suburb: string;
  state: string;
  postcode: string;
  lot: string | null;
};

const MAX = { title: 120, customer: 120, address: 120, suburb: 60, lot: 40 } as const;

/** Validate and normalise a new-job body: trims, upper-cases the ref and state. Returns the first problem found. */
export function validateNewJob(body: unknown): { ok: true; value: NewJobInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string).trim() : "");
  const jobRef = normaliseJobRef(str("jobRef"));
  // A new job is a base job: revisions (-AV1, -C1, -CT1) are not created here.
  if (!jobRef || parseJobRef(jobRef)?.kind) return { ok: false, error: "Job number must look like A1-0123-26." };
  const need = (k: "title" | "customer" | "address" | "suburb", label: string): string | null => {
    const v = str(k);
    if (!v) return `${label} is required.`;
    return v.length > MAX[k] ? `${label} must be ${MAX[k]} characters or fewer.` : null;
  };
  const problem =
    need("title", "Title") ?? need("customer", "Customer name") ?? need("address", "Address") ?? need("suburb", "Suburb");
  if (problem) return { ok: false, error: problem };
  const state = str("state").toUpperCase();
  if (!(AU_STATES as readonly string[]).includes(state)) return { ok: false, error: `State must be one of ${AU_STATES.join(", ")}.` };
  const postcode = str("postcode");
  if (!/^\d{4}$/.test(postcode)) return { ok: false, error: "Postcode must be 4 digits." };
  const lot = str("lot");
  if (lot.length > MAX.lot) return { ok: false, error: `Lot must be ${MAX.lot} characters or fewer.` };
  return {
    ok: true,
    value: {
      jobRef, title: str("title"), customer: str("customer"), address: str("address"),
      suburb: str("suburb"), state, postcode, lot: lot || null,
    },
  };
}
