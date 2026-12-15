-- HOTFIX 16/12/2026: the unit's numbering year begins on 15 December (owner's order). A document made on 15/12/2026
-- or later carries the number of 2027, counted again from 1: `2027-1`, `0001/PYC-PC02-Đ1`, `DX-2027-00001`.
--
-- Only the configuration of the yearly templates changes. No counter and no number already given is touched: the
-- counter of 2027 is made at the first number of 2027 (cold-start upsert of the engine), the counters of 2026 and
-- earlier stay as they are, and the 37 petitions numbered on 15/12/2026 keep their 2026 numbers.
--
-- Way back, in one minute and without a deploy: backend/scripts/rollback/numbering-year-15-12-down.sql (takes the key
-- away: numbers go back to the calendar year, `2026-<next>`); to set it again: numbering-year-15-12-up.sql (the same
-- statement as here). Runbook: docs/runbooks/nam-danh-so-15-12.md.
--
-- Idempotent; a template whose administrator has set its own start day keeps it.
UPDATE "document_number_templates"
SET "counterConfig" = jsonb_set("counterConfig"::jsonb, '{yearStartsOn}', '{"month": 12, "day": 15}'::jsonb),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE ("counterConfig"::jsonb ->> 'resetPeriod') = 'YEARLY'
  AND NOT ("counterConfig"::jsonb ? 'yearStartsOn');
