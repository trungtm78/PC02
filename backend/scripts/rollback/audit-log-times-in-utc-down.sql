-- Undoes 20261231100000_audit_log_times_in_utc: puts the corrected rows back on the wall clock they were written with.
-- Only useful together with going back to code that writes local time; otherwise leave the corrected rows alone.
--
-- It moves exactly the rows the migration moved: the same proof of origin, and stored no later than the moment kept in
-- the marker row (what was written afterwards is not touched), by the time zone kept there. The marker stays, renamed:
-- this script cannot run twice, and the migration's SQL cannot be run again over rows the new code wrote since.
DO $$
DECLARE
  marker constant text := 'audit-log-times-in-utc-20261231';
  uuid4  constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
  forced boolean;
  zone   text;
  cutoff timestamp(3);
BEGIN
  LOCK TABLE "audit_logs", "bulk_operations" IN SHARE ROW EXCLUSIVE MODE;
  SELECT "metadata"->>'zone', "createdAt" INTO zone, cutoff
  FROM "audit_logs" WHERE "id" = marker AND "action" = 'AUDIT_LOG_TIMES_CORRECTED';
  IF zone IS NULL THEN
    RAISE NOTICE 'audit log times: nothing to undo';
    RETURN;
  END IF;

  SELECT relforcerowsecurity INTO forced FROM pg_class WHERE oid = '"audit_logs"'::regclass;
  IF forced THEN ALTER TABLE "audit_logs" NO FORCE ROW LEVEL SECURITY; END IF;

  UPDATE "audit_logs"
  SET "createdAt" = ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE zone
  WHERE "id" ~ uuid4 AND ("ipAddress" IS NOT NULL OR "action" ~ '^(WARD|DYN|BACKUP)_') AND "createdAt" <= cutoff;
  UPDATE "bulk_operations"
  SET "startedAt" = ("startedAt" AT TIME ZONE 'UTC') AT TIME ZONE zone,
      "completedAt" = CASE WHEN "completedAt" <= cutoff THEN ("completedAt" AT TIME ZONE 'UTC') AT TIME ZONE zone ELSE "completedAt" END
  WHERE "id" ~ uuid4 AND "startedAt" <= cutoff;
  UPDATE "audit_logs" SET "action" = 'AUDIT_LOG_TIMES_CORRECTION_UNDONE' WHERE "id" = marker;

  IF forced THEN ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY; END IF;
END $$;
