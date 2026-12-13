import { Injectable } from '@nestjs/common';
import {
  Prisma,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  type CapDoToiPham,
  type StayEntry,
  type StayRegisterKind,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { computeLimitation, type LimitationYears } from './limitation';
import { registerSubjectOf } from './stay-entry-query.service';
import { assertFieldsFilled } from './stay-entry.rules';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import { StayRuleError } from './stay-errors';
import {
  calendarDay,
  writeRecordLimitation,
  type StayActor,
  type StayRecordRef,
} from './stay-register.service';
import { readStaySettings } from './stay-settings';

type Tx = Prisma.TransactionClient;

/** The values an ACTIVE linked entry shares with its record (BR-34), as the entry stores them (days date-only). */
export interface StaySharedValues {
  severity: CapDoToiPham | null;
  occurredOn: Date | null;
  receivedOn: Date | null;
}

/** The limitation of an entry as it stores it. */
export interface StayEntryLimitation {
  limitationEndsOn: Date | null;
  limitationMode: StayLimitationMode;
}

/**
 * One of the three commands on the limitation of an entry (BR-09), each with the stamp of the entry the person acted on
 * (BR-20): "Sửa tay" a date (`endsOn`, `YYYY-MM-DD`) with a reason; "Không áp dụng thời hiệu" with a reason; "Tính
 * lại theo quy tắc", which gives the date back to the rule.
 */
export type LimitationCommand =
  | {
      kind: 'MANUAL';
      endsOn?: string | null;
      reason?: string | null;
      expectedUpdatedAt: string | Date;
    }
  | {
      kind: 'NOT_APPLICABLE';
      reason?: string | null;
      expectedUpdatedAt: string | Date;
    }
  | { kind: 'RECOMPUTE'; expectedUpdatedAt: string | Date };

/** The cells the three commands write, in the order of the history rows. */
const ADJUSTED_FIELDS = [
  'limitationEndsOn',
  'limitationMode',
  'limitationAdjustReason',
] as const;
type AdjustedField = (typeof ADJUSTED_FIELDS)[number];
type AdjustedValues = Pick<StayEntry, AdjustedField>;

/**
 * A date set by hand the time before (AC-123): what the dialog of the next suspension suggests, never fills in. The day
 * is `YYYY-MM-DD`; `null` for "Không áp dụng thời hiệu".
 */
export interface PreviousManualLimitation {
  entryId: string;
  code: string;
  endsOn: string | null;
  mode: 'MANUAL' | 'NOT_APPLICABLE';
  reason: string | null;
}

/**
 * The columns of a record that hold the values it shares with its ACTIVE entry (BR-34): classification, day of the
 * offence, day of receipt, and the legacy limitation column.
 */
export const RECORD_SHARED_COLUMNS: Readonly<
  Record<StayRecordKind, readonly string[]>
> = {
  INCIDENT: [
    'capDoToiPham',
    'ngayXayRa',
    'ngayTiepNhanNguonTin',
    'ngayHetThoiHieuVV',
  ],
  CASE: ['capDoToiPham', 'ngayXayRa', 'receiveDate', 'ngayHetThoiHieu'],
};

/** The calendar day in Việt Nam of a date (a `Date` or the text a form sends); `null` for none. */
function dayKey(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value as string);
  // A value that is not a date is kept as it is: it differs from any stored one and is judged by the record's rules.
  return Number.isNaN(date.getTime()) ? value : ngayVN(date);
}

/** A value of a shared column, compared as the register reads it: the classification as is, a date by its day. */
function sharedKey(column: string, value: unknown): unknown {
  if (column === 'capDoToiPham') return value ?? null;
  return dayKey(value);
}

/**
 * Whether an edit of a record really CHANGES one of the shared columns against the row stored before it. The forms send
 * every cell on every save, so a key being present is not a change: comparing the values (dates by their day in Việt
 * Nam) keeps a save of other cells from touching the entry or the record's limitation date (BR-28).
 */
export function writesSharedValue(
  kind: StayRecordKind,
  data: object,
  existing: object,
): boolean {
  const next = data as Record<string, unknown>;
  const stored = existing as Record<string, unknown>;
  return RECORD_SHARED_COLUMNS[kind].some(
    (column) =>
      next[column] !== undefined &&
      sharedKey(column, next[column]) !== sharedKey(column, stored[column]),
  );
}

