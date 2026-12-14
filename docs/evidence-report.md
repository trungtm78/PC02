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
