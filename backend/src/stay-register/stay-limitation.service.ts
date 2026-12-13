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
import { computeLimitation, type LimitationYears } from './limitation';
import { registerSubjectOf } from './stay-entry-query.service';
import { STAY_AUDIT, STAY_CHANGE_KIND } from './stay-register.codes';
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

/**
 * Whether the data of an edit of a record writes one of the shared columns: an edit that writes none of them leaves the
 * one value as it was, and the entry has nothing to follow.
 */
export function writesSharedValue(kind: StayRecordKind, data: object): boolean {
  return RECORD_SHARED_COLUMNS[kind].some(
    (column) => (data as Record<string, unknown>)[column] !== undefined,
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
      if (!sameValue(stored.limitation, after.limitationEndsOn)) {
        await writeRecordLimitation(tx, record, after.limitationEndsOn);
        recordWritten = true;
      }
    }
    return recordWritten;
  }

  /**
   * Register → record (BR-34): `entry` (as just saved) is ACTIVE and linked, so its classification and days are written
   * on the record where the day differs, and the record's limitation column is set to the entry's. An entry not linked,
   * or ended, writes nothing.
   */
  async pushToRecord(tx: Tx, entry: StayEntry): Promise<void> {
    const record = recordOf(entry);
    if (record === null || entry.status !== StayEntryStatus.ACTIVE) return;
    const stored = await readRecord(tx, record);
    const differs = Object.fromEntries(
      SHARED_FIELDS.map((field) => [
        field,
        !sameValue(stored.values[field], entry[field]),
      ]),
    ) as Record<(typeof SHARED_FIELDS)[number], boolean>;
    if (differs.severity || differs.occurredOn || differs.receivedOn) {
      if (record.kind === StayRecordKind.INCIDENT) {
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
    }
    if (!sameValue(stored.limitation, entry.limitationEndsOn))
      await writeRecordLimitation(tx, record, entry.limitationEndsOn);
  }

  /**
   * The record an entry is linked to, locked before the entry is (the order the door takes: record, then entry), so
   * that an edit at the register and a status command on the record wait for each other instead of deadlocking.
   */
  async lockRecordOf(tx: Tx, entryId: string): Promise<void> {
    const link = await tx.stayEntry.findUnique({
      where: { id: entryId },
      select: { incidentId: true, caseId: true },
    });
    if (link?.incidentId)
      await tx.$queryRaw`SELECT id FROM "incidents" WHERE id = ${link.incidentId} FOR NO KEY UPDATE`;
    else if (link?.caseId)
      await tx.$queryRaw`SELECT id FROM "cases" WHERE id = ${link.caseId} FOR NO KEY UPDATE`;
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
