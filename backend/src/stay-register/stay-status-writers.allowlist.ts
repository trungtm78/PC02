/**
 * The allow-list of the one-door gate (SPEC BR-40, BR-41, AC-116; `stay-status-writers.gate.spec.ts`).
 *
 * Every place in `backend/src` (outside `*.spec.ts`) that writes the `status` of an incident, or one of the columns the
 * register writes on it (K-02, BR-21), is listed here with the count of its write sites, pinned. The gate reads the
 * code with the TypeScript compiler and compares: a write site that is not listed, or a count that differs, turns it
 * red. Adding a writer is therefore a change of this file, reviewed with the reason it gives.
 *
 * The list started from Task 108's inventory (`stay-status-writers.inventory.md`, ids I1-I13 for incidents, C1-C12 for
 * cases); the ids are kept on each entry.
 *
 * Two stages (BR-41: incidents first, cases after): the incident part is enforced since Task 15 (Milestone 1); the case
 * part is enforced since Task 113 (Milestone 3), which filled `CASE_WRITERS` from the inventory's C1-C12 (plus the
 * writers the register itself added to `cases`) and turned its stage on.
 */

/** The register's one door (BR-03): the only file allowed to move a record into or out of Tạm đình chỉ. */
export const STAY_DOOR_FILE = 'stay-register/stay-register.service.ts';

/**
 * The files that may call the door's commands for a case (Vụ án): `openForCase`, `closeForCase`,
 * `moveToDiscontinuation` (BR-03, BR-06, BR-40). They move the case themselves and leave the register's columns to the
 * door. A new caller is a change of this list, reviewed.
 */
export const CASE_DOOR_CALLERS: readonly string[] = [
  // PUT /cases/:id of a case not under legal actions (AC-109).
  'cases/cases.service.ts',
  // The execution of a legal action on an adopted case (AC-27).
  'cases/governance/legal-workflow.service.ts',
];

/**
 * The files that may call `createForStayEntry` of the incidents or of the cases: it makes a record already in Tạm đình chỉ
 * or Đình chỉ, with a status no other creation gives, so it is called only by the register's own action service, in the
 * transaction that attaches the entry and restores it (BR-17, Task 73). A new caller is a change of this list, reviewed.
 */
export const NEW_RECORD_CALLERS: readonly string[] = [
  'stay-register/stay-case-action.service.ts',
];

/**
 * The columns of an incident the register writes (K-02, BR-21): suspension decision, reasons, basis, counter,
 * restoration, limitation and review. A write of any of them outside the door is a writer of the gate too.
 */
export const INCIDENT_REGISTER_COLUMNS = [
  'soQuyetDinhTamDinhChiVV',
  'ngayTamDinhChiVV',
  'lyDoTamDinhChiVuViec',
  'lyDoTamDinhChiText',
  'canCuTamDinhChi',
  'soLanTamDinhChiVV',
  'soQuyetDinhPhucHoiVV',
  'ngayPhucHoiVV',
  'ketQuaPhucHoiVuViec',
  'ngayHetThoiHieuVV',
  'daRaSoatVV',
  'ngayRaSoatVV',
] as const;

/**
 * The columns of a case the register writes (K-02, BR-21): suspension and discontinuation decision, reasons, basis,
 * counter, restoration, limitation and review. The two `tdcKhacPhuc*` columns (remedy of the reason) are the officer's
 * own text and not the register's, so they are not here.
 */
export const CASE_REGISTER_COLUMNS = [
  'soQuyetDinhTamDinhChi',
  'ngayTamDinhChi',
  'lyDoTamDinhChiVuAn',
  'lyDoTamDinhChiText',
  'canCuTamDinhChiVuAn',
  'soLanTamDinhChi',
  'soQDDinhChiVuAn',
  'ngayDinhChiVuAn',
  'soQuyetDinhPhucHoi',
  'ngayPhucHoi',
  'canCuPhucHoiVuAn',
  'ketQuaPhucHoiVuAn',
  'ngayHetThoiHieu',
  'daRaSoat',
  'ngayRaSoat',
] as const;

