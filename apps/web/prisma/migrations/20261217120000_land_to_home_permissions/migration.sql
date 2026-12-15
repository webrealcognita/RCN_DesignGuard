-- Land-to-Home permissions and the Sales Consultant role. Everyone who designs, drafts or estimates can open it;
-- drafters, estimators, Design Managers and Sales Consultants assess lots; product ranges are reviewed by the Design
-- Manager or QA Reviewer (someone other than the last editor). The administrator role has every permission.
-- Idempotent: safe to run on a database the seed has already updated.
INSERT INTO "core"."permissions" ("key", "label") VALUES
  ('l2h.view', 'Open Land-to-Home'),
  ('l2h.edit', 'Assess lots and edit product ranges in Land-to-Home'),
  ('l2h.review', 'Review Land-to-Home product ranges')
ON CONFLICT DO NOTHING;

INSERT INTO "core"."roles" ("id", "key", "name")
VALUES (gen_random_uuid()::text, 'sales-consultant', 'Sales Consultant')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_key")
SELECT r."id", p."key"
FROM "core"."roles" r
JOIN (VALUES
  ('reviewer', 'l2h.view'), ('reviewer', 'l2h.edit'), ('reviewer', 'l2h.review'),
  ('drafter', 'l2h.view'), ('drafter', 'l2h.edit'),
  ('estimator', 'l2h.view'), ('estimator', 'l2h.edit'),
  ('drafting-team', 'l2h.view'),
  ('design-manager', 'l2h.view'), ('design-manager', 'l2h.edit'), ('design-manager', 'l2h.review'),
  ('qa-reviewer', 'l2h.view'), ('qa-reviewer', 'l2h.review'),
  ('sales-consultant', 'jobs.view'), ('sales-consultant', 'jobs.create'), ('sales-consultant', 'est.view'),
  ('sales-consultant', 'intel.view'), ('sales-consultant', 'l2h.view'), ('sales-consultant', 'l2h.edit')
) AS p("role", "key") ON p."role" = r."key"
ON CONFLICT DO NOTHING;
