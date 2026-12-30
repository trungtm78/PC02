-- "Records the unit created" (TEAM_CREATED): a person's own petitions and those entered for their unit. Alone in its
-- migration: PostgreSQL cannot use a new enum value in the transaction that adds it.
--
-- ROLLBACK WARNING: the code before this release refuses to load a reach it does not know, and in ENFORCE mode it then
-- refuses every request. Before going back to that code run scripts/rollback/unit-processing-reach-down.sql.
ALTER TYPE "PermissionReach" ADD VALUE IF NOT EXISTS 'TEAM_CREATED' AFTER 'OWN';
