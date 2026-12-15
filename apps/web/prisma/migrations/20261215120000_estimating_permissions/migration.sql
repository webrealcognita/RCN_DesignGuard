-- AI Estimating permissions. Estimators prepare and approve estimates (never one they changed), see DesignGuard
-- for its drawing figures and Quality Gate (read only) for markup rounds that change an approved estimate; the Design Manager can open estimates; the administrator role has every permission.
-- Idempotent: safe to run on a database the seed has already updated.
INSERT INTO "core"."permissions" ("key", "label") VALUES
  ('est.view', 'Open AI Estimating'),
  ('est.edit', 'Prepare estimates and rate libraries'),
  ('est.review', 'Approve estimates and review rate libraries')
ON CONFLICT DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_key")
SELECT r."id", p."key"
FROM "core"."roles" r
JOIN (VALUES
  ('reviewer', 'est.view'), ('reviewer', 'est.edit'), ('reviewer', 'est.review'),
  ('estimator', 'est.view'), ('estimator', 'est.edit'), ('estimator', 'est.review'), ('estimator', 'designguard.view'),
  ('estimator', 'qg.view'),
  ('design-manager', 'est.view')
) AS p("role", "key") ON p."role" = r."key"
ON CONFLICT DO NOTHING;
