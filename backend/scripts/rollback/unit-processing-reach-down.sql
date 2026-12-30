-- Step 1 of going back to the code before the unit-processing release. Run BEFORE the old code starts (BR-27, AC-54):
-- it cannot read the reach TEAM_CREATED and would refuse every request in ENFORCE mode.
--
-- Order: undo the unit batch, undo the account batch (their tools), THIS script, then rollback.sh, then (optional)
-- unit-processing-down.sql.
--
-- Every permission given at TEAM_CREATED becomes OWN: narrower, never wider. The enum value itself stays (PostgreSQL
-- cannot drop one) and hurts nobody once no row uses it. Refused while a team still uses the processing-unit template:
-- its units would silently lose the petitions their colleagues entered.
DO $$
DECLARE used integer;
BEGIN
  SELECT count(*) INTO used
  FROM "team_permission_configs" c JOIN "permission_templates" t ON t."id" IN (c."memberTemplateId", c."leaderTemplateId")
  WHERE t."code" = 'STARTER_PROCESSING_UNIT';
  IF used > 0 THEN
    RAISE EXCEPTION '% team(s) still use STARTER_PROCESSING_UNIT: undo the account batch first', used;
  END IF;
  UPDATE "permission_template_entries" SET "reach" = 'OWN' WHERE "reach" = 'TEAM_CREATED';
  UPDATE "team_permission_overrides" SET "reach" = 'OWN' WHERE "reach" = 'TEAM_CREATED';
  UPDATE "user_permission_overrides" SET "reach" = 'OWN' WHERE "reach" = 'TEAM_CREATED';
END $$;
