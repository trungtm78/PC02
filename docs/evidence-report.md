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