/**
 * The limitation date the record must hold after an edit, or `undefined` to leave it as it is. A date, or "Không áp
 * dụng", is written. An entry that cannot be computed (no classification or no day) leaves alone a date that was NOT
 * the entry's own value before the edit (one typed on the record, or kept from the legacy data: BR-28, until the entry
 * can compute); a date that WAS the entry's value has lost its basis and is cleared with it (BR-34, one value).
 * Compared by the calendar day in Việt Nam.
 */
function recordLimitationAfter(
  after: StayEntryLimitation,
  recordDate: Date | null,
  entryDateBefore: Date | null,
): Date | null | undefined {
  const known =
    after.limitationEndsOn !== null ||
    after.limitationMode === StayLimitationMode.NOT_APPLICABLE;
  if (!known && dayKey(recordDate) !== dayKey(entryDateBefore))
    return undefined;
  return sameValue(recordDate, after.limitationEndsOn)
    ? undefined
    : after.limitationEndsOn;
}

/**
 * The date the record held before an opening replaced it with the entry's (AC-30), as a suggestion for the dialog:
 * `{ date: 'YYYY-MM-DD' }` when there was one and it is not the entry's day; `null` otherwise (nothing was lost).
 */
export function previousRecordLimitation(
  before: Date | null | undefined,
  entry: { limitationEndsOn: Date | null },
): { date: string } | null {
  if (before === null || before === undefined) return null;
  const date = ngayVN(before);
  const now = entry.limitationEndsOn
    ? entry.limitationEndsOn.toISOString().slice(0, 10)
    : null;
  return date === now ? null : { date };
}

/** The record keys of an entry. */
export interface StayRecordLink {
  incidentId: string | null;
  caseId: string | null;
}

/** Whether the entry, read under its lock, is still linked to the record `locked` names. */
export function sameRecordLink(
  locked: StayRecordLink,
  entry: StayRecordLink,
): boolean {
  return (
    locked.incidentId === entry.incidentId && locked.caseId === entry.caseId
  );
}

/** The modes set by a person (BR-09): the rule never computes over them. */
const SET_BY_HAND: ReadonlySet<StayLimitationMode> = new Set([
  StayLimitationMode.MANUAL,
  StayLimitationMode.NOT_APPLICABLE,
]);

/** The cells of an entry the record writes (BR-34), in the order of the form, then its limitation. */
const FOLLOWED_FIELDS = [
  'receivedOn',
  'occurredOn',
  'severity',
  'limitationEndsOn',
  'limitationMode',
] as const;
type FollowedField = (typeof FOLLOWED_FIELDS)[number];

const SHARED_FIELDS = ['receivedOn', 'occurredOn', 'severity'] as const;

/**
 * The limitation an entry stores for `values` (BR-08, BR-09): the rule's date and mode, unless the date was set by hand
 * (`current` MANUAL or NOT_APPLICABLE), which stays until "Tính lại theo quy tắc". Not computable: no date, and the
 * mode the rule will take once it is (the schema's default). Pure.
 */
export function limitationOfEntry(
  values: StaySharedValues,
  current: StayEntryLimitation | null,
  years: LimitationYears,
): StayEntryLimitation {
  if (current && SET_BY_HAND.has(current.limitationMode)) {
    return {
      limitationEndsOn: current.limitationEndsOn,
      limitationMode: current.limitationMode,
    };
  }
  const computed = computeLimitation({ ...values, years });
  return {
    limitationEndsOn: computed.endsOn,
    limitationMode: computed.mode ?? StayLimitationMode.BY_OCCURRENCE,
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return (
      a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    );
  }
  return a === b;
}

/** A cell for a history row: a day as `YYYY-MM-DD`, nothing as SQL NULL. */
function historyValue(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null || value === undefined) return Prisma.DbNull;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value as Prisma.InputJsonValue;
}

/** The record an entry is linked to, if any. */
function recordOf(entry: {
  incidentId: string | null;
  caseId: string | null;
}): StayRecordRef | null {
  if (entry.incidentId !== null)
    return { kind: StayRecordKind.INCIDENT, id: entry.incidentId };
  if (entry.caseId !== null)
    return { kind: StayRecordKind.CASE, id: entry.caseId };
  return null;
}

function recordKey(record: StayRecordRef) {
  return record.kind === StayRecordKind.INCIDENT
    ? { incidentId: record.id }
    : { caseId: record.id };
}

