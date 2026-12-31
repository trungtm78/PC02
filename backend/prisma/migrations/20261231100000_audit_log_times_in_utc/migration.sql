-- BH-14: the audit log was seven hours ahead.
--
-- `AuditService` (and the Excel confirmation of the stay registers) wrote "createdAt" of audit_logs, and "startedAt" and
-- "completedAt" of bulk_operations, with raw NOW(). The columns are timestamps WITHOUT time zone that everything else
-- fills and reads as UTC, so those rows hold the wall clock of the session's time zone. The code now writes UTC; this
-- moves the rows already stored.
--
-- Which rows. The table mixes writers, so only rows PROVED to come from that raw SQL are touched:
--   * the id is a random UUID: the raw SQL is the only writer of the application that makes one (the Prisma client
--     makes a cuid and stamps UTC; one-off scripts used ids of their own);
--   * AND either the row carries the address of a request, or its action belongs to a family (WARD_, DYN_, BACKUP_)
--     that only AuditService has ever written. Some rows typed by hand on the server also have a UUID, without an
--     address, and one is known to be stamped like the record it tells of: rows that could be of that kind stay as they are.
-- Every row of bulk_operations comes from AuditService.
--
-- Safe to meet twice: the marker row (fixed id, written in the same transaction) stops a second run, and so does any
-- row that already agrees with the record it tells of. In a database whose time zone is UTC the times do not move.
-- Reverse: backend/scripts/rollback/audit-log-times-in-utc-down.sql.
DO $$
DECLARE
  marker    constant text := 'audit-log-times-in-utc-20261231';
  uuid4     constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
  zone      constant text := current_setting('TimeZone');
  forced    boolean;
  cutoff    timestamp(3);
  agreeing  integer;
  audit_n   integer;
  bulk_n    integer;
BEGIN
  -- No row may be on its way in while the stored ones are moved: `cutoff` tells them from what is written later.
  LOCK TABLE "audit_logs", "bulk_operations" IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM "audit_logs" WHERE "id" = marker) THEN
    RAISE NOTICE 'audit log times: already corrected';
    RETURN;
  END IF;
  cutoff := clock_timestamp() AT TIME ZONE 'UTC';

  -- Row security is forced on audit_logs with no policy for UPDATE: the owner would silently change nothing.
  SELECT relforcerowsecurity INTO forced FROM pg_class WHERE oid = '"audit_logs"'::regclass;
  IF forced THEN ALTER TABLE "audit_logs" NO FORCE ROW LEVEL SECURITY; END IF;

  IF (cutoff AT TIME ZONE zone) AT TIME ZONE 'UTC' <> cutoff THEN
    SELECT count(*) INTO agreeing
    FROM "audit_logs" a
    JOIN (
      SELECT "id", "createdAt" FROM "petitions"
      UNION ALL SELECT "id", "createdAt" FROM "incidents"
      UNION ALL SELECT "id", "createdAt" FROM "cases"
    ) r ON r."id" = a."subjectId"
    WHERE a."action" IN ('PETITION_CREATED', 'INCIDENT_CREATED', 'CASE_CREATED')
      AND a."ipAddress" IS NOT NULL AND a."id" ~ uuid4
      AND a."createdAt" BETWEEN r."createdAt" - interval '5 minutes' AND r."createdAt" + interval '5 minutes';
  ELSE
    agreeing := 0;
  END IF;

  IF agreeing > 0 THEN
    RAISE WARNING 'audit log times: % row(s) are already in UTC, so the stored rows cannot be told apart; none was changed', agreeing;
  ELSE
    UPDATE "audit_logs"
    SET "createdAt" = ("createdAt" AT TIME ZONE zone) AT TIME ZONE 'UTC'
    WHERE "id" ~ uuid4 AND ("ipAddress" IS NOT NULL OR "action" ~ '^(WARD|DYN|BACKUP)_');
    GET DIAGNOSTICS audit_n = ROW_COUNT;

    UPDATE "bulk_operations"
    SET "startedAt" = ("startedAt" AT TIME ZONE zone) AT TIME ZONE 'UTC',
        "completedAt" = ("completedAt" AT TIME ZONE zone) AT TIME ZONE 'UTC'
    WHERE "id" ~ uuid4;
    GET DIAGNOSTICS bulk_n = ROW_COUNT;

    IF audit_n + bulk_n > 0 THEN
      INSERT INTO "audit_logs" ("id", "action", "subject", "metadata", "createdAt")
      VALUES (marker, 'AUDIT_LOG_TIMES_CORRECTED', 'AuditLog',
              jsonb_build_object('zone', zone, 'auditRows', audit_n, 'bulkRows', bulk_n), cutoff);
    END IF;
  END IF;

  IF forced THEN ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY; END IF;
END $$;
