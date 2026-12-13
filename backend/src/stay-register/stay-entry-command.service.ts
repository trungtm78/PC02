import { Injectable } from '@nestjs/common';
import {
  LyDoTamDinhChiVuAn,
  LyDoTamDinhChiVuViec,
  Prisma,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
  type CapDoToiPham,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { RecordSubject } from '../common/utils/precise-scope';
import {
  recordInActionScope,
  recordInScope,
} from '../common/utils/scope-filter.util';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { PrismaService } from '../prisma/prisma.service';
import { STAY_DIRECTORY_TYPE } from './stay-directory-types';
import { nextStayCode } from './stay-entry-code';
import { entryNotFound } from './stay-entry-query.service';
import {
  assertCanDelete,
  assertKnownDirectoryEntry,
  assertRegisterAcceptsRecord,
  assertRequiredOnSave,
  assertSanity,
  duplicateKey,
  entryFlags,
  STAY_REQUIRED_FIELDS,
  type StayRequiredField,
  type StaySanityField,
} from './stay-entry.rules';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import type { StayActor } from './stay-register.service';
import { StayRuleError } from './stay-errors';

type Tx = Prisma.TransactionClient;
type Scope = DataScope | null | undefined;

/** A calendar day: a `YYYY-MM-DD` string (the body of a route) or a date (read as a day in Việt Nam). */
export type DayInput = Date | string | null | undefined;

/**
 * The cells of an entry a person types, in the order of the form. Left out (`undefined`) = not given (an edit leaves the
 * cell as it is); `null` or blank = emptied.
 */
export interface StayEntryFields {
  crimeId?: string | null;
  crimeAbbreviation?: string | null;
  content?: string | null;
  receivedOn?: DayInput;
  occurredOn?: DayInput;
  severity?: CapDoToiPham | null;
  assignmentDecisionNumber?: string | null;
  assignmentDecisionDate?: DayInput;
  prosecutionDecisionNumber?: string | null;
  prosecutionDecisionDate?: DayInput;
  decisionNumber?: string | null;
  decisionDate?: DayInput;
  reasonCodes?: string[] | null;
  legalBasisClause?: string | null;
  legalBasisContent?: string | null;
  fileStatusId?: string | null;
  resolutionResultId?: string | null;
  assignedTeamId?: string | null;
  custodyOfficerId?: string | null;
  note?: string | null;
}

export interface CreateStayEntryInput extends StayEntryFields {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** Against a save sent twice: the same key gives back the same entry. */
  requestKey?: string | null;
  /** "Vẫn lưu" (AC-17): saved although the register has the same decision. */
  confirmDuplicate?: boolean;
}

export interface UpdateStayEntryInput extends StayEntryFields {
  /** The `updatedAt` of the entry the person acted on (BR-20). */
  expectedUpdatedAt: string | Date;
}

export interface CreateStayEntryResult {
  entry: StayEntry;
  /** False when the request key had already created this entry: nothing was written this time. */
  created: boolean;
}

/** What the confirmation of a delete names (AC-70), and what a delete took away. */
export interface StayEntryDeletion {
  id: string;
  code: string;
  accusedCount: number;
  reviewCount: number;
}

/** The confirmation of a delete, with the stamp the delete must then carry. */
export interface StayEntryDeletionImpact extends StayEntryDeletion {
  updatedAt: Date;
}

/** The cells, in the order of the form (a history row, an audit line and an error name them in this order). */
const ENTRY_FIELDS = [
  'crimeId',
  'crimeAbbreviation',
  'content',
  'receivedOn',
  'occurredOn',
  'severity',
  'assignmentDecisionNumber',
  'assignmentDecisionDate',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'decisionNumber',
  'decisionDate',
  'reasonCodes',
  'legalBasisClause',
  'legalBasisContent',
  'fileStatusId',
  'resolutionResultId',
  'assignedTeamId',
  'custodyOfficerId',
  'note',
] as const satisfies readonly (keyof StayEntryFields & keyof StayEntry)[];
type EntryField = (typeof ENTRY_FIELDS)[number];

/** The cells as the entry stores them. */
type EntryValues = { [F in EntryField]: StayEntry[F] };

const DAY_FIELDS: ReadonlySet<EntryField> = new Set([
  'receivedOn',
  'occurredOn',
  'assignmentDecisionDate',
  'prosecutionDecisionDate',
  'decisionDate',
]);
const SANITY_FIELDS: readonly StaySanityField[] = [
  'decisionNumber',
  'decisionDate',
  'receivedOn',
  'occurredOn',
];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};

