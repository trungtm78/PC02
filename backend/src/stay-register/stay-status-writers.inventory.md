# Writers of `status` of incidents (Vụ việc) and cases (Vụ án) — inventory before the stay register

Task 108 (SPEC BR-40, BR-41, AC-R12, AC-116; as-is H11–H16; review fix F4). Taken on branch `feat/suspension-register`
at commit `3f737525`, before any product code of the register exists. Line numbers are those of that commit.

This is the initial allow-list for the writer gate: Task 15 (incidents, Milestone 1) and Task 113 (cases, Milestone 3)
pin the two counts at the end. A writer closed by Task 109 or Task 113 stays on the list (its line still writes `status`,
only for fewer values); the count changes only when a writer is added or removed.

## How the list was made

A throw-away script on the TypeScript compiler API (`ts.createProgram` over every `.ts` file under `backend/src` with
`backend/tsconfig.json`, plus the type checker; not committed) visited every call `X.update / updateMany / create /
upsert / createMany / createManyAndReturn / updateManyAndReturn` whose receiver has the type `Prisma.IncidentDelegate`
or `Prisma.CaseDelegate` (so `tx.`, `prisma.`, `this.prisma.`, `(prisma as any).case` and a delegate held in a variable
are all found; for an `any` client the receiver name `incident` / `case` is used). For each call it followed the `data`
(and `create` / `update` of an upsert) to where `status` is set:

- a literal `status` key, also inside a spread, a `cond && {...}`, a ternary or `.map(x => ({...}))`;
- an identifier: its declaration (shorthand `{ data }` resolved to the variable), later `x.status = ...`,
  `x[key] = ...`, re-assignment and `Object.assign(x, ...)` in the same scope;
- a call: object literals passed through it (`context.prepare({...baseCaseData})`), else the return type;
- a computed or dynamic key: its type. A key typed as a union without `"status"` is not a writer; a key typed `string`
  is listed under "dynamic keys" and resolved by reading the key list.

Then by hand: every call the script found WITHOUT `status` was read (76 calls outside spec files: 31 on incidents, 45 on
cases); data handed over untyped (`Record<string, unknown>`) was traced to its source (that is how
`legacy-migration.service.ts:316/322` was found: the mapper `legacy-mapper.ts:870` puts `status: 'TAM_DINH_CHI'` in the
data). Raw SQL (`$executeRaw*` / `$queryRaw*` with `UPDATE` / `INSERT` on `incidents` / `cases`) and nested relation
writes (`incident: { update: ... }`) were searched by pattern: none writes `status`.

## Writers of `Incident.status` (13)

| # | Call (file:line) | Operation | How `status` is set | Path that reaches it | Treatment |
|---|---|---|---|---|---|
| I1 | `incidents/incidents.service.ts:1124` | create | literal `IncidentStatus.TIEP_NHAN` (`:1248`) | `POST /incidents` | allowed |
| I2 | `incidents/incidents.service.ts:1920` | update | literal key `status: dto.status` (`:1923`) | `PATCH /incidents/:id/status` (`updateStatus`) — the status door | allow-list: becomes the door that routes TĐC in and out through the register (Task 109) |
| I3 | `incidents/incidents.service.ts:2229` | update | literal `DA_NHAP_VU_KHAC` (`:2237`) | `PATCH /incidents/:id/merge` (`mergeInto`) | allowed (finishing status, not TĐC) |
| I4 | `incidents/incidents.service.ts:2325` | update | literal `DA_CHUYEN_DON_VI` (`:2328`) | `PATCH /incidents/:id/transfer` (`transferUnit`) | allowed (finishing status, not TĐC) |
| I5 | `incidents/incidents.service.ts:2462` | update | `dto.investigatorId ? DANG_XAC_MINH : existing.status` (`:2470-2472`) | `PATCH /incidents/:id/assign` (`assignInvestigator`) | **closed for TAM_DINH_CHI** in Task 109 (AC-R12: only the investigator changes); stays on the list |
| I6 | `incidents/incidents.service.ts:2677` | update | literal `DA_CHUYEN_VU_AN` (`:2691`) | `POST /incidents/:id/prosecute` | allowed |
| I7 | `incidents/bulk/incidents.bulk.service.ts:163` | update | spread `input.investigatorId ? { status: DANG_XAC_MINH } : {}` (`:187-189`) | `POST /incidents/bulk-assign` | **closed for TAM_DINH_CHI** in Task 109 (AC-R12); stays on the list |
| I8 | `cases/cases.service.ts:2106` | update | literal `DA_CHUYEN_VU_AN` (`:2119`) | `POST /cases` with `caseProvenance: FROM_INCIDENT` (source incident closed) | allowed |
| I9 | `petitions/petitions.service.ts:1561` | create | literal `'TIEP_NHAN'` (`:1569`) | `POST /petitions/:id/convert-incident` | allowed |
| I10 | `legacy-migration/legacy-migration.service.ts:316` | update | untyped data `toRelationConnect({...d.incident})`; the mapper `buildTamDinhChiIncident` sets `status: 'TAM_DINH_CHI'` (`legacy-mapper.ts:870`) | `POST /legacy-migration/commit` (ADMIN), re-import of a legacy TĐC incident | allowed — legacy-migration exception of BR-40; reconcile the register after every run (AC-117) |
| I11 | `legacy-migration/legacy-migration.service.ts:322` | create | literal `'TIEP_NHAN'` (`:325`), then overridden by the spread data (`TAM_DINH_CHI` for a legacy TĐC record) | `POST /legacy-migration/commit` (ADMIN) | allowed — legacy-migration exception (AC-117) |
| I12 | `legacy-migration/trang-thai/ap-trang-thai-he-cu.ts:311` | update | variable `data = { status: d.trangThaiMoi as never, ...moc }` built at `:309`, passed as `{ where, data }` | CLI `chay(--ap-dung)` (legacy status inference), target may be `TAM_DINH_CHI` | allowed — CLI exception (H14, AC-117); listed only, never run by a test |
| I13 | `reports/tdac/__fixtures__/tdac-baseline.fixture.ts:273` | create | parameter `status` (`:278`) and `...over` | test fixture of `tdac-baseline.database.spec.ts` (not a spec file, but test-only code under `src`) | allowed — test fixture |

