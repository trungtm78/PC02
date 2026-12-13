-- The day an offence happened is `incidents.ngayXayRa` (column added by 20261211100000_stay_register). Until now the
-- incident form called `fromDate` "Ngày xảy ra", so every incident that has a date there has it as the offence date;
-- the form and the stay register now read and write `ngayXayRa`. Copy the older column into it once.
--
-- Idempotent: only rows with no `ngayXayRa` and a `fromDate` are touched, so a second run changes nothing and a value
-- typed since is never overwritten. `fromDate` stays as it is (other code and the legacy import still read it).
--
-- Rollback note: `scripts/rollback/stay-register-down.sql` drops `incidents.ngayXayRa`; nothing is lost by that,
-- because the values copied here came from `fromDate`, which is untouched.
UPDATE "incidents"
SET "ngayXayRa" = "fromDate"
WHERE "ngayXayRa" IS NULL
  AND "fromDate" IS NOT NULL;