/**
 * The date-only value (midnight UTC) of a calendar day. A value that is not a day is handed on as an invalid date, for
 * the sanity check of the register to name the cell (`STAY_DATE_INVALID`).
 */
function dayOf(value: DayInput): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    return DATE_ONLY.test(value)
      ? new Date(`${value}T00:00:00.000Z`)
      : new Date(Number.NaN);
  }
  const day = ngayVN(value);
  return day === '' ? value : new Date(`${day}T00:00:00.000Z`);
}

/** A cell as the entry stores it: text trimmed (blank is nothing), a day date-only, reasons without blanks or repeats. */
function storedValue<F extends EntryField>(
  field: F,
  raw: StayEntryFields[F],
): EntryValues[F] {
  if (field === 'reasonCodes') {
    const codes = ((raw as string[] | null) ?? [])
      .map((code) => code.trim())
      .filter((code) => code !== '');
    return [...new Set(codes)] as EntryValues[F];
  }
  if (DAY_FIELDS.has(field)) return dayOf(raw as DayInput) as EntryValues[F];
  if (field === 'severity') return (raw ?? null) as EntryValues[F];
  return trimmed(raw as string | null) as EntryValues[F];
}

/** The cells the input gives, as stored. */
function givenValues(input: StayEntryFields): Partial<EntryValues> {
  const given: Partial<Record<EntryField, unknown>> = {};
  for (const field of ENTRY_FIELDS) {
    if (input[field] !== undefined)
      given[field] = storedValue(field, input[field]);
  }
  return given as Partial<EntryValues>;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return (
      a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    );
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** A cell for a history row: a day as `YYYY-MM-DD`, nothing as SQL NULL. */
function historyValue(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null || value === undefined) return Prisma.DbNull;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value as Prisma.InputJsonValue;
}

const pick = <T extends object, K extends keyof T>(
  values: T,
  keys: readonly K[],
): Pick<T, K> =>
  Object.fromEntries(keys.map((key) => [key, values[key]])) as Pick<T, K>;

const requiredOf = (recordKind: StayRecordKind, values: EntryValues) => ({
  recordKind,
  ...pick(values, [
    'crimeId',
    'content',
    'decisionNumber',
    'decisionDate',
    'assignedTeamId',
  ]),
});

const isRequiredField = (
  field: EntryField,
): field is EntryField & StayRequiredField =>
  (STAY_REQUIRED_FIELDS as readonly string[]).includes(field);
const isSanityField = (
  field: EntryField,
): field is EntryField & StaySanityField =>
  (SANITY_FIELDS as readonly string[]).includes(field);

/** The permission resource, and the audit subject, of a register. */
function subjectOf(register: StayRegisterKind): RecordSubject {
  return register === StayRegisterKind.SUSPENSION
    ? 'SuspensionEntry'
    : 'DiscontinuationEntry';
}

/** One entry against the person's reach: its team is the custody unit, its owner the custody officer (BR-18). */
function reaches(
  entry: { assignedTeamId: string | null; custodyOfficerId: string | null },
  scope: Scope,
  op: 'read' | 'write',
  register: StayRegisterKind,
): boolean {
  return recordInScope(
    { assignedTeamId: entry.assignedTeamId, ownerId: entry.custodyOfficerId },
    scope,
    op,
    subjectOf(register),
  );
}

/**
 * The reasons of a suspension, per kind of record (the TĐC catalogues of the incidents and of the cases); `null` for
 * the discontinuation register, which has no catalogue of its own yet: its reasons are not checked.
 */
function reasonCatalogue(
  register: StayRegisterKind,
  recordKind: StayRecordKind,
): readonly string[] | null {
  if (register !== StayRegisterKind.SUSPENSION) return null;
  return recordKind === StayRecordKind.INCIDENT
    ? Object.values(LyDoTamDinhChiVuViec)
    : Object.values(LyDoTamDinhChiVuAn);
}

