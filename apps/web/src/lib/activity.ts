import { db } from "@/lib/db";
import { MODULE_LABELS } from "@/lib/moduleActions";

export type ActivityItem = { at: Date; action: string; label: string; userName: string | null; jobRef: string | null };

const LABELS: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "auth.sign_out": "Signed out",
  "auth.sign_in_failed": "Failed sign-in",
  "job.create": "Created job",
  "job.delete": "Deleted job",
  "user.rename": "Changed their display name",
  "designguard.upload": "Uploaded a drawing",
  "qg.round.create": "Opened a markup round",
  "qg.revisions.upload": "Uploaded revised drawings",
  ...MODULE_LABELS,
};

/** Newest audit entries first, with a plain-language label (the action key when there is no label yet). */
export async function recentActivity(take = 20): Promise<ActivityItem[]> {
  const rows = await db.auditLog.findMany({
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take,
    include: { user: { select: { name: true } } },
  });
  return rows.map((r) => ({
    at: r.at,
    action: r.action,
    label: LABELS[r.action] ?? r.action,
    userName: r.user?.name ?? null,
    jobRef: r.jobRef,
  }));
}
