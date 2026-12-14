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