/** Codes the database reports a unique violation with: Prisma's, and PostgreSQL's through the driver adapter. */
const UNIQUE_VIOLATION_CODES = new Set(['P2002', '23505']);

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, meta, cause } = error as {
    code?: unknown;
    meta?: {
      code?: unknown;
      driverAdapterError?: { cause?: { originalCode?: unknown } };
    };
    cause?: { originalCode?: unknown };
  };
  return [
    code,
    meta?.code,
    meta?.driverAdapterError?.cause?.originalCode,
    cause?.originalCode,
  ].some(
    (candidate) =>
      typeof candidate === 'string' && UNIQUE_VIOLATION_CODES.has(candidate),
  );
}

/**
 * The entry a request key already created: given back when it is this command's own (typed by hand by the same
 * person, in the same register, for the same kind of record), `ENTRY_REQUEST_KEY_REUSED` otherwise.
 */
function replayOf(
  sent: StayEntry,
  input: CreateStayEntryInput,
  actor: StayActor,
): CreateStayEntryResult {
  if (
    sent.source !== StaySource.MANUAL ||
    sent.createdById !== actor.id ||
    sent.register !== input.register ||
    sent.recordKind !== input.recordKind
  ) {
    throw new StayRuleError(STAY_ERROR.ENTRY_REQUEST_KEY_REUSED);
  }
  return { entry: sent, created: false };
}

/**
 * The entry, within the person's reach for reading AND for the command, else `ENTRY_NOT_FOUND` (an entry one may read
 * but not act on is not there for a command: AC-74). Changing is measured by the `edit` reach; deleting by the reach of
 * its own permission (`delete`, a scoped action: "Sổ: cán bộ" edits the team's entries and deletes only its own).
 * `lock` holds the row for the rest of the transaction first.
 */
