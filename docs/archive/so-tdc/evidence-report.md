# Evidence report

Test evidence for the Tam dinh chi / Dinh chi register work (branch `feat/suspension-register`). Each section records
what was run, on what, and the result. A skipped suite is recorded as NOT RUN, never as passed.

## Task 6: baseline of AC-R09 and AC-R10 (run on the product code BEFORE the register changes it)

Run on 2026-12-11 against the unmodified product code. PostgreSQL 18 at `127.0.0.1:5433`, scratch database
`pc02_dynamic_reports_test`, `DYN_REPORTS_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5433/pc02_dynamic_reports_test`,
`npx jest <file> --runInBand --no-coverage` from `backend/`.

| Spec | Pins | Needs | Result |
|------|------|-------|--------|
| `backend/src/incidents/incidents-prosecution-integrity.spec.ts` | AC-R09: Vu viec to Vu an (`POST /incidents/:id/prosecute`) integrity | nothing (no database) | 35 passed, 0 failed |
| `backend/src/teams/team-ward-charges.database.spec.ts` | AC-R10: Excel import of the wards a team is in charge of (preview, confirm, one-time token, errors by row, template) | `DYN_REPORTS_DATABASE_URL` (local scratch database) | 21 passed, 0 failed |
| `backend/src/incidents/incidents-handoff.integration.spec.ts` | AC-R09: hand-over and receipt of an incident, prosecution of a received one, rollback and concurrency | `INCIDENT_UAT_DATABASE_URL` pointing at `127.0.0.1:55441/pc02_incident_release_uat` (the spec refuses any other host, port or database) | NOT RUN as written (16 skipped, no variable set); run on a stand-in database, see below |

### incidents-handoff.integration.spec.ts: what was and was not confirmed

