-- Quality Gate permissions: intake, drafting, Team Leader sign-off (qg.view and qg.signoff exist already).
-- Granted to the existing roles (when present). Idempotent: safe to run on a database the seed has already updated.
INSERT INTO "core"."permissions" ("key", "label") VALUES
  ('qg.intake', 'Run Quality Gate intake'),
  ('qg.draft', 'Draft Quality Gate changes'),
  ('qg.lead', 'Team Leader sign-off in Quality Gate')
ON CONFLICT DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_key")
SELECT r."id", p."key"
FROM "core"."roles" r
JOIN (VALUES
  ('reviewer', 'qg.intake'), ('reviewer', 'qg.draft'), ('reviewer', 'qg.lead'),
  ('drafter', 'qg.draft'), ('drafting-team', 'qg.draft'),
  ('design-manager', 'qg.intake'), ('design-manager', 'qg.lead')
) AS p("role", "key") ON p."role" = r."key"
ON CONFLICT DO NOTHING;