async function reachableEntry(
  client: Tx,
  scope: Scope,
  id: string,
  command: 'change' | 'delete',
  lock: boolean,
): Promise<StayEntry> {
  if (lock)
    await client.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${id} FOR UPDATE`;
  const entry = await client.stayEntry.findUnique({ where: { id } });
  const actsOn = (row: StayEntry): boolean =>
    command === 'change'
      ? reaches(row, scope, 'write', row.register)
      : recordInActionScope(
          { assignedTeamId: row.assignedTeamId, ownerId: row.custodyOfficerId },
          scope,
          subjectOf(row.register),
          'delete',
        );
  if (
    !entry ||
    !reaches(entry, scope, 'read', entry.register) ||
    !actsOn(entry)
  ) {
    entryNotFound();
  }
  return entry;
}

/** BR-20: the entry the person acted on is the one stored, else 409 with the stamp stored now. */
function assertSameStamp(entry: StayEntry, expected: string | Date): void {
  if (new Date(expected).getTime() !== entry.updatedAt.getTime()) {
    throw new StayRuleError(STAY_ERROR.ENTRY_CHANGED, {
      updatedAt: entry.updatedAt.toISOString(),
    });
  }
}

/**
 * The custody unit and officer of an entry must leave it within the person's reach of changing (matrix of section 2:
 * "đơn vị mới phải trong phạm vi ghi của người sửa"; AC-106). `field` names the cell that moved it.
 */
function assertCustodyInReach(
  values: Pick<EntryValues, 'assignedTeamId' | 'custodyOfficerId'>,
  scope: Scope,
  register: StayRegisterKind,
  field: 'assignedTeamId' | 'custodyOfficerId',
): void {
  if (!reaches(values, scope, 'write', register))
    throw new StayRuleError(STAY_ERROR.CUSTODY_OUT_OF_REACH, { field });
}

/**
 * The commands of an entry of the register itself (L3, L11): typed by hand, edited, deleted. The entries that follow
 * the status of a record are opened and closed by `StayRegisterService`, never here.
 *
 * Every command runs in ONE transaction: the row locked, the stamp compared (BR-20), the reach (the scope of the
 * register's resource: the `edit` reach to create and edit, the `delete` reach to delete; holding the permission at all
 * is the route's), the
 * rules, then the write, its history rows and one audit line of metadata (BR-24).
 */
@Injectable()
export class StayEntryCommandService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * "+ Tạo mới" (L3): an ACTIVE entry of source MANUAL, "Lần thứ" 1, with a code of the decision year (BR-25). The six
   * cells marked * are required (BR-27), the data must make sense, the directory values exist, the custody unit is within
   * the person's reach; a decision already in the register is answered with the entry that has it unless confirmed.
   *
   * @param now the clock: "today" of the date checks.
   */
  async create(
    actor: StayActor,
    scope: Scope,
    input: CreateStayEntryInput,
    now: Date = new Date(),
  ): Promise<CreateStayEntryResult> {
    return this.prisma.$transaction(async (tx) => {
      assertRegisterAcceptsRecord(input.register, input.recordKind);
      const requestKey = trimmed(input.requestKey);
      if (requestKey !== null) {
        const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
        if (sent) return replayOf(sent, input, actor);
      }

      const all = Object.fromEntries(
        ENTRY_FIELDS.map((field) => [field, storedValue(field, input[field])]),
      ) as EntryValues;
      assertRequiredOnSave({
        source: StaySource.MANUAL,
        operation: 'CREATE',
        values: requiredOf(input.recordKind, all),
      });
      assertSanity(all, { today: now });
      await assertReferences(tx, input.register, input.recordKind, all);
      assertCustodyInReach(all, scope, input.register, 'assignedTeamId');
      if (input.confirmDuplicate !== true)
        await refuseDuplicate(tx, scope, input.register, input.recordKind, all);

      // Under a savepoint: a save sent twice at the same moment meets the unique request key here, and is answered
      // with the entry of the first, the number of the code given back.
      await tx.$executeRawUnsafe('SAVEPOINT stay_manual_entry');
      let entry: StayEntry;
      try {
        const code = await nextStayCode(
          tx,
          input.register,
          all.decisionDate,
          now,
        );
        entry = await tx.stayEntry.create({
          data: {
            ...all,
            code,
            register: input.register,
            recordKind: input.recordKind,
            source: StaySource.MANUAL,
            missingDecision: entryFlags(
              StaySource.MANUAL,
              requiredOf(input.recordKind, all),
            ).missingDecision,
            officerUnassigned: all.custodyOfficerId === null,
            requestKey,
            createdById: actor.id,
          },
        });
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT stay_manual_entry');
      } catch (error) {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT stay_manual_entry');
        if (isUniqueViolation(error) && requestKey !== null) {
          const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
          if (sent) return replayOf(sent, input, actor);
        }
        throw error;
      }

      await tx.stayEntryChange.create({
        data: {
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.CREATE,
          newValue: {
            source: entry.source,
            register: entry.register,
            recordKind: entry.recordKind,
          },
          changedById: actor.id,
        },
      });
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_CREATED,
          subject: subjectOf(entry.register),
          subjectId: entry.id,
          metadata: {
            code: entry.code,
            register: entry.register,
            recordKind: entry.recordKind,
            source: entry.source,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return { entry, created: true };
    });
  }

  /**
   * "Sửa" (L11): the cells sent that differ from the stored ones are written, one history row each (old and new value)
   * and one audit line naming the cells. A cell changed to blank is refused when required; an entry saved incomplete is
   * held only to the cells changed (BR-27). The code never changes, whatever the decision date becomes (BR-39). Nothing
   * changed: nothing is written.
   */
  async update(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: UpdateStayEntryInput,
    now: Date = new Date(),
  ): Promise<StayEntry> {
    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(tx, scope, id, 'change', true);
      assertSameStamp(entry, input.expectedUpdatedAt);

      const given = givenValues(input);
      const changed = ENTRY_FIELDS.filter(
        (field) => field in given && !sameValue(given[field], entry[field]),
      );
      if (changed.length === 0) return entry;
      const after: EntryValues = {
        ...pick(entry, ENTRY_FIELDS),
        ...pick(given as EntryValues, changed),
      };

      assertRequiredOnSave({
        source: entry.source,
        operation: 'EDIT',
        values: requiredOf(entry.recordKind, after),
        missingInfo: entry.missingInfo,
        changed: changed.filter(isRequiredField),
      });
      assertSanity(after, {
        today: now,
        changed: changed.filter(isSanityField),
      });
      await assertReferences(
        tx,
        entry.register,
        entry.recordKind,
        pick(after, changed),
      );
      const moved = (['assignedTeamId', 'custodyOfficerId'] as const).filter(
        (field) => changed.includes(field),
      );
      if (moved.length > 0)
        assertCustodyInReach(after, scope, entry.register, moved[0]);

      const flags = entryFlags(
        entry.source,
        requiredOf(entry.recordKind, after),
      );
      const updated = await tx.stayEntry.update({
        where: { id: entry.id },
        data: {
          ...pick(after, changed),
          // An entry opened from an incident without a basis is incomplete too (the door's rule, AC-23).
          missingInfo:
            flags.missingInfo ||
            (entry.source === StaySource.FROM_INCIDENT &&
              after.legalBasisClause === null &&
              after.legalBasisContent === null),
          missingDecision: flags.missingDecision,
          officerUnassigned: after.custodyOfficerId === null,
        },
      });
      await tx.stayEntryChange.createMany({
        data: changed.map((field) => ({
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.UPDATE,
          field,
          oldValue: historyValue(entry[field]),
          newValue: historyValue(after[field]),
          changedById: actor.id,
        })),
      });
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_UPDATED,
          subject: subjectOf(entry.register),
          subjectId: entry.id,
          metadata: { code: entry.code, fields: changed },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return updated;
    });
  }

  /**
   * What the confirmation of a delete names (AC-70): the code, the accused and the review rows that go with the entry.
   * An entry that may not be deleted is refused here already, with the code of the reason (BR-19, AC-71).
   */
  async deletionImpact(
    scope: Scope,
    id: string,
  ): Promise<StayEntryDeletionImpact> {
    const entry = await reachableEntry(this.prisma, scope, id, 'delete', false);
    assertCanDelete(entry, 'PLAIN');
    return {
      ...(await this.dependants(this.prisma, entry)),
      updatedAt: entry.updatedAt,
    };
  }

  /**
   * "Xoá" (F3, L11): an ACTIVE entry typed by hand or imported, never linked to a record (BR-19); anything else is
   * refused with the code of the reason, which the screen turns into an invitation to archive. The children go first
   * (alert marks, batch rows, history, review rows with the corrections before the rows they correct, accused), then the
   * entry; the code is not given again (BR-25). The audit line keeps the code and the counts, no content.
   */
  async remove(
    actor: StayActor,
    scope: Scope,
    id: string,
    expectedUpdatedAt: string | Date,
  ): Promise<StayEntryDeletion> {
    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(tx, scope, id, 'delete', true);
      assertSameStamp(entry, expectedUpdatedAt);
      assertCanDelete(entry, 'PLAIN');
      const deletion = await this.dependants(tx, entry);

      const own = { entryId: entry.id };
      await tx.stayAlertSent.deleteMany({ where: own });
      await tx.stayImportBatchRow.deleteMany({ where: own });
      await tx.stayEntryChange.deleteMany({ where: own });
      await tx.stayEntryReview.deleteMany({
        where: { ...own, correctsReviewId: { not: null } },
      });
      await tx.stayEntryReview.deleteMany({ where: own });
      await tx.stayEntryAccused.deleteMany({ where: own });
      await tx.stayEntry.delete({ where: { id: entry.id } });

      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_DELETED,
          subject: subjectOf(entry.register),
          subjectId: entry.id,
          metadata: {
            code: entry.code,
            register: entry.register,
            recordKind: entry.recordKind,
            source: entry.source,
            accusedCount: deletion.accusedCount,
            reviewCount: deletion.reviewCount,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return deletion;
    });
  }

  private async dependants(
    client: Tx,
    entry: StayEntry,
  ): Promise<StayEntryDeletion> {
    const own = { entryId: entry.id };
    return {
      id: entry.id,
      code: entry.code,
      accusedCount: await client.stayEntryAccused.count({ where: own }),
      reviewCount: await client.stayEntryReview.count({ where: own }),
    };
  }
}

/**
 * Whether a directory item is offered for `recordKind`: an item with `metadata.recordKinds` only for those kinds, one
 * without it (an item an administrator added) for every kind.
 */
function servesKind(
  metadata: Prisma.JsonValue,
  recordKind: StayRecordKind,
): boolean {
  const kinds =
    metadata !== null &&
    typeof metadata === 'object' &&
    !Array.isArray(metadata)
      ? metadata.recordKinds
      : undefined;
  return !Array.isArray(kinds) || kinds.includes(recordKind);
}

/**
 * The directory values among `values` exist (AC-79): the crime, the two directory items of the register's own types
 * (a "Kết quả giải quyết" offered for the entry's kind of record; switched on, since `values` holds only cells being
 * set, so an entry still pointing at an item switched off later keeps saving), the custody officer, a
 * custody unit that is still working (a stopped team is not chosen again, E-05; its row is held for share so that a
 * merge or a stop of the team waits for this transaction), and every reason in the register's catalogue.
 */
async function assertReferences(
  tx: Tx,
  register: StayRegisterKind,
  recordKind: StayRecordKind,
  values: Partial<EntryValues>,
): Promise<void> {
  const known = async (
    field: EntryField,
    id: string | null | undefined,
    find: (id: string) => Promise<unknown>,
  ) => {
    if (id === null || id === undefined) return;
    assertKnownDirectoryEntry(field, id, (await find(id)) ? [id] : []);
  };
  await known('crimeId', values.crimeId, (id) =>
    tx.crime.findUnique({ where: { id }, select: { id: true } }),
  );
  for (const [field, type] of [
    ['fileStatusId', STAY_DIRECTORY_TYPE.FILE_STATUS],
    ['resolutionResultId', STAY_DIRECTORY_TYPE.RESOLUTION_RESULT],
  ] as const) {
    await known(field, values[field], async (id) => {
      const item = await tx.directory.findFirst({
        where: { id, type },
        select: { id: true, metadata: true, isActive: true },
      });
      return (
        item !== null && item.isActive && servesKind(item.metadata, recordKind)
      );
    });
  }
  await known('assignedTeamId', values.assignedTeamId, async (id) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "teams" WHERE id = ${id} AND status = 'ACTIVE' FOR SHARE`;
    return rows.length > 0;
  });
  await known('custodyOfficerId', values.custodyOfficerId, (id) =>
    tx.user.findUnique({ where: { id }, select: { id: true } }),
  );
  const catalogue = reasonCatalogue(register, recordKind);
  if (catalogue !== null) {
    for (const code of values.reasonCodes ?? [])
      assertKnownDirectoryEntry('reasonCodes', code, catalogue);
  }
}