## Writers of `Case.status` (12)

| # | Call (file:line) | Operation | How `status` is set | Path that reaches it | Treatment |
|---|---|---|---|---|---|
| C1 | `cases/cases.service.ts:1944` | create | `context.prepare({ ...baseCaseData })`; `baseCaseData` built at `:1658` with `status: dto.status ?? CaseStatus.TIEP_NHAN` (`:1662`) | `POST /cases` with `caseProvenance: FROM_PETITION` | **closed for TAM_DINH_CHI / DINH_CHI** in Task 113 (AC-114); stays on the list |
| C2 | `cases/cases.service.ts:2070` | create | same `baseCaseData` (`:1662`), after `...incidentSourceToCase(incident)` | `POST /cases` with `caseProvenance: FROM_INCIDENT` | **closed for TAM_DINH_CHI / DINH_CHI** in Task 113 (AC-114) |
| C3 | `cases/cases.service.ts:2228` | create | spread `...baseCaseData` (`:1662`) | `POST /cases`, found directly / transferred / other source | **closed for TAM_DINH_CHI / DINH_CHI** in Task 113 (AC-114); the register's internal path of BR-17 is the only exception |
| C4 | `cases/cases.service.ts:2894` | update | variable `updateData` built at `:2397`, spread `...(dto.status !== undefined && { status: dto.status })` (`:2404`) | `PUT /cases/:id` | **closed** in Task 113: refused per adopted case; an unadopted case goes through the register in the same transaction (AC-109) |
| C5 | `cases/governance/legal-workflow.service.ts:1167` | update | literal key `status: plan.status` (`:1170`) | `POST /cases/:id/actions/:requestId/execute` (approved legal action) | allow-list: the governed door for adopted cases (BR-06) |
| C6 | `cases/governance/legal-workflow.service.ts:1334` | create | literal `'TIEP_NHAN'` (`:1372`) | same route, action `SPLIT_CASE` (new case split off) | allowed |
| C7 | `petitions/petitions.service.ts:1695` | create | `context.prepare({ status: CaseStatus.TIEP_NHAN, ... })` (`:1701`) | `POST /petitions/:id/convert-case` | allowed |
| C8 | `incidents/incidents.service.ts:2639` | create | `context.prepare({ status: 'TIEP_NHAN', ... })` (`:2651`) | `POST /incidents/:id/prosecute` | allowed |
| C9 | `legacy-migration/legacy-migration.service.ts:388` | create | literal `'TIEP_NHAN'` (`:390`); the case mapper puts no `status` in the data | `POST /legacy-migration/commit` (ADMIN) | allowed — legacy-migration exception (AC-117) |
| C10 | `legacy-migration/cli/enrich-status.ts:53` | update | literal key `status: tt` (`:53`) | CLI `enrich-status` | allowed — CLI exception (H14, AC-117); listed only, never run by a test |
| C11 | `legacy-migration/trang-thai/ap-trang-thai-he-cu.ts:312` | update | variable `data` built at `:309` (same as I12) | CLI `chay(--ap-dung)`, target may be `TAM_DINH_CHI` | allowed — CLI exception (H14, AC-117); listed only |
| C12 | `reports/tdac/__fixtures__/tdac-baseline.fixture.ts:234` | create | parameter `status` (`:239`) and `...over` | test fixture of `tdac-baseline.database.spec.ts` | allowed — test fixture |

## Dynamic keys checked by hand (not writers of `status`)

