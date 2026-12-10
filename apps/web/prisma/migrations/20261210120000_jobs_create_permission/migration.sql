-- Permission jobs.create ("Create jobs"), granted to the existing reviewer and drafter roles (when present).
-- Idempotent: safe to run on a database the seed has already updated.
INSERT INTO "core"."permissions" ("key", "label") VALUES ('jobs.create', 'Create jobs') ON CONFLICT DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_key")
SELECT "id", 'jobs.create' FROM "core"."roles" WHERE "key" IN ('reviewer', 'drafter')
ON CONFLICT DO NOTHING;