/**
 * BR-15 for a form: an entry of the same register and kind of record with the same decision (number without spaces nor
 * case, date, custody unit) refuses the save with the entry that has it, or without naming it when the person may not
 * read it. Every status counts: a decision already recorded is the same decision.
 */
async function refuseDuplicate(
  tx: Tx,
  scope: Scope,
  register: StayRegisterKind,
  recordKind: StayRecordKind,
  values: EntryValues,
): Promise<void> {
  const key = duplicateKey({ register, recordKind, ...values });
  if (key === null) return;
  const candidates = await tx.stayEntry.findMany({
    where: {
      register,
      recordKind,
      decisionDate: values.decisionDate,
      assignedTeamId: values.assignedTeamId,
      decisionNumber: { not: null },
    },
    select: {
      id: true,
      code: true,
      register: true,
      recordKind: true,
      decisionNumber: true,
      decisionDate: true,
      assignedTeamId: true,
      custodyOfficerId: true,
      status: true,
    },
    orderBy: { createdAt: 'asc' },
  });
  const same = candidates.filter((c) => duplicateKey(c) === key);
  if (same.length === 0) return;
  // The ACTIVE one first: it is the one the person most likely means.
  same.sort(
    (a, b) =>
      Number(b.status === StayEntryStatus.ACTIVE) -
      Number(a.status === StayEntryStatus.ACTIVE),
  );
  const visible = same.find((c) => reaches(c, scope, 'read', register));
  throw new StayRuleError(
    STAY_ERROR.DUPLICATE_DECISION,
    visible ? { entryId: visible.id, code: visible.code } : { visible: false },
  );
}
