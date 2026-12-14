# tools/uat-so-tdc

Local tools for the milestone UAT of the suspension register (Sổ Tạm đình chỉ / Sổ Đình chỉ). They run on this machine
only: the database is on `127.0.0.1:5433` and the servers on `127.0.0.1`. Nothing here points at production.

| File | What it does |
| --- | --- |
| `seed.cjs`, `sample.cjs`, `session.cjs`, `lib.cjs` | the UAT database `pc02_uat_so_tdc_m1`, its sample data and the shared helpers |
| `run.cjs`, `workflow.cjs`, `browser.cjs` | the API / command-line and the screen scenarios of `uat/approved` |
| `after.cjs`, `control.cjs`, `fake-clock.cjs` | the baseline comparison of the scenarios and the control run on the base commit |
| `so-sanh-bao-cao.cjs` | the before / after of the report numbers on one copy of the data (this page) |

## So sánh số liệu báo cáo trước và sau (Task 102, AC-R01, AC-R05)

Question it answers: after the registers are migrated and loaded from the records already in Tạm đình chỉ / Đình chỉ,
do the report numbers stay the same? The only difference allowed is the rows of "Báo cáo TĐC" that are grouped **by
reason** (rows `2.n` and `5.6.n` of `vu-an` and `vu-viec`, Task 98): a record with two reasons now counts in each
reason row. Everything else must be identical, and a read that failed on either side is not evidence.

What one snapshot reads (same account, same period):

- `GET /reports/tdac/vu-an` and `/vu-viec`, the rows of the TĐC report;
- `GET /reports/phu-luc-1-6/preview` and `/export` for Phụ lục 1 to 6 (the preview is compared, the export only has to answer 200: a workbook carries a clock);
- `POST /reports/monthly-packages` for the period and `GET /reports/monthly-packages/:id`, every appendix of the package as built (nothing is submitted or approved);
- `GET /cases/stats` and `/incidents/stats`, the TĐC / ĐC cards of the Vụ án and Vụ việc lists.

The registers' own cards (`GET /stay-register/entries/list-stats`) exist only after, and are printed for the record.
Ids, clocks, versions and hashes are left out of the comparison; rows of a list are matched by their key (`rowKey`,
`code`, `teamId` …), so a row that went missing is told as such.

### Steps

Use a **copy** of a database (`CREATE DATABASE pc02_uat_cmp_tdc TEMPLATE <source>`; a name starting with `pc02_uat_`).
The account must read cases and reports and write a report; set its password in the copy only. The password is read
from the environment and never printed.

```bash
# 0. the copy, migrated to the schema of this branch (the migrations only add; the registers are still empty)
cd backend && DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_cmp_tdc npx prisma migrate deploy

# 1. BEFORE: the sources of the base commit (git archive of `git merge-base main HEAD`, today's node_modules linked in,
#    as tools/uat-so-tdc/control.cjs does), started on the copy
#    ts-node --transpile-only -r tsconfig-paths/register src/main.ts   (DATABASE_URL=<the copy> PORT=3951 THROTTLE_DISABLE=true)
export CMP_BASE_URL=http://127.0.0.1:3951/api/v1 CMP_USER=<account> CMP_PASSWORD=<password>
node tools/uat-so-tdc/so-sanh-bao-cao.cjs snapshot --out .superpowers/sdd/PLAN/m1-uat/so-sanh-truoc.json

# 2. LOAD the registers from the records already there (dry run first: it prints N, then run again with --xac-nhan N)
cd backend && DATABASE_URL=<the copy> npm run stay:nap-so -- --that --nguoi-thuc-hien <admin> --xac-nhan <N>

# 3. AFTER: this branch on the same copy; the script compares and exits 1 on any difference outside the by-reason rows
export CMP_BASE_URL=http://127.0.0.1:3952/api/v1
node tools/uat-so-tdc/so-sanh-bao-cao.cjs compare --before .superpowers/sdd/PLAN/m1-uat/so-sanh-truoc.json
```

`CMP_FROM` / `CMP_TO` choose the period (default: the year of today; `compare` takes the one of the snapshot).
`CMP_MONTH` (`YYYY-MM`) is the month of the monthly package (a package must lie in one month). `CMP_TEAM_IDS` (comma
list) adds `teamIds` to the TĐC report reads; leave it empty when the records to count have no team. `CMP_UNIT_NAME`
names the unit of the package.

The TĐC report counts from `case_status_history` / `incident_status_history` rows to `TAM_DINH_CHI` and from the
reason arrays of the record. A copy of legacy data has few such rows, so a run on it shows all zeros and proves nothing:
give the copy (only the copy) history rows and reasons first, and read the "before" numbers to make sure they are not 0.
`node tools/uat-so-tdc/so-sanh-bao-cao.cjs selftest` proves the comparison can go red (no server needed).

Exit codes: `0` only the by-reason rows differ (or nothing differs); `1` a difference outside that group, or a read that
failed; `2` refused (a server not on `127.0.0.1`, missing account).

## Sample data of SPEC 7.3 (Task 103)

A second use of this folder: the data the tests of milestone 2 (Tasks 104-106) run on. It is written through the real API
of a backend on a scratch database, then counted and compared with the SPEC's table.