/**
 * The shared values as the record holds them, read as the entry stores them (the calendar day in Việt Nam), and the
 * record's legacy limitation column. "Ngày tiếp nhận" of an incident is `ngayTiepNhanNguonTin` (the column the door
 * opens the entry from); of a case, `receiveDate` ("Ngày tiếp nhận vụ án").
 */
async function readRecord(
  tx: Tx,
  record: StayRecordRef,
): Promise<{ values: StaySharedValues; limitation: Date | null }> {
  if (record.kind === StayRecordKind.INCIDENT) {
    const row = await tx.incident.findUniqueOrThrow({
      where: { id: record.id },
      select: {
        capDoToiPham: true,
        ngayXayRa: true,
        ngayTiepNhanNguonTin: true,
        ngayHetThoiHieuVV: true,
      },
    });
    return {
      values: {
        severity: row.capDoToiPham,
        occurredOn: calendarDay(row.ngayXayRa),
        receivedOn: calendarDay(row.ngayTiepNhanNguonTin),
      },
      limitation: row.ngayHetThoiHieuVV,
    };
  }
  const row = await tx.case.findUniqueOrThrow({
    where: { id: record.id },
    select: {
      capDoToiPham: true,
      ngayXayRa: true,
      receiveDate: true,
      ngayHetThoiHieu: true,
    },
  });
  return {
    values: {
      severity: row.capDoToiPham,
      occurredOn: calendarDay(row.ngayXayRa),
      receivedOn: calendarDay(row.receiveDate),
    },
    limitation: row.ngayHetThoiHieu,
  };
}

/**
 * The limitation of the registers and the ONE value an ACTIVE linked entry shares with its record (BR-08, BR-21,
 * BR-34): classification, day of the offence, day of receipt and end date. An edit on either side writes both places in
 * the caller's transaction; the record's legacy limitation column is written through the door (`writeRecordLimitation`).
 * An entry not linked keeps its own values; an entry that has ended keeps the values it ended with: neither follows.
 */
@Injectable()
export class StayLimitationService {
  constructor(private readonly audit: AuditService) {}

  /** The limitation an entry stores for `values`, with the years of the settings (the one reader). */
  async limitationFor(
    tx: Tx,
    values: StaySharedValues,
    current: StayEntryLimitation | null,
  ): Promise<StayEntryLimitation> {
    const { limitationYears } = await readStaySettings(tx);
    return limitationOfEntry(values, current, limitationYears);
  }

