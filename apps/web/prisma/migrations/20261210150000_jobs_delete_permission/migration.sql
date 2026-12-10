-- Permission jobs.delete ("Delete jobs"), granted to the existing reviewer role (when present).
-- Idempotent: safe to run on a database the seed has already updated.
INSERT INTO "core"."permissions" ("key", "label") VALUES ('jobs.delete', 'Delete jobs') ON CONFLICT DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_key")
SELECT "id", 'jobs.delete' FROM "core"."roles" WHERE "key" = 'reviewer'
ON CONFLICT DO NOTHING;