/**
 * Why a writer outside the door may still write a status of the suspension phase (Tạm đình chỉ, Phục hồi nguồn tin,
 * the two expiry statuses), a column of the register, or data the gate cannot read (`opaque`). A closed set: a new
 * reason is a reviewed change of this file, never a free text on an entry.
 */
export const SUSPENSION_EXCEPTIONS = {
  /** BR-40: the one exception the SPEC grants. */
  LEGACY_MIGRATION:
    'BR-40: the migration of the legacy system writes the status and the columns straight; the register is reconciled after every run (AC-117, Task 114).',
  TEST_FIXTURE:
    'Test-only code under src (a fixture of a database spec): it builds rows of a scratch database, never runs in the application.',
  /** As-is H11 and H13: the side doors Task 109 closes; they stay on the list, writing fewer values. */
  CLOSED_BY_TASK_109:
    'Side door of as-is H11/H13 that Task 109 closes for Tạm đình chỉ (AC-R12, AC-115): assigning an investigator, PUT /incidents/:id.',
  /** The legacy status door: Tạm đình chỉ and Phục hồi nguồn tin are routed through the door (Task 15). */
  EXPIRY_UNTIL_TASK_42:
    'The legacy status door (PATCH /incidents/:id/status): suspension, restoration and the two expiry statuses (Task 42, L6) go through the door; the generic write that follows moves the other statuses.',
  /** POST /incidents and the conversions create an incident: always in Tiếp nhận, the register columns typed at creation. */
  RECORD_CREATION:
    'Creation of an incident (always Tiếp nhận, as-is H13): the columns the form sends at creation are kept by Task 109 (POST /incidents unchanged).',
  /** "Tạo hồ sơ mới" from an entry that has no record (BR-17): the one creation that may name Tạm đình chỉ / Đình chỉ. */
  STAY_NEW_RECORD:
    'BR-17: "Tạo hồ sơ mới" of the register creates the record an unattached entry is restored through, already in Tạm đình chỉ / Đình chỉ, in the register\'s transaction, which attaches the entry before it ends; it never passes through a request body (BR-40, AC-114).',
  /** PUT /cases/:id of a case not under legal actions: the status moves through the door (Task 40, AC-109). */
  CASE_DIRECT_EDIT:
    'PUT /cases/:id of a case not under legal actions (AC-109): a status in or out of Tạm đình chỉ / Đình chỉ is followed by the door (`openForCase`, `closeForCase`, `moveToDiscontinuation`) in the same transaction, which writes the register columns; the columns written here are those the door left empty.',
  /** The execution of an approved legal action: the governed way into and out of the phase (BR-06). */
  LEGAL_ACTION_EXECUTION:
    'Execution of an approved legal action on an adopted case (BR-06, AC-27): the register door runs first and keeps the status and phase the case had; this write then moves the case to the status the plan names.',
  /** `PATCH /cases/:id/tdc-backfill`: writes the reason of an existing suspension without the register. */
  TDC_REASON_BACKFILL:
    'PATCH /cases/:id/tdc-backfill (CaseTdcBackfillPage): sets the suspension reason of a case suspended before the reason was recorded; it does not move the case and does not go through the register. Listed so the gate sees it; to be reconciled with the register (BR-21).',
  /** Data the gate cannot read, read by hand (Task 108's inventory, "Calls that do not write status"). */
  READ_BY_HAND:
    'The data is built where the gate cannot follow it (a parameter, a mapper, a dynamic key); the inventory traced it by hand: no status of the suspension phase and no register column.',
} as const;

export type SuspensionException = keyof typeof SUSPENSION_EXCEPTIONS;

/** The commands of the register's door a writer routes through (incidents: Task 15; cases: Task 40, Task 113). */
export type DoorCommand =
  | 'suspendIncident'
  | 'restoreIncident'
  | 'recordExpiryForIncident'
  | 'undoIncidentEnding'
  | 'openForCase'
  | 'closeForCase'
  | 'moveToDiscontinuation';

/** Kinds of write site the gate counts. */
export interface WriteCounts {
  /** Writes with a `status` key. */
  status?: number;
  /** Writes of a register column (without `status`, or with it: a site counts once per kind it has). */
  registerColumns?: number;
  /** Writes whose data the gate cannot read whole (a spread of a parameter, a dynamic key, a nested write). */
  opaque?: number;
  /** Raw SQL that updates or inserts rows of the table. */
  rawSql?: number;
}