  /**
   * Record → register (BR-34): after the record was written in `tx`, its ACTIVE entries take its classification and
   * days, their limitation is computed again (a date set by hand stays), and the record's limitation column is set to
   * the entry's. Each entry that changed gets one history row per cell and one audit line (origin RECORD). Returns
   * whether the record's limitation column was written (the caller then reads the record again).
   */
  async syncFromParent(
    tx: Tx,
    record: StayRecordRef,
    actor: StayActor,
  ): Promise<boolean> {
    const active = await tx.stayEntry.findMany({
      where: { ...recordKey(record), status: StayEntryStatus.ACTIVE },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (active.length === 0) return false;
    const stored = await readRecord(tx, record);
    const { limitationYears } = await readStaySettings(tx);
    let recordWritten = false;
    for (const { id } of active) {
      await tx.$queryRaw`SELECT id FROM "stay_entries" WHERE id = ${id} FOR NO KEY UPDATE`;
      const entry = await tx.stayEntry.findUniqueOrThrow({ where: { id } });
      const after = {
        ...stored.values,
        ...limitationOfEntry(stored.values, entry, limitationYears),
      };
      const changed = FOLLOWED_FIELDS.filter(
        (field) => !sameValue(entry[field], after[field]),
      );
      if (changed.length > 0) {
        await tx.stayEntry.update({
          where: { id },
          data: Object.fromEntries(
            changed.map((field) => [field, after[field]]),
          ) as Prisma.StayEntryUncheckedUpdateInput,
        });
        await this.recordChanges(tx, entry, after, changed, actor);
      }
      const recordDate = recordLimitationAfter(
        after,
        stored.limitation,
        entry.limitationEndsOn,
      );
      if (recordDate !== undefined) {
        await writeRecordLimitation(tx, record, recordDate);
        recordWritten = true;
      }
    }
    return recordWritten;
  }

  /**
   * Register → record (BR-34): `entry` (as just saved) is ACTIVE and linked, and THIS edit changed `changed` among its
   * cells. Only when it changed a shared cell or the limitation: the shared cells are written on the record where the
   * day differs (one metadata-only audit line on the record, origin REGISTER), and the record's limitation column
   * follows the entry by `recordLimitationAfter` (`entryDateBefore`: the entry's date before this edit). An entry not
   * linked, or ended, or an edit of other cells writes nothing on the record.
   */
  async pushToRecord(
    tx: Tx,
    entry: StayEntry,
    changed: readonly string[],
    actor: StayActor,
    entryDateBefore: Date | null,
  ): Promise<void> {
    const record = recordOf(entry);
    if (record === null || entry.status !== StayEntryStatus.ACTIVE) return;
    if (!FOLLOWED_FIELDS.some((field) => changed.includes(field))) return;
    const stored = await readRecord(tx, record);
    const differs = Object.fromEntries(
      SHARED_FIELDS.map((field) => [
        field,
        changed.includes(field) &&
          !sameValue(stored.values[field], entry[field]),
      ]),
    ) as Record<(typeof SHARED_FIELDS)[number], boolean>;
    const incident = record.kind === StayRecordKind.INCIDENT;
    const columns = [
      ...(differs.severity ? ['capDoToiPham'] : []),
      ...(differs.occurredOn ? ['ngayXayRa'] : []),
      ...(differs.receivedOn
        ? [incident ? 'ngayTiepNhanNguonTin' : 'receiveDate']
        : []),
    ];
    if (columns.length > 0) {
      if (incident) {
        await tx.incident.update({
          where: { id: record.id },
          data: {
            ...(differs.severity && { capDoToiPham: entry.severity }),
            ...(differs.occurredOn && { ngayXayRa: entry.occurredOn }),
            ...(differs.receivedOn && {
              ngayTiepNhanNguonTin: entry.receivedOn,
            }),
          },
        });
      } else {
        await tx.case.update({
          where: { id: record.id },
          data: {
            ...(differs.severity && { capDoToiPham: entry.severity }),
            ...(differs.occurredOn && { ngayXayRa: entry.occurredOn }),
            ...(differs.receivedOn && { receiveDate: entry.receivedOn }),
          },
        });
      }
      await this.audit.log(
        {
          userId: actor.id,
          action: incident ? 'INCIDENT_UPDATED' : 'CASE_UPDATED',
          subject: incident ? 'Incident' : 'Case',
          subjectId: record.id,
          metadata: { fields: columns, origin: 'REGISTER', entryId: entry.id },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    }
    const recordDate = recordLimitationAfter(
      entry,
      stored.limitation,
      entryDateBefore,
    );
    if (recordDate !== undefined)
      await writeRecordLimitation(tx, record, recordDate);
  }

  /**
   * The record an entry is linked to, locked before the entry is (the order the door takes: record, then entry), so
   * that an edit at the register and a status command on the record wait for each other instead of deadlocking. The
   * link is read before the entry is locked: the caller compares it with the entry once locked (`sameRecordLink`) and
   * refuses the edit when it moved meanwhile.
   */
  async lockRecordOf(tx: Tx, entryId: string): Promise<StayRecordLink> {
    const link = (await tx.stayEntry.findUnique({
      where: { id: entryId },
      select: { incidentId: true, caseId: true },
    })) ?? { incidentId: null, caseId: null };
    if (link.incidentId)
      await tx.$queryRaw`SELECT id FROM "incidents" WHERE id = ${link.incidentId} FOR NO KEY UPDATE`;
    else if (link.caseId)
      await tx.$queryRaw`SELECT id FROM "cases" WHERE id = ${link.caseId} FOR NO KEY UPDATE`;
    return link;
  }

  /**
   * The entry of the same record and register opened just before `opened`, when its limitation was set by hand (AC-123,
   * BR-34): the next suspension is computed by the rule, and the dialog only suggests this one. `null` otherwise.
   */
  async previousManualLimitation(
    tx: Tx,
    opened: {
      id: string;
      register: StayRegisterKind;
      incidentId: string | null;
      caseId: string | null;
      createdAt: Date;
    },
  ): Promise<PreviousManualLimitation | null> {
    const record = recordOf(opened);
    if (record === null) return null;
    const previous = await tx.stayEntry.findFirst({
      where: {
        ...recordKey(record),
        register: opened.register,
        id: { not: opened.id },
        createdAt: { lt: opened.createdAt },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        code: true,
        limitationEndsOn: true,
        limitationMode: true,
        limitationAdjustReason: true,
      },
    });
    if (!previous || !SET_BY_HAND.has(previous.limitationMode)) return null;
    return {
      entryId: previous.id,
      code: previous.code,
      endsOn: previous.limitationEndsOn?.toISOString().slice(0, 10) ?? null,
      mode: previous.limitationMode as PreviousManualLimitation['mode'],
      reason: previous.limitationAdjustReason,
    };
  }

  /**
   * "Sửa tay", "Không áp dụng thời hiệu" or "Tính lại theo quy tắc" (BR-09) on `entry`, which the caller has locked,
   * found within the person's reach of `adjustLimitation` and compared with the stamp the person saw (BR-20). Only an
   * ACTIVE entry: one that has ended keeps the values it ended with (BR-34). A date set by hand, or "Không áp dụng",
   * needs a reason and is never computed over until "Tính lại", which computes the date from the entry's values as they
   * are now and drops the reason. Each cell that moves gets a history row (old → new, the reason, by whom, when) and the
   * command one audit line of metadata (BR-24); the record of a linked entry carries the new date in the same
   * transaction (BR-34). Nothing moves: nothing is written.
   */
  async adjust(
    tx: Tx,
    entry: StayEntry,
    command: LimitationCommand,
    actor: StayActor,
  ): Promise<StayEntry> {
    if (entry.status !== StayEntryStatus.ACTIVE)
      throw new StayRuleError(STAY_ERROR.LIMITATION_ENTRY_ENDED, {
        status: entry.status,
      });
    const after = await this.adjusted(tx, entry, command);
    const changed = ADJUSTED_FIELDS.filter(
      (field) => !sameValue(entry[field], after[field]),
    );
    if (changed.length === 0) return entry;

    const updated = await tx.stayEntry.update({
      where: { id: entry.id },
      data: Object.fromEntries(changed.map((field) => [field, after[field]])),
    });
    await tx.stayEntryChange.createMany({
      data: changed.map((field) => ({
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.UPDATE,
        field,
        oldValue: historyValue(entry[field]),
        newValue: historyValue(after[field]),
        reason: after.limitationAdjustReason,
        changedById: actor.id,
      })),
    });
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_LIMITATION_ADJUSTED,
        subject: registerSubjectOf(entry.register),
        subjectId: entry.id,
        metadata: { code: entry.code, command: command.kind, fields: changed },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
    await this.pushToRecord(
      tx,
      updated,
      changed,
      actor,
      entry.limitationEndsOn,
    );
    return updated;
  }

  /** The limitation cells `command` gives `entry`; the reason (and the date of "Sửa tay") required. */
  private async adjusted(
    tx: Tx,
    entry: StayEntry,
    command: LimitationCommand,
  ): Promise<AdjustedValues> {
    if (command.kind === 'RECOMPUTE') {
      return {
        ...(await this.limitationFor(tx, entry, null)),
        limitationAdjustReason: null,
      };
    }
    const reason = command.reason?.trim() || null;
    if (command.kind === 'NOT_APPLICABLE') {
      assertFieldsFilled({ reason }, ['reason']);
      return {
        limitationEndsOn: null,
        limitationMode: StayLimitationMode.NOT_APPLICABLE,
        limitationAdjustReason: reason,
      };
    }
    const endsOn = command.endsOn ?? null;
    assertFieldsFilled({ endsOn, reason }, ['endsOn', 'reason']);
    return {
      // A calendar day `YYYY-MM-DD` (the route checks its shape): the date-only value, midnight UTC.
      limitationEndsOn: new Date(`${endsOn}T00:00:00.000Z`),
      limitationMode: StayLimitationMode.MANUAL,
      limitationAdjustReason: reason,
    };
  }

  /** One history row per cell the record moved, and one audit line naming them (metadata only, BR-24). */
  private async recordChanges(
    tx: Tx,
    entry: StayEntry,
    after: Record<FollowedField, unknown>,
    changed: readonly FollowedField[],
    actor: StayActor,
  ): Promise<void> {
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
        subject: registerSubjectOf(entry.register),
        subjectId: entry.id,
        metadata: { code: entry.code, fields: [...changed], origin: 'RECORD' },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
  }
}
