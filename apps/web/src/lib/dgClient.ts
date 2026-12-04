/** Browser-side calls to the platform's DesignGuard routes (never the engine). */

/** Run (or re-run) the assessment; resolves with a readable error or null. */
export async function runAssessmentRequest(jobRef: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/jobs/${encodeURIComponent(jobRef)}/designguard/assess`, { method: "POST" });
    if (res.ok) return null;
    const body = await res.json().catch(() => ({}));
    return typeof body?.error === "string" ? body.error : `The assessment could not be run (${res.status}).`;
  } catch {
    return "Could not reach the platform. Check your connection and try again.";
  }
}