export interface StatusWriterEntry {
  /** Relative to `backend/src`, with forward slashes. */
  file: string;
  /** The enclosing named function: `Class.method`, a function's name, or `<module>`. */
  fn: string;
  /** The write sites of this function, by kind: pinned. */
  writes: WriteCounts;
  /**
   * - `door`: the register's one door (`STAY_DOOR_FILE` only).
   * - `none`: the gate reads every value written and none is a status of the suspension phase or a register column.
   * - an exception: may write them, for the reason of `SUSPENSION_EXCEPTIONS`.
   */
  suspension: 'door' | 'none' | SuspensionException;
  /** The door's commands this function must call, itself or through a method of its class. */
  callsDoor?: readonly DoorCommand[];
  /**
   * The door runs after this function's own write (a direct edit of a case writes its columns, then the door writes the
   * entry and the register columns). Without it the gate requires the door to be reached before the first write.
   */
  doorAfterWrite?: true;
  /** Ids in `stay-status-writers.inventory.md` (I1-I13); empty for a site the inventory did not number. */
  inventory: readonly string[];
  /** What the site is, in a sentence. */
  reason: string;
}

export interface GateStage {
  /** The Prisma delegate the model is written through. */
  delegate: 'incident' | 'case';
  /** The SQL table. */
  table: 'incidents' | 'cases';
  enabled: boolean;
  /** The task that enabled the stage, or will. */
  by: string;
}

export const GATE_STAGES: Record<'Incident' | 'Case', GateStage> = {
  Incident: {
    delegate: 'incident',
    table: 'incidents',
    enabled: true,
    by: 'Task 15',
  },
  Case: { delegate: 'case', table: 'cases', enabled: true, by: 'Task 113' },
};