| What | Where |
| --- | --- |
| Scratch database | `pc02_uat_so_tdc_m73` on `127.0.0.1:5433` (PostgreSQL 18). Not `pc02_uat_so_tdc`: that name holds the baseline evidence and `lib.cjs` refuses it. The performance set uses `pc02_uat_so_tdc_m73_5000`. |
| Server | `node tools/uat-so-tdc/may-chu.cjs` (from the repository root): the backend from source, port 3961 (`UAT_API_PORT`, `E2E_DB` override), real clock. Health: `http://127.0.0.1:3961/api/v1/health`. |
| Accounts | `C:/PC02/Refs/uat-so-tdc/pc02_uat_so_tdc_m73.accounts.json` (outside the repository, one shared password, never printed). Logins `m73_cb1`, `m73_cb2` (officers), `m73_tt1`, `m73_tt2` (team leaders), `m73_ld` (leader), `m73_qt` (administrator), `m73_kq` (no permission, in the empty team), `m73_ht` (officer of two teams). |
| Excel files | `C:/PC02/Refs/uat-so-tdc/m73-excel/` (`--ra <folder>` or `UAT_EXCEL_DIR` to change) |
| Last counts | `C:/PC02/Refs/uat-so-tdc/pc02_uat_so_tdc_m73.counts.json` |

```bash
node tools/uat-so-tdc/gieo-du-lieu.cjs --recreate   # drop + build + load (several minutes: the repository seeds are slow)
node tools/uat-so-tdc/gieo-du-lieu.cjs              # load again: adds nothing, prints the table
node tools/uat-so-tdc/gieo-du-lieu.cjs --verify-only
node tools/uat-so-tdc/gieo-du-lieu.cjs --5000       # the performance set: 5,000 entries on pc02_uat_so_tdc_m73_5000, port 3962
node --test tools/uat-so-tdc/ke-hoach.test.cjs      # the plan's own tests (no database, no server)
```

If no server answers on the port the script starts one from the source and stops it at the end; one that answers is
used as it is (it must run on the scratch database). `--recreate` refuses while a server answers (it would hold
connections to the dropped database): stop it first. To leave a server for the tests, start `may-chu.cjs` afterwards.

The script exits 1 when a line of the table differs from SPEC 7.3, or when an API step the plan needs was refused.

**The Excel files** (all laid out by the product's own sheet layout code, `backend/src/stay-register/stay-import/`):
`m73-300-dong-sach.xlsx` (300 sound rows: the load imports exactly this file, these are the 300 entries "from Excel"),
`m73-300-dong-4-loi-6-trung.xlsx` (300 rows: 4 with a fault each, 6 repeating an earlier row of the file; the preview blocks
10 rows), `m73-2000-dong.xlsx` (2,000 sound rows, not imported by the load), `m73-sai-tieu-de.xlsx` (one header cell
changed: the preview answers `STAY_IMPORT_HEADER_MISMATCH`), `m73-co-macro.xlsx` (an `.xlsx` that carries a
`vbaProject.bin` part: `STAY_IMPORT_FILE_HAS_MACRO`). The owner's own template of SPEC 7.3 is not reproduced: the
"Theo mẫu sổ" download of the register is the template.

**Things to know**
- The alert levels are relative to the day of the load (the plan puts dates around "today"). A later day moves every entry
  across its thresholds; the table of a rerun reports the levels as they then are and may differ. Rebuild with
  `--recreate` on the day of the test to have the quotas exact (>= 10 per level, 5 entries on a boundary day, 12 overdue).
- Fixed seed 7310: the same day gives the same plan. Records are named `Vụ việc mẫu M73-nnnn` / `Vụ án mẫu M73-nnnn`;
  entries are found again by decision number or request key (`m73:Ennnn`).
- Written by SQL, not by the API: the 4 teams, the roles and the 8 accounts, the feature switch `stay-register`, and the
  "restricted" flag of 6 cases. No row of a register is inserted by SQL and no date is back-dated by SQL.
- Everything is done as `m73_qt` (administrator); the team and officer on each entry are the plan's. The data are fake
  (Vietnamese-looking names, numbers like `1949A/QĐ-ĐTTH`); the database is a scratch one.
- `--5000` keeps the 100 incidents, 40 cases and the entries made at a record's door, and grows the Excel, typed-by-hand and
  discontinuation groups until the registers hold 5,000 entries in all (the Excel file of that set has 2,758 rows and keeps
  the name `m73-300-dong-sach.xlsx`; it is written to `m73-excel-5000/`). The SPEC's quotas that do not depend on size
  (15 rows without classification, 25 without the day, 12 overdue, 5 on a boundary, status quotas) are the same.
- The load needs the product to accept every step. If it refuses one, the table says `WARNING` with the number and the
  script prints the refusals; the counts of SPEC 7.3 can still agree. At the time of writing, restoring an entry about a
  CASE answers 500 (`StayEntryCommandService.restoreCase needs StayCaseActionService`), so the 10 planned restored case
  entries stay in force (30 incident entries are restored). Run again after the product is fixed: the step is retried.

## Performance at 5,000 entries (Task 104, NF-02, AC-85, AC-86)

```
E2E_DB=postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_perf UAT_API_PORT=3104 \
  node tools/uat-so-tdc/gieo-du-lieu.cjs --5000 --recreate --ra C:/PC02/Refs/uat-so-tdc/perf-excel   # once
node tools/uat-so-tdc/do-hieu-nang.cjs --lan 3        # 3 rounds; exit 1 when any measure is over its ceiling
node tools/uat-so-tdc/do-hieu-nang.cjs --gieo-loi 1100   # seeded fault: MUST exit 1
node tools/uat-so-tdc/do-hieu-nang.cjs selftest       # the verdict can go red (no server needed)
```

Over the real HTTP API: 50 list calls (page of 20, filtered and searched, ten shapes) and 50 card calls for an
administrator and a team leader, the third slowest call (p95 of 50) at most 1,000 ms; the preview of the 2,000-row file at
most 20 s and its confirmation at most 30 s. The entries the import wrote are taken out again afterwards (SQL on the
scratch database only, by the id of the batch), so the next run starts from the same 5,000. The bell calculator has no
HTTP door and is measured in `backend/src/stay-register/stay-performance.database.spec.ts` (see its header).
