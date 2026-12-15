-- AI Intelligence Engine permissions. Every role can search the shared knowledge (each person still sees only the
-- modules they can open); the Design Manager and QA Reviewer can refresh it from the modules; the administrator role
-- has every permission. Idempotent: safe to run on a database the seed has already updated.
INSERT INTO "core"."permissions" ("key", "label") VALUES
  ('intel.view', 'Open the AI Intelligence Engine'),
  ('intel.sync', 'Refresh the AI Intelligence Engine from the modules')
ON CONFLICT DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_key")
SELECT r."id", p."key"
FROM "core"."roles" r
JOIN (VALUES
  ('reviewer', 'intel.view'), ('reviewer', 'intel.sync'),
  ('drafter', 'intel.view'), ('estimator', 'intel.view'), ('drafting-team', 'intel.view'),
  ('design-manager', 'intel.view'), ('design-manager', 'intel.sync'),
  ('qa-reviewer', 'intel.view'), ('qa-reviewer', 'intel.sync'),
  ('intake-coordinator', 'intel.view')
) AS p("role", "key") ON p."role" = r."key"
ON CONFLICT DO NOTHING;