/** Every writer of an incident's status or register columns (stage 1, enforced). */
export const INCIDENT_WRITERS: readonly StatusWriterEntry[] = [
  // ── The register's one door ──
  {
    file: STAY_DOOR_FILE,
    fn: 'StayRegisterService.suspendIncident',
    writes: { status: 1, registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Opens the suspension entry and writes Tạm đình chỉ with the legacy columns in one transaction (L1, BR-03, BR-21).',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'StayRegisterService.restoreIncident',
    writes: { status: 1, registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Closes the entry RESTORED and sends the incident back to its status before, with the restoration columns (L5, BR-05).',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'StayRegisterService.recordExpiryForIncident',
    writes: { status: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Ends the suspension entry EXPIRED and sends the incident to the expiry status the person chose (L6.3, BR-12); no register column of the incident.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'StayRegisterService.undoIncidentEnding',
    writes: { status: 1, registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Takes back a restoration or a recorded expiry within the window (BR-35, AC-102): the incident goes back to the status, the restoration columns and the deadline it had, and the status history rows the ending wrote are deleted by their ids.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'writeRecordLimitation',
    writes: { registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Sets the legacy limitation column to the end date of the ACTIVE entry when either side is edited (BR-21, BR-34); no status.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'writeRecordReview',
    writes: { registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Sets the legacy review columns from the reviews of the ACTIVE suspension entry (L7, BR-21); no status.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'writeRecordDecision',
    writes: { registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Writes the decision, reasons and basis edited at the register on the record of its current entry (L11, BR-21); no status.',
  },
  // ── The incidents module ──
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.updateStatus',
    writes: { status: 1 },
    suspension: 'EXPIRY_UNTIL_TASK_42',
    callsDoor: [
      'suspendIncident',
      'restoreIncident',
      'recordExpiryForIncident',
    ],
    inventory: ['I2'],
    reason:
      'PATCH /incidents/:id/status: Tạm đình chỉ, Phục hồi nguồn tin and the two expiry statuses go to the door before this generic write (Task 15, Task 42).',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.create',
    writes: { status: 1, registerColumns: 1 },
    suspension: 'RECORD_CREATION',
    inventory: ['I1'],
    reason:
      'POST /incidents: the status is the literal Tiếp nhận; the register columns the create form sends are stored (as-is H13).',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.createForStayEntry',
    writes: { status: 1, registerColumns: 1 },
    suspension: 'STAY_NEW_RECORD',
    inventory: [],
    reason:
      'The register\'s "Tạo hồ sơ mới" (BR-17): creates the incident in Tạm đình chỉ with the decision of the entry, in the transaction that attaches the entry and restores it (Task 73).',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.update',
    writes: { opaque: 1 },
    suspension: 'CLOSED_BY_TASK_109',
    inventory: [],
    reason:
      'PUT /incidents/:id: no status; since Task 109 the lists behind the dynamic key updateData[f] hold no register column, a body carrying them is ignored (as-is H13, AC-115).',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.extendDeadline',
    writes: { opaque: 1 },
    suspension: 'READ_BY_HAND',
    inventory: [],
    reason:
      'Extends the deadline; the dynamic key [snapshotField] is giaHan1RuleVersionId or giaHan2RuleVersionId, never a status.',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.mergeInto',
    writes: { status: 1 },
    suspension: 'none',
    inventory: ['I3'],
    reason: 'PATCH /incidents/:id/merge: the literal Đã nhập vụ khác.',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.transferUnit',
    writes: { status: 1 },
    suspension: 'none',
    inventory: ['I4'],
    reason: 'PATCH /incidents/:id/transfer: the literal Đã chuyển đơn vị.',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.assignInvestigator',
    writes: { status: 1 },
    suspension: 'CLOSED_BY_TASK_109',
    inventory: ['I5'],
    reason:
      'PATCH /incidents/:id/assign: Đang xác minh with an investigator, else the status it had; a suspended incident keeps Tạm đình chỉ (as-is H11, AC-R12, Task 109).',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.prosecute',
    writes: { status: 1 },
    suspension: 'none',
    inventory: ['I6'],
    reason: 'POST /incidents/:id/prosecute: the literal Đã chuyển vụ án.',
  },
  {
    file: 'incidents/bulk/incidents.bulk.service.ts',
    fn: 'IncidentsBulkService.bulkAssign',
    writes: { status: 1 },
    suspension: 'CLOSED_BY_TASK_109',
    inventory: ['I7'],
    reason:
      'POST /incidents/bulk-assign: the literal Đang xác minh with an investigator; a suspended incident keeps Tạm đình chỉ since Task 109 (as-is H11, AC-R12).',
  },
  // ── Other modules ──
  {
    file: 'cases/cases.service.ts',
    fn: 'CasesService.create',
    writes: { status: 1 },
    suspension: 'none',
    inventory: ['I8'],
    reason:
      'POST /cases from an incident: the source incident is closed with the literal Đã chuyển vụ án.',
  },
  {
    file: 'petitions/petitions.service.ts',
    fn: 'PetitionsService.convertToIncident',
    writes: { status: 1 },
    suspension: 'none',
    inventory: ['I9'],
    reason:
      'POST /petitions/:id/convert-incident: a new incident in the literal Tiếp nhận.',
  },
  {
    file: 'legacy-migration/legacy-migration.service.ts',
    fn: 'LegacyMigrationService.commit',
    writes: { status: 1, registerColumns: 1, opaque: 2 },
    suspension: 'LEGACY_MIGRATION',
    inventory: ['I10', 'I11'],
    reason:
      'POST /legacy-migration/commit (ADMIN): re-import and import of legacy incidents; the mapper may put Tạm đình chỉ.',
  },
  {
    file: 'legacy-migration/trang-thai/ap-trang-thai-he-cu.ts',
    fn: 'chay',
    writes: { status: 1 },
    suspension: 'LEGACY_MIGRATION',
    inventory: ['I12'],
    reason:
      'CLI of the legacy status inference (--ap-dung); the target may be Tạm đình chỉ (as-is H14). Listed, never run by a test.',
  },
  {
    file: 'legacy-migration/cli/bu-can-bo-nhap-vu-viec.ts',
    fn: 'CAU_BU',
    writes: { rawSql: 1 },
    suspension: 'LEGACY_MIGRATION',
    inventory: [],
    reason:
      'CLI SQL that fills canBoNhapId from createdById on migrated incidents; no status, no register column.',
  },
  {
    file: 'reports/tdac/__fixtures__/tdac-baseline.fixture.ts',
    fn: 'makeIncident',
    writes: { status: 1, opaque: 1 },
    suspension: 'TEST_FIXTURE',
    inventory: ['I13'],
    reason:
      'Fixture of tdac-baseline.database.spec.ts: builds incidents of any status in the scratch database.',
  },
];

/** Every writer of a case's status or register columns (stage 2, enforced since Task 113). */
export const CASE_WRITERS: readonly StatusWriterEntry[] = [
  // ── The register's one door ──
  {
    file: STAY_DOOR_FILE,
    fn: 'StayRegisterService.writeCaseOpening',
    writes: { registerColumns: 1, opaque: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Opens an entry for a case and writes its decision cells, counter and limitation on the case (BR-21); the status is moved by the caller (the direct edit or the legal action), never here.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'StayRegisterService.closeForCase',
    writes: { registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Closes the ACTIVE entry of a case as restored and writes the restoration columns on the case (BR-05, BR-21); no status.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'StayRegisterService.discontinueCaseByExpiry',
    writes: { status: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Records the expiry on the suspension entry of a case no legal action has taken over, moves the entry to the discontinuation register and writes Đình chỉ on the case in one transaction (L6.4, BR-12, BR-33, AC-43).',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'writeRecordLimitation',
    writes: { registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Sets the legacy limitation column to the end date of the ACTIVE entry when either side is edited (BR-21, BR-34); no status.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'writeRecordReview',
    writes: { registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Sets the legacy review columns from the reviews of the ACTIVE suspension entry (L7, BR-21); no status.',
  },
  {
    file: STAY_DOOR_FILE,
    fn: 'writeRecordDecision',
    writes: { registerColumns: 1 },
    suspension: 'door',
    inventory: [],
    reason:
      'Writes the decision, reasons and basis edited at the register on the record of its current entry (L11, BR-21); no status.',
  },
  // ── The cases module ──
  {
    file: 'cases/cases.service.ts',
    fn: 'CasesService.create',
    writes: { status: 1, registerColumns: 1, opaque: 3 },
    suspension: 'RECORD_CREATION',
    inventory: ['C1', 'C2', 'C3'],
    reason:
      'POST /cases (three provenance branches): the status comes from the request, and Tạm đình chỉ / Đình chỉ are refused before anything is written (Task 113, AC-114); the register columns the legacy form sends at creation are stored (as-is H13).',
  },
  {
    file: 'cases/cases.service.ts',
    fn: 'CasesService.createForStayEntry',
    writes: { status: 1, registerColumns: 1 },
    suspension: 'STAY_NEW_RECORD',
    inventory: [],
    reason:
      'The register\'s "Tạo hồ sơ mới" (BR-17, AC-114): creates the case in Tạm đình chỉ / Đình chỉ with the decision of the entry, in the transaction that attaches the entry; the only exception to POST /cases refusing those statuses (Task 73).',
  },
  {
    file: 'cases/cases.service.ts',
    fn: 'CasesService.update',
    writes: { status: 1, registerColumns: 1, opaque: 1 },
    suspension: 'CASE_DIRECT_EDIT',
    callsDoor: ['openForCase', 'closeForCase', 'moveToDiscontinuation'],
    doorAfterWrite: true,
    inventory: ['C4'],
    reason:
      'PUT /cases/:id: an adopted case is refused a status change; a case not adopted goes through the door in the same transaction (Task 40, AC-109).',
  },
  {
    file: 'cases/cases.service.ts',
    fn: 'CasesService.putBack',
    writes: { opaque: 1 },
    suspension: 'CASE_DIRECT_EDIT',
    inventory: [],
    reason:
      'Writes back the columns the door emptied although no entry took their value (`CaseStayPlan.keep`), after the door has run (Task 40).',
  },
  {
    file: 'cases/cases.service.ts',
    fn: 'CasesService.tdcBackfill',
    writes: { registerColumns: 1 },
    suspension: 'TDC_REASON_BACKFILL',
    inventory: [],
    reason:
      'PATCH /cases/:id/tdc-backfill: one suspension reason on the case, no status change and no entry; the screen CaseTdcBackfillPage is kept (Task 100).',
  },
  {
    file: 'cases/governance/legal-workflow.service.ts',
    fn: 'LegalWorkflowService.execute',
    writes: { status: 1 },
    suspension: 'LEGAL_ACTION_EXECUTION',
    callsDoor: ['openForCase', 'closeForCase', 'moveToDiscontinuation'],
    inventory: ['C5'],
    reason:
      'POST /cases/:id/actions/:requestId/execute: the governed door for adopted cases (BR-06); the register door is called before the case moves.',
  },
  {
    file: 'cases/governance/legal-workflow.service.ts',
    fn: 'LegalWorkflowService.split',
    writes: { status: 1 },
    suspension: 'none',
    inventory: ['C6'],
    reason:
      'Action SPLIT_CASE of the same route: the new case split off is created in the literal Tiếp nhận.',
  },
  // ── Other modules ──
  {
    file: 'petitions/petitions.service.ts',
    fn: 'PetitionsService.convertToCase',
    writes: { opaque: 1 },
    suspension: 'READ_BY_HAND',
    inventory: ['C7'],
    reason:
      'POST /petitions/:id/convert-case: the data passed to `context.prepare` carries the literal Tiếp nhận and no register column (read by hand).',
  },
  {
    file: 'incidents/incidents.service.ts',
    fn: 'IncidentsService.prosecute',
    writes: { opaque: 1 },
    suspension: 'READ_BY_HAND',
    inventory: ['C8'],
    reason:
      'POST /incidents/:id/prosecute: the data passed to `context.prepare` carries the literal Tiếp nhận and no register column (read by hand).',
  },
  // ── The legacy migration: the one exception of BR-40 (reconciled after every run, Task 114) ──
  {
    file: 'legacy-migration/legacy-migration.service.ts',
    fn: 'LegacyMigrationService.commit',
    writes: { status: 1, registerColumns: 1, opaque: 2 },
    suspension: 'LEGACY_MIGRATION',
    inventory: ['C9'],
    reason:
      'POST /legacy-migration/commit (ADMIN): re-import and import of legacy cases; the case mapper puts no status and the column default is Tiếp nhận.',
  },
  {
    file: 'legacy-migration/cli/enrich-status.ts',
    fn: 'main',
    writes: { status: 1 },
    suspension: 'LEGACY_MIGRATION',
    inventory: ['C10'],
    reason:
      'CLI enrich-status: infers the status of migrated cases (as-is H14). Listed, never run by a test.',
  },
  {
    file: 'legacy-migration/trang-thai/ap-trang-thai-he-cu.ts',
    fn: 'chay',
    writes: { status: 1 },
    suspension: 'LEGACY_MIGRATION',
    inventory: ['C11'],
    reason:
      'CLI of the legacy status inference (--ap-dung); the target may be Tạm đình chỉ (as-is H14). Listed, never run by a test.',
  },
  {
    file: 'legacy-migration/cli/backfill-consolidate.ts',
    fn: 'main',
    writes: { opaque: 1 },
    suspension: 'READ_BY_HAND',
    inventory: [],
    reason:
      'CLI: the dynamic key data[col] runs over STRING_COLS / DATE_COLS / BOOL_COLS of the file; none is a status or a register column (inventory, dynamic keys).',
  },
  {
    file: 'legacy-migration/cli/enrich-totung.ts',
    fn: 'main',
    writes: { opaque: 1 },
    suspension: 'READ_BY_HAND',
    inventory: [],
    reason:
      'CLI: the dynamic key data[d.o] is typed OTroTung, a literal union without status or a register column (inventory, dynamic keys).',
  },
  {
    file: 'legacy-migration/cli/backfill-case-person.ts',
    fn: 'main',
    writes: { rawSql: 1 },
    suspension: 'READ_BY_HAND',
    inventory: [],
    reason:
      'CLI SQL that merges the supplier name into cases.metadata; no status, no register column.',
  },
  {
    file: 'reports/tdac/__fixtures__/tdac-baseline.fixture.ts',
    fn: 'makeCase',
    writes: { status: 1, opaque: 1 },
    suspension: 'TEST_FIXTURE',
    inventory: ['C12'],
    reason:
      'Fixture of tdac-baseline.database.spec.ts: builds cases of any status in the scratch database.',
  },
];