- The spec is opt-in and is not in the CI Database Gate (`.github/workflows/ci.yml` does not name it, and
  `INCIDENT_UAT_DATABASE_URL` is set nowhere in the repository's workflows).
- Port 55441 cannot be bound on this machine (Windows excluded port range 55433-55532: "could not bind IPv4 address
  127.0.0.1: Permission denied"), so the database the spec demands cannot exist here.
- It was therefore run from a TEMPORARY copy whose only difference was the guard `target.port !== '5433'`, against a
  scratch database `pc02_incident_release_uat` created on the PG18 server at 5433 with `prisma db push` and dropped
  afterwards. The copy was deleted and is not committed. Result: 15 passed, 1 failed, 0 skipped.
- The one failure is `Case form: audit loi rollback Case/link/history, nhan du moi khoi to` (the name in the file is
  Vietnamese). It expects `BadRequestException` and receives `ForbiddenException: Case read permission required`, thrown
  by `CasesService.create` -> `findDuplicateCandidates` -> `CaseFieldSchemaService.assertQueryReadable` ->
  `CaseGovernanceService.readableCaseWhere` (`backend/src/cases/governance/case-governance.service.ts:1048`) because the
  throw-away role of the fixture holds no `read:Case` permission. Giving the fixture role that permission in the copy did
  not change the outcome (still 403), so the cause is not only the missing row. This failure is on UNMODIFIED product
  code, in a spec the CI never runs; it is a pre-existing red, not caused by this task.
- Consequence for the baseline: the 15 other cases (hand-over, receipt, rollback on audit failure, concurrency,
  stale-write refusal for bulk assign/delete, history filter) are green; the case-form prosecution case is RED and
  must be fixed or re-pinned by whoever owns that spec before it can serve as an AC-R09 baseline.

## Task 6: characterization specs added or extended

All on PostgreSQL 18 (`DYN_REPORTS_DATABASE_URL` as above), green on the unmodified product code, and shown to turn red
when the behaviour is changed (one seeded fault per product file, then `git checkout` of that file).

| Spec | AC | Pins | Result |
|------|----|------|--------|
| `backend/src/teams/team-merge.database.spec.ts` (new describe "a source team that holds suspended incidents and cases") | AC-R07 | merge moves 3 incidents + 3 cases (2 suspended + 1 working of each) of the source and only those, every column but the unit unchanged, preview equals result; undo gives them back with 0 skipped; a suspended record handed to a third unit since is left there and reported by table | 24 passed |
| `backend/src/processing-flow/records/processing-pause-suspension.database.spec.ts` (new) | AC-R07 | for INCIDENT and CASE: TAM_DINH_CHI with a step being worked opens one pause; working again closes it and moves both deadlines of the steps being worked by the paused time (11 Dec to 14 Dec after 3 days), bands follow, stored `deadline` untouched; unit's own earlier deadline moves too; finishing while suspended closes the pause with no move; no open step means no pause; no colour before the worker notices; the worker does nothing with the switch off and opens the pause with it on | 12 passed |
| `backend/src/scheduler/deadline-reminder.database.spec.ts` (new describe "a record in TAM_DINH_CHI") | AC-R08 | a suspended incident or case, overdue or near, is told to nobody (a working one with the same arrangement is told to 3 people); a suspended petition IS reminded; the reason: the scheduler's status exclusion is one list of FINISHED statuses that contains TAM_DINH_CHI beside the resolved ones; once worked again the record is reminded at the next run | 42 passed |

## Task 102: report numbers before and after the registers (AC-R01, AC-R05)

Tool: `tools/uat-so-tdc/so-sanh-bao-cao.cjs` (`snapshot`, `compare`, `selftest`), steps in `tools/uat-so-tdc/README.md`.
Run on this machine, on a scratch COPY of `pc02_that` (`CREATE DATABASE pc02_uat_cmp_tdc TEMPLATE pc02_that`, a prod-like
copy of 3673 cases and 4848 incidents, 28 cases and 118 incidents in TAM_DINH_CHI), migrated with `prisma migrate deploy`
to the schema of this branch (198 migrations, all applied). Nothing touched production.

| Step | What |
|------|------|
| BEFORE | the sources of the merge-base `bf13b6eb` (git archive, today's node_modules linked in) started on the copy, `snapshot` of the period 2026-01-01..2026-12-31, monthly package 2026-03 |
| Load | `npm run stay:nap-so -- --that --nguoi-thuc-hien admin2 --xac-nhan 146` after a dry run: 118 incident entries + 28 case entries created, 0 skipped (`stay_entries`: SUSPENSION/INCIDENT/ACTIVE 118, SUSPENSION/CASE/ACTIVE 28) |
| AFTER | the sources of this branch on the same copy, `compare --before` |

What was read, on both sides, with the same account (ADMIN): `GET /reports/tdac/vu-an` and `/vu-viec`; the preview of
Phu luc 1 to 6 (and the export, status 200 only); a monthly package as built (`POST /reports/monthly-packages`, then
`GET :id`); `GET /cases/stats` and `/incidents/stats`. 373262 values compared.

Result: exit 0. `OUTSIDE the by-reason group: 0`, `READS THAT FAILED: 0`. The only differences are the 16 rows
by reason of the TDC report (rows `2.n` and `5.6.n`, Task 98), all `0 -> N`, for example vu-an `2.1` 0 -> 7,
`2.8` 0 -> 14, vu-viec `2.5` 0 -> 40. The base grouped by the text of the whole reason array (`"{BAT_KHA_KHANG}"`), which
never equals one reason, so its by-reason rows were always 0; Task 98 unnests the array, so a record with two
reasons counts in each reason row (the 14 of `2.8` is 7 single-reason records plus 7 records with two reasons).
The totals (rows 1, 2, 3, 4, 5: 28 and 118) and all the other appendices, the cards of the lists and the monthly package are identical.

Honest limits:
- The copy is legacy data: it had 4 `case_status_history` rows to TAM_DINH_CHI and no reasons, so a run on it as it was
  showed every TDC row 0 and proved nothing. For THIS run only, on the copy only, history rows to TAM_DINH_CHI
  (2026-03 and later) and reason arrays were added to the 28 cases and 118 incidents, and the register
  permissions and the `stay-register` feature flag were switched on in the copy. The numbers are therefore a proof of
  the comparison on seeded reasons, not a measure of production.
- The second monthly package of the same period is a new version of the first: its `parentId` differs by construction and
  is left out of the comparison (with `id`, clocks, hashes).
- The records of the incidents have no team (`assignedTeamId` null), so the run read the report with no team filter;
  `CMP_TEAM_IDS` with the whole list of teams made the monthly package answer 500 on the BASE server (not investigated).
- `selftest` (6 checks) proves the comparison turns red for a changed parent row, a changed card, a missing row and an
  unreadable read.
- The registers' own cards (after only): SUSPENSION/INCIDENT active 118, SUSPENSION/CASE active 28, DISCONTINUATION 0.

## Performance at 5,000 entries (Task 104: NF-02, AC-85, AC-86, AC-87)

Ceilings (SPEC): p95 of 50 calls (the third slowest) of the list (page of 20, filtered and searched) and of the cards
<= 1,000 ms; preview of 2,000 rows <= 20 s, confirmation <= 30 s; bell calculator over 5,000 entries <= 60 s and two
runs at once never tell a person twice. Machine: the development PC, PostgreSQL 18 at 127.0.0.1:5433, other agents and a
5,000-entry loader were running on the same machine and cluster during the measures (so the numbers are NOT those of a quiet
machine; they are all far under the ceilings and the same order in every repeat).

| What | Where | Result |
|------|-------|--------|
| 50 list calls, 10 filter/search shapes, ALL-reach reader | service, `pc02_lane_t_test`, 5,000 entries | p50 95 / **p95 216** / max 282 ms |
| the same, a team leader (TEAM reach) | service | p50 69 / **p95 163** / max 199 ms |
| the same, discontinuation register | service | p50 70 / **p95 114** / max 142 ms |
| 50 card calls (suspension, ALL / TEAM; discontinuation) | service | p95 **152 / 160 / 89** ms |
| 50 list + 50 card calls, 3 rounds, admin and team leader | real HTTP API, `pc02_uat_so_tdc_perf` (SPEC 7.3 mix, linked records, case mask) | list p95 **301-353** ms (admin), **269-298** (leader); cards p95 **280-311** (admin), **245-300** (leader); discontinuation list **225-246**, cards **131-171** ms |
| preview of 2,000 rows into a register of 5,000 | service / HTTP | **1.5 s** / **1.6 s** |
| confirmation of the same rows (100 of them repeat decisions already there, skipped) | service / HTTP | **8.1 s** (1,900 added, 100 skipped) / **8.5 s** (2,000 added) |
| bell calculator, the 5,000 as seeded (1,610 items, 3,220 marks, 16 notices) | service | **3.7 s**; a second run of the day: nothing |
| bell calculator, all 5,000 due, TWO runs at once (each its own connection pool) | service | **9.2 s**: one run took all 5,000 level changes, the other 0; 10,000 marks, none twice; what each person was told adds up to their marks |

EXPLAIN ANALYZE (HTTP set, 4,980 entries): the all-column search `tim_kiem_bd LIKE '%nguyen van%'` uses
`stay_entries_tim_kiem_bd_trgm`, 0.9 ms; the alert-level range uses `stay_entries_limitationEndsOn_idx`, 9.3 ms. The
database part of a call is a few milliseconds; the rest is Prisma and the row shaping. No ceiling was missed, so NO index
was added (nothing to compare before/after).

Seeded faults (the ceilings can fail): `STAY_PERF_FAULT_MS=1100` on the spec made the list test red (`Received 1304` for
`<= 1000`, exit 1); `node tools/uat-so-tdc/do-hieu-nang.cjs --gieo-loi 1100 --bo-nhap` exited 1 (see the report of the task).
Commands: `DYN_REPORTS_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5433/pc02_lane_t_test npx jest --runInBand
--no-coverage src/stay-register/stay-performance.database.spec.ts` (15 tests) and `node tools/uat-so-tdc/do-hieu-nang.cjs --lan 3`.
Limits: the spec's entries are not linked to a case (HTTP set is); "two processes" are two connection pools in one process
(the database sees the same two sessions; no second OS process was started); the machine was busy.

## Task 105 - layout at 1366 px and migration / rollback trial on copies (AC-88, AC-89, F13)

Everything below was RUN on this machine (PostgreSQL 18 at 127.0.0.1:5433, other lanes were using it, so the durations are
those of a loaded machine). The real production VM was never touched. The production-copy database `pc02_that` was only
used as a `CREATE DATABASE ... TEMPLATE` source and was never written. Logs: `C:/PC02/Refs/uat-so-tdc/layout/` and
`C:/PC02/Refs/uat-so-tdc/migration/` (outside the repo, like the other trial artefacts).

### Layout (AC-89): `node tools/uat-so-tdc/do-bo-cuc.cjs` (real Chromium 1366x768, service workers blocked, no networkidle)

Data: `pc02_uat_so_tdc_layout`, a copy of the SPEC 7.3 sample (600 suspension + 60 discontinuation entries; 345 active
incident-kind and 160 case-kind rows on the first list). The lists show 20 rows a page (fixed), so the "300 rows" are
covered as pages 1, 9 and 18 of 345, the case tab (pages 1 and 8 of 160) and the discontinuation list.

| What | Result |
|------|--------|
| Pages measured | 16 (3 pages of the incident list, 2 of the case list, the discontinuation list, both new forms, view + edit of four entries chosen by SQL: longest content, most accused, most reviews, a discontinuation) |
| Views / boxes measured | 67 views (every tab of every form, several horizontal scroll stops of every list), 2,834 text and control boxes, **0 overlaps** |
| Horizontal page scrollbar | none: page `scrollWidth` 1366 / 1366 in every view; the only scroll box is the table's own (table 3,320 px, 20 columns, in a 1,104 px box; 3,416 px, 21 columns for case entries and for discontinuation) plus its mirrored bar |
| Header still visible on scroll | checked with the rows scrolled to top / middle / bottom (2,705 px of scroll on the first page) and with the table scrolled to the far right: the header is the top-most element at a point right of the pinned columns, every time |
| Pinned columns | checkbox 40 + actions 160 + code 192 = 392 px, about 36% of the 1,104 px box (a finding, see below) |
| Clean run | `16 of 16 pages pass`, exit 0 |

Seeded faults (`--gieo-loi <fault>`; `--tu-kiem` runs all four and demands exit 1 from each; `selftest exit 0`):

| Fault | What it does | Pages that still pass | Exit |
|-------|--------------|-----------------------|------|
| `wide-column` | forces column 5 to 2,600 px and takes the table's scroll box away | 10 of 16 | 1 (caught) |
| `no-sticky-header` | header no longer sticky | 10 of 16 | 1 (caught) |
| `cell-overlap` | squeezes one column to 12 px with visible overflow | 10 of 16 | 1 (caught) |
| `wide-form` | every form field 2,200 px wide | 6 of 16 | 1 (caught) |

The first version of `wide-column` was not a fault at all (a visible x-overflow beside an auto y-overflow computes back to
auto), the self-test showed it as not caught, and it was rewritten; the final self-test ran after that fix.

Findings (not failures; product code was not changed): the page title "Sổ tạm đình chỉ" is cut by an ellipsis at 1366 px
(186 px of text in a 136 px box); the pinned columns take about 36% of the table box, so on a 1366 px screen only about
700 px of data columns show at once.

Not measured: statuses other than the default ACTIVE, archived and filtered views, the 1,000-row page (none exists), and any
visual judgement beyond the screenshots read (one list, one form).

### Migrations contain only CREATE / ADD (AC-88): `thu-lui-tren-ban-sao.cjs --only audit`

387 statements in the six migrations of the epic (`20261211100000_stay_register`, `..._settings`, `..._incident_offence_date_backfill`,
`..._directories`, `20261213130000_tim_kiem_stay_register`, `20261214090000_bam_dong_so_tam_dinh_chi`), classified by a parser
(dollar quotes aware): 152 CREATE INDEX, 136 ALTER TABLE ADD, 9 CREATE TABLE, 21 CREATE OR REPLACE FUNCTION, 20 DROP TRIGGER IF
EXISTS + 20 CREATE TRIGGER, 9 DO, 6 UPDATE, 5 own-constraint DROP IF EXISTS + ADD, 4 INSERT, 2 ALTER TYPE ADD VALUE, 1 CREATE
EXTENSION, 2 BEGIN/COMMIT. There is **no** DELETE, TRUNCATE, RENAME, or DROP of a column or table of the old schema. It is
not literally "CREATE/ADD only": the search migration redefines the search triggers of existing tables, one UPDATE backfills
`incidents.ngayXayRa = fromDate` and five refresh search shadow columns, four INSERTs add settings/directories.

### Case (a): the register is unused: deploy, load, rollback, deploy again (`--only a`, copy `pc02_uat_so_tdc_mig_a`)

Copy of `pc02_that`: 3,673 cases, 4,848 incidents, 106 migrations applied, 86 to apply (6 of the epic). Result: **16 of 17
checks pass**.

| Step | Result |
|------|--------|
| `prisma migrate deploy` | exit 0, 1,849 s for all 86 pending (almost all of it is the earlier search migrations rewriting petition shadow columns; the six epic migrations took 0.2 / 0 / 0 / 0 / 80 / 0 s) |
| After the deploy | 9 `stay_*` tables, 2 + 1 columns, the switch, 6 migration records; the old suspension columns (16 + 16) and all other pre-existing columns (141 cases, 112 incidents; independent column diff of `pc02_that` against the copy: 0 of 143 and 112 differ) are unchanged |
| Load of the register from the records (`npm run stay:nap-so`, dry run then `--that`) | 146 entries: 118 incident suspensions, 28 case suspensions, all LEGACY; no MANUAL or EXCEL entry, 0 reviews |
| `backend/scripts/rollback/stay-register-down.sql` | exit 0 in about 8 s; 0 tables, 0 new columns, 0 switch left; the records of `stay_register` and of the search migrations are gone, 4 records are kept; old suspension columns hash equal to the copy before any migration |
| `prisma migrate deploy` again | exit 0 in 71 s; registers back, old columns unchanged |
| **Offence day of the incidents after rollback + deploy** | **FAIL: 93 incidents had `ngayXayRa` after the first deploy, 0 after the second** (`fromDate` still holds the date) |

Cause: the rollback drops the `ngayXayRa` column but keeps the `_prisma_migrations` row of
`20261213110000_incident_offence_date_backfill`, so the backfill does not run again. NOT fixed here (the script and
`stay-schema.database.spec.ts` belong to another task). Fix: delete that migration row in `stay-register-down.sql` as well
and assert it in the spec near its rollback-record test (around lines 629-684).

**Rerun after the fix (15/12/2026).** `stay-register-down.sql` now also forgets the record of
`20261213110000_incident_offence_date_backfill` (commit `5aa46f0d`). A full run before the later rollback change passed
30 of 30 checks for cases (a) and (b) and the statement audit (first deploy 93 incidents with `ngayXayRa`, after rollback +
deploy 93). Case (a) was run once more on the script as it stands after commit `411abd2c` (it also refuses once somebody
has worked on an entry of an existing record): **17 of 17 checks pass**, offence day 93 before and 93 after.

### Case (b): the register is in use: the rollback refuses (`--only b --reuse-b`, copy `pc02_uat_so_tdc_mig_b`)

**12 of 12 checks pass.** On a full deploy of a second copy, through the running backend (port 3106): 1 entry typed by hand
(HTTP 201), 1 Excel import (preview then confirm 200), 1 review (201).

| Step | Result |
|------|--------|
| Register state | manual 1, excel 1, import batches 1, review rows 1 |
| Rollback script | **refused, exit 3**: `STAY_REGISTER_IN_USE: 2 register entries entered by hand or imported, 1 review rows, 0 incidents with ...`; nothing changed (same 9 tables and counts) |
| Full export before the way back | SUSPENSION / INCIDENT: 200, 12,858 bytes, the workbook holds the typed entry, the imported row and the review text; the two other combinations hold no entry and answer 400 "no data" |
| Way back: switch `stay-register` off (SQL on `feature_flags`; there is no API) | the register routes answer 404, the data stays (counts equal), old suspension columns unchanged |
| Switch on again | list answers 200, total 2: everything shows again |

Limits: the copy lacks the register permissions (they come from the deploy-time seed), so they were written on the copy from the
seed registry, and the admin user `mig_qt` exists on the copy only. An earlier invalid set-up of this case ran the rollback
script on an empty register by mistake (the API answered 403); the script now aborts if the set-up is missing and the case was
re-run from a clean state.

Commands: `node tools/uat-so-tdc/do-bo-cuc.cjs` (and `--tu-kiem`), `node tools/uat-so-tdc/thu-lui-tren-ban-sao.cjs [--only a|b|audit] [--reuse-b]`.
Limits common to the trial: `pc02_that` is a snapshot of about 31/08/2026, so a real deploy applies fewer than the 86 pending
migrations seen here (it is the older migrations that took the time, not the epic); durations are of a loaded machine; no unit
spec or `tsc` was run because the new files are `.cjs`.

## Task 107 - runbook trial: `docs/runbooks/so-tdc-doi-soat-sau-di-tru.md` (15/12/2026)

Run as written on `pc02_uat_so_tdc_mig_b` (the migrated copy of `pc02_that` left by the rollback trial; admin `mig_qt`),
with `npm run stay:nap-so` in place of the built file.

| Step | Result |
|------|--------|
| 1 dry run | 146 entries to create, 146 without a limitation yet, 0 diverging |
| 3 write with `--xac-nhan 146` | 146 created (118 incident suspensions, 28 case suspensions) |
| 4 rerun | 0 to create |
| migration simulated by two direct status writes (one incident into TĐC, one out of it), dry run | 1 to create, exactly 1 listed as diverging with its entry, record and both statuses (AC-117) |
| write with `--xac-nhan 1`, rerun | 1 created, then 0 to create; the diverging entry stays listed and is not closed |

Not tried: step 5 (undo of a batch) and step 6 ("Đóng do đối soát" on screen; covered by the database specs).

## Task 107 - final verification on the closed tree (15/12/2026)

Run on the committed tree after the last fixes of the real-user trial (see `docs/user-trial-report.md`, BH-35..BH-65); nothing here was run on production.

| Check | Command or tool | Result |
| --- | --- | --- |
| Backend, no database | `npx jest --ci --coverage` from `backend/` (database specs skip) | 16,691 tests: 12,807 passed, 3,881 skipped (they need PostgreSQL), 3 failed on timeouts of Excel rendering under load (`monthly-report-export.service.spec.ts`, `period-export.spec.ts`); alone: 45/45 pass |
| Database gate, as CI runs it | the CI command of `.github/workflows/ci.yml` line 175, `--runInBand`, on an EMPTY database built by `prisma db push` (name `pc02_goiy_scope_test`) | 3,860 tests: 3,857 passed, 3 failed: (1) `stay-performance` searched 0 rows because a `db push` schema has no search triggers: the spec now installs them (15/15 on an empty database); (2) `stay-backfill` passes alone and in its group (96/96 with the next); (3) `stay-entry-commands` "officer of a stopped team no longer finds its entry" answers `STAY_UNIT_STOPPED` where the permission-mode row is absent (QĐ-23); the other 63 of the file pass |
| Gate preconditions found and fixed | read of every new `*.database.spec.ts` | 7 specs refused every database name but their own (`pc02_lane_r_test`, `pc02_dynamic_reports_test`), which would have turned the CI gate red; all 58 new database specs are matched by the CI list |
| Frontend | `npx vitest run --coverage` from `frontend/` | 8,968 tests; the failures of a loaded run (`StatusDashboardPage`, `StatusMatrixPanel`, `packet-lifecycle`, `TrackingPage`, `baOAnKhongDungNua.gate`) pass alone with `--testTimeout=90000`; the 15 files that failed in the first run: 373/373 alone |
| Patch coverage (`tools/patch-line-coverage.mjs --base plan-approved`) | backend lcov of the two runs above | 98.71 % (7,649 of 7,749 executable changed lines) |
| | frontend lcov | 95.96 % (3,894 of 4,058) |
| Types | `npx tsc --noEmit -p tsconfig.json` (backend), `npx tsc -b` (frontend) on the committed tree | both exit 0 |
| Screen UAT on the final code | `tools/uat-so-tdc/browser-m2.cjs --recreate --group ...` in three parallel runs, then the failed ids on their own | 222 cases: 146 PASS, 66 PASS (adapter), 10 NGHI SAI KỊCH BẢN, 0 FAIL, 0 NOT RUN. 12 cases failed at first: all 12 were steps of the runner made obsolete by deliberate changes (basis cell of the discontinuation dialog, lost-rights confirmation, strip of refusals, two-date column), and one product defect found by SDC-08-10: the audit export read the table of case links once per row (fixed, `972f696c`) |
| Monkey test, ONCE | `tools/monkey-test/chay-tong.cjs`, profile `so-tam-dinh-chi`, Chromium, 1366x768 and 390x844, seeds 101, 102, 103 and random 1170396887 | 14 screens, 350 actions per seed: 0 suspicious, 0 unchecked |
| stub-check | scan of the 338 changed source files | no stub handler, no button without an action; `alert()` only in existing error paths |
| Runtime UI audit | 43 screens x 3 viewports (1366x768, 1366x657, 360x740), 129 measurements | 7 findings: 4 fixed in this branch (F1, F2, F3, F7), 3 older than the branch (QĐ-18) |
| Real-user trial, two blind users | `docs/user-trial-report.md` | 51 findings: all high and medium of this branch fixed; the rest open under QĐ-18 |
| Independent reviews | read-only agents on `1c3dece1..HEAD` and on every AC (136) against SPEC | 3 important defects and 13 criteria met only partly: all fixed. Codex could not be used (account quota): QĐ-19 |

Two things found on the way that matter beyond this branch: `GET /cases/:id/subjects` gave names, identity numbers, addresses and phones to anybody who could read the case (on `main` since #430; fixed here, QĐ-21), and earlier commits of this branch had put four hunks into the wrong function (found by `tsc` on the committed tree, repaired in `b79a8f81`).
