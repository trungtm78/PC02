-- Run BEFORE going back to code older than migration 20261231130000_petition_unit_notices. That code does not know the
-- notice type PETITION_RESULT_REPORTED, and one such row makes the whole bell of its reader fail. The notices stay, as
-- the type the old code knows. The value stays in the type and the setting in its table: the old code reads neither.
UPDATE "notifications" SET "type" = 'PETITION_ASSIGNED' WHERE "type" = 'PETITION_RESULT_REPORTED';
