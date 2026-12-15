export const PERMISSIONS = {
  "jobs.view": "View jobs",
  "jobs.create": "Create jobs",
  "jobs.delete": "Delete jobs",
  "audit.view": "View activity",
  "designguard.view": "Open DesignGuard",
  "designguard.assess": "Run DesignGuard assessments",
  "designguard.library.view": "View rule library, sources and accuracy",
  "designguard.accuracy.run": "Run accuracy checks",
  "designguard.guide.verify": "Verify compliance guides",
  "designguard.guide.publish": "Publish compliance guide rules",
  "designguard.rules.edit": "Edit DesignGuard rules",
  "designguard.rules.validate": "Validate DesignGuard rules",
  "designguard.action.signoff": "Sign off DesignGuard actions",
  "qg.view": "Open Quality Gate",
  "qg.intake": "Run Quality Gate intake",
  "qg.draft": "Draft Quality Gate changes",
  "qg.lead": "Team Leader sign-off in Quality Gate",
  "qg.signoff": "Sign off in Quality Gate",
  "qg.accuracy.run": "Run the Quality Gate AI accuracy check",
  "qg.kb.edit": "Write Quality Gate knowledge base entries",
  "qg.kb.review": "Review and retire Quality Gate knowledge base entries",
  "est.view": "Open AI Estimating",
  "est.edit": "Prepare estimates and rate libraries",
  "est.review": "Approve estimates and review rate libraries",
  "intel.view": "Open the AI Intelligence Engine",
  "intel.sync": "Refresh the AI Intelligence Engine from the modules",
  "l2h.view": "Open Land-to-Home",
  "l2h.edit": "Assess lots and edit product ranges in Land-to-Home",
  "l2h.review": "Review Land-to-Home product ranges",
} as const satisfies Record<string, string>;

export type Permission = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[];

export function can(s: { permissions: string[] } | null, p: Permission): boolean {
  return !!s && s.permissions.includes(p);
}