| Call (file:line) | Model | Key | Why it cannot be `status` |
|---|---|---|---|
| `incidents/incidents.service.ts:1548` (`PUT /incidents/:id`) | Incident | `updateData[f]` (`:1458`, `:1483`), `f: string` | `f` runs over the literal lists `fields` (`:1383-1455`) and `dateFields` (`:1462-1479`); neither holds `status`. This call DOES write the register's columns (as-is H13) — Task 109 makes them read-only here (AC-115) |
| `legacy-migration/cli/backfill-consolidate.ts:242` | Case | `data[col]` (`:201`), `col: string` | `col` comes from `STRING_COLS` / `DATE_COLS` / `BOOL_COLS` of the same file (`:25`, `:56`, `:65`); no entry is `status` |
| `legacy-migration/cli/enrich-totung.ts:114` | Case | `data[d.o]` (`:105`) | key typed `OTroTung`, a literal union without `"status"` |
| `incidents/incidents.service.ts:1920` (`decisionData`) | Incident | `decisionData[spec.number]`, `decisionData[spec.date]` (`:1905-1906`) | literal unions of decision-number / decision-date columns (the call itself is writer I2) |

## Calls on the two models that do not write `status` (reviewed)

Incident (18): `incidents.service.ts:1615` (result), `:1737` (soft delete), `:2066` (extend deadline), `:3009` (restore);
`incidents-handoff.service.ts:149, :230, :296` (intake stage); `bulk/incidents.bulk.service.ts:458` (bulk delete; `status`
only in `where`), `:562` (bulk restore); `processing-flow/gateway/incident.adapter.ts:79` (deadline);
`cases/governance/legal-workflow.service.ts:1424` (link); `cases/cases.service.ts:3111` (unlink);
`xlsx-imports/commit.service.ts:473` (create, column default `TIEP_NHAN`); `legacy-migration/cli/backfill-ma-ho-so.ts:262,
:385`; `legacy-migration/cli/nap-nguon-don.ts:122`; `legacy-migration/cli/sua-ngay-tdc-vu-viec.ts:133` (dates of TĐC
incidents, not the status); `incidents.service.ts:1548` (above).

Case (33): `cases.service.ts:3117, :3168` (soft delete; `status` only in `where`), `:3305` (restore), `:3479, :3539`
(assign), `:3658` (TĐC reason backfill, no status); `bulk/cases.bulk.service.ts:418` (bulk assign), `:667` (bulk delete),
`:789` (bulk restore); `governance/case-governance.service.ts:737, :878, :1436`; `governance/case-field-schema.service.ts:744`;
`governance/legal-workflow.service.ts:1065, :1428, :1446`; `case-child-access/case-child-access.service.ts:478`;
`incidents/incidents.service.ts:1731`; `processing-flow/gateway/case.adapter.ts:87`; `xlsx-imports/commit.service.ts:452`
(create, column default); `legacy-migration/legacy-migration.service.ts:383` (re-import; the case mapper has no
`status`); `legacy-migration/cli/backfill-case-code.ts:79`, `backfill-consolidate.ts:242`, `backfill-ma-ho-so.ts:257, :348`,
`bu-ngay-tiep-nhan-vuan.ts:67`, `enrich-subjects.ts:159`, `enrich-totung.ts:114`, `seed-ho-so-di-tru-mau.ts:97`,
`verify-backfill-parity.ts:90`, `nap-nguon-don.ts:118`, `purge-uat-cases.ts:26`, `recode-ls-to-va.ts:52`.

## Counts (the initial allow-list)

| Model | Writers of `status` | of which closed for TĐC/ĐC later (still listed) | of which test-only (fixture) |
|---|---|---|---|
| Incident | **13** | 2 (I5, I7 — Task 109) | 1 (I13) |
| Case | **12** | 4 (C1–C4 — Task 113) | 1 (C12) |

What the counts include: every `.ts` file under `backend/src` except `*.spec.ts` — services, controllers' services, the
legacy-migration service and its CLI under `src/legacy-migration/cli` and `src/legacy-migration/trang-thai`, and the one
test fixture under `src/reports/tdac/__fixtures__` (a gate that scans `src` without `*.spec.ts` meets it; a gate that
also leaves out `__fixtures__` uses 12 and 11).

What the counts exclude: `*.spec.ts` files (before this task the script flagged 38 calls there, 18 on incidents and 20 on
cases, not reviewed by hand; they write a scratch database or a mock); SQL migrations under `backend/prisma/migrations`;
seeds and scripts outside `backend/src`; dynamic-key writes whose key list holds no `status` (table above); writes
whose `status` appears only in `where`.

The characterization of the side doors is pinned by `src/incidents/incident-status-side-doors-baseline.database.spec.ts`
(I5, I7, the register columns of `PUT /incidents/:id`, soft delete) and
`src/cases/case-status-side-doors-baseline.database.spec.ts` (C1–C3 through `POST /cases`, soft delete). C4 is pinned by
`src/cases/case-suspension-baseline.database.spec.ts`; I2 by `src/incidents/incident-suspension-baseline.database.spec.ts`.
The CLI writers (I12, C10, C11) are listed only and never run.
