/** Browser-side calls to the platform's DesignGuard routes (never the engine). */
import type { DgAction } from "@/lib/dgTypes";

/** Move an action to a stage and/or change its owner (the platform records the signed-in user on Closed). */
export async function updateActionRequest(
  projectId: string, actionId: string, body: { status: string; owner?: string },
): Promise<{ action: DgAction } | { error: string }> {
  try {
    const res = await fetch(`/api/designguard/projects/${encodeURIComponent(projectId)}/actions/${encodeURIComponent(actionId)}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: body.status, owner: body.owner ?? "", due: "", note: "", signed_off_by: "" }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { action: data as DgAction };
    return { error: typeof data?.error === "string" ? data.error : `The action could not be updated (${res.status}).` };
  } catch {
    return { error: "Could not reach the platform. Check your connection and try again." };
  }
}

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
