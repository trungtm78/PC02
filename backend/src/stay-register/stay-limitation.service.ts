import { BadRequestException, Injectable } from '@nestjs/common';
import {
  Prisma,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
  type CapDoToiPham,
  type StayEntry,
  type SystemSetting,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import type { PrismaService } from '../prisma/prisma.service';
import { alertLevelOf, todayInVietnam } from './alert-level';
import {
  computeLimitation,
  limitationUnsettlesExpiry,
  previewLimitation,
  type LimitationInput,
  type LimitationPreview,
  type LimitationYears,
} from './limitation';
import { stayCellsHiddenFrom } from './stay-case-mask';
import { registerSubjectOf, stayReadWhere } from './stay-entry-query.service';
import { assertFieldsFilled, assertSanity } from './stay-entry.rules';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import { StayRuleError } from './stay-errors';
import {
  calendarDay,
  expiryCellsOf,
  writeRecordLimitation,
  type StayActor,
  type StayRecordRef,
} from './stay-register.service';
import {
  STAY_SETTING_DESCRIPTORS,
  assertStaySettingsChange,
  isStaySettingKey,
  readStaySettings,
  type StaySettingKey,
  type StaySettings,
} from './stay-settings';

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
const SHARED_DAYS = ['receivedOn', 'occurredOn'] as const;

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
 * The columns of a record that follow its entry, exactly as the record stores them (days as ISO instants): what "Gộp"
 * keeps before and after it writes them, so that "Bỏ gộp" can give them back (AC-121).
 */
export interface RecordColumns {
  severity: CapDoToiPham | null;
  occurredOn: string | null;
  receivedOn: string | null;
  limitation: string | null;
}

const instantOf = (value: Date | null): string | null =>
  value?.toISOString() ?? null;

async function readRecordColumns(
  tx: Tx,
  record: StayRecordRef,
): Promise<RecordColumns> {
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
      severity: row.capDoToiPham,
      occurredOn: instantOf(row.ngayXayRa),
      receivedOn: instantOf(row.ngayTiepNhanNguonTin),
      limitation: instantOf(row.ngayHetThoiHieuVV),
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
    severity: row.capDoToiPham,
    occurredOn: instantOf(row.ngayXayRa),
    receivedOn: instantOf(row.receiveDate),
    limitation: instantOf(row.ngayHetThoiHieu),
  };
}

// ── The settings of the registers (AC-55, BR-10, F16) ─────────────────────────────────────────────────────────────

const K = SETTINGS_KEY;

/** Where each key sits in `StaySettings`: the inverse of `readStaySettings`. */
const SETTING_FIELD: Readonly<
  Record<StaySettingKey, (settings: StaySettings) => number>
> = {
  [K.NAM_THOI_HIEU_IT_NGHIEM_TRONG]: (s) => s.limitationYears.IT_NGHIEM_TRONG,
  [K.NAM_THOI_HIEU_NGHIEM_TRONG]: (s) => s.limitationYears.NGHIEM_TRONG,
  [K.NAM_THOI_HIEU_RAT_NGHIEM_TRONG]: (s) => s.limitationYears.RAT_NGHIEM_TRONG,
  [K.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG]: (s) =>
    s.limitationYears.DAC_BIET_NGHIEM_TRONG,
  [K.CANH_BAO_THOI_HIEU_XANH_THANG]: (s) => s.alertThresholds.greenMonths,
  [K.CANH_BAO_THOI_HIEU_VANG_THANG]: (s) => s.alertThresholds.yellowMonths,
  [K.CANH_BAO_THOI_HIEU_DO_THANG]: (s) => s.alertThresholds.redMonths,
  [K.KY_RA_SOAT_THANG]: (s) => s.reviewPeriodMonths,
  [K.NHAC_LAI_HET_THOI_HIEU_NGAY]: (s) => s.reminderRepeatDays,
  [K.HAN_HUY_PHUC_HOI_NGAY]: (s) => s.undoRestoreDays,
};

/** The keys of the year counts: a save that changes one recomputes every auto-computed date (F16). */
const YEAR_KEYS: ReadonlySet<string> = new Set([
  K.NAM_THOI_HIEU_IT_NGHIEM_TRONG,
  K.NAM_THOI_HIEU_NGHIEM_TRONG,
  K.NAM_THOI_HIEU_RAT_NGHIEM_TRONG,
  K.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG,
]);

/** The value of each key, as the settings screen shows it. */
export function staySettingValues(
  settings: StaySettings,
): Record<StaySettingKey, number> {
  return Object.fromEntries(
    STAY_SETTING_DESCRIPTORS.map(({ key }) => [
      key,
      SETTING_FIELD[key](settings),
    ]),
  ) as Record<StaySettingKey, number>;
}

/** The settings `settings` become once `changes` (normalised by `assertStaySettingsChange`) are applied. Pure. */
export function withSettingChanges(
  settings: StaySettings,
  changes: Partial<Record<StaySettingKey, string>>,
): StaySettings {
  const v = staySettingValues(settings);
  for (const [key, value] of Object.entries(changes)) {
    if (value !== undefined && isStaySettingKey(key)) v[key] = Number(value);
  }
  return {
    limitationYears: {
      IT_NGHIEM_TRONG: v[K.NAM_THOI_HIEU_IT_NGHIEM_TRONG],
      NGHIEM_TRONG: v[K.NAM_THOI_HIEU_NGHIEM_TRONG],
      RAT_NGHIEM_TRONG: v[K.NAM_THOI_HIEU_RAT_NGHIEM_TRONG],
      DAC_BIET_NGHIEM_TRONG: v[K.NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG],
    },
    alertThresholds: {
      greenMonths: v[K.CANH_BAO_THOI_HIEU_XANH_THANG],
      yellowMonths: v[K.CANH_BAO_THOI_HIEU_VANG_THANG],
      redMonths: v[K.CANH_BAO_THOI_HIEU_DO_THANG],
    },
    reviewPeriodMonths: v[K.KY_RA_SOAT_THANG],
    reminderRepeatDays: v[K.NHAC_LAI_HET_THOI_HIEU_NGAY],
    undoRestoreDays: v[K.HAN_HUY_PHUC_HOI_NGAY],
  };
}

/** What a change of the settings does before it is saved: "N bản ghi sẽ đổi mức" (AC-55). */
export interface StaySettingsImpact {
  /** ACTIVE entries of the suspension register whose alert level moves (BR-10: the only ones that have a level). */
  levelChanges: number;
  /** ACTIVE auto-computed entries, of either register, whose end date (or mode) the save recomputes. */
  dateChanges: number;
}

/** An ACTIVE entry, as far as the impact of the settings reads it. */
export type SettingsImpactEntry = Pick<
  StayEntry,
  | 'register'
  | 'limitationMode'
  | 'limitationEndsOn'
  | 'severity'
  | 'occurredOn'
  | 'receivedOn'
>;

const AUTO_MODES: ReadonlySet<StayLimitationMode> = new Set([
  StayLimitationMode.BY_OCCURRENCE,
  StayLimitationMode.PROVISIONAL,
]);

function sameYears(a: LimitationYears, b: LimitationYears): boolean {
  return (Object.keys(a) as CapDoToiPham[]).every((key) => a[key] === b[key]);
}

/** The level of an end date as the list shows it; `null` for an entry that has none. */
function levelAt(
  entry: SettingsImpactEntry,
  endsOn: Date | null,
  settings: StaySettings,
  today: Date,
): string | null {
  if (
    entry.register !== StayRegisterKind.SUSPENSION ||
    entry.limitationMode === StayLimitationMode.NOT_APPLICABLE ||
    endsOn === null
  )
    return null;
  return alertLevelOf(endsOn, today, settings.alertThresholds).level;
}

/**
 * The impact of going from `current` to `proposed` on the ACTIVE `entries`, on the Vietnamese day `today`, computed the
 * way the save and the list compute (`computeLimitation`, `alertLevelOf`), writing nothing. When a year count changes,
 * the save recomputes every auto-computed entry, so a date that drifted from the rule moves too and is counted.
 */
export function impactOfSettings(
  entries: readonly SettingsImpactEntry[],
  current: StaySettings,
  proposed: StaySettings,
  today: Date,
): StaySettingsImpact {
  const recompute = !sameYears(
    current.limitationYears,
    proposed.limitationYears,
  );
  let levelChanges = 0;
  let dateChanges = 0;
  for (const entry of entries) {
    let endsOn = entry.limitationEndsOn;
    if (recompute && AUTO_MODES.has(entry.limitationMode)) {
      const after = limitationOfEntry(entry, null, proposed.limitationYears);
      if (
        !sameValue(after.limitationEndsOn, entry.limitationEndsOn) ||
        after.limitationMode !== entry.limitationMode
      )
        dateChanges += 1;
      endsOn = after.limitationEndsOn;
    }
    if (
      levelAt(entry, entry.limitationEndsOn, current, today) !==
      levelAt(entry, endsOn, proposed, today)
    )
      levelChanges += 1;
  }
  return { levelChanges, dateChanges };
}

/** Who saves the settings: no id for the seed and the scripts (then no audit line and no history row). */
export interface StaySettingsActor {
  id?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface StaySettingsSaved {
  /** Every value as stored after the save. */
  values: Record<StaySettingKey, number>;
  /** The keys whose stored value the save changed (a value sent as it was is not written again). */
  changedKeys: StaySettingKey[];
  /** The rows of the keys sent, as stored after the save. */
  rows: SystemSetting[];
  /** ACTIVE auto-computed entries whose date the save recomputed (0 unless a year count changed). */
  recomputedEntries: number;
}

/** The transaction of a save: a change of the years recomputes every auto-computed entry in it. */
export const STAY_SETTINGS_TRANSACTION = { timeout: 60_000, maxWait: 10_000 };

/** A change that names a key of no stay setting is a malformed request, refused before anything is read. */
function assertOnlyStayKeys(changes: Record<string, unknown>): void {
  const unknown = Object.keys(changes).filter((key) => !isStaySettingKey(key));
  if (unknown.length > 0)
    throw new BadRequestException(
      `Not settings of the stay registers: ${unknown.join(', ')}`,
    );
}

/**
 * Serialises the saves of the stay settings (transaction-scoped advisory lock): two admins saving the thresholds at
 * the same time are judged one after the other, so the order that was checked is the order that is stored.
 */
async function lockStaySettings(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('stay-register:settings'))`;
}

/** A row of the one statement that recomputes the auto-computed entries. */
interface RecomputedRow {
  id: string;
  incidentId: string | null;
  caseId: string | null;
  oldEndsOn: Date | null;
  newEndsOn: Date | null;
  oldMode: StayLimitationMode;
  newMode: StayLimitationMode;
}

/**
 * F16: the end date of every ACTIVE auto-computed entry (BY_OCCURRENCE, PROVISIONAL), of either register, recomputed
 * with the years stored now, in ONE update statement, inside the caller's transaction (the request that saves the
 * years). The arithmetic is BR-08's: the day of the offence, else the day of receipt ("tạm tính"), plus the years of
 * the classification, 29/02 → 28/02 (PostgreSQL's `date + interval 'N years'` does exactly that); no classification or
 * no day: no date. A date set by hand, "Không áp dụng", and an entry that has ended are not touched (BR-09, BR-34).
 *
 * The records of the linked entries are locked first, in the order of their keys (the door locks a record, then its
 * entry), then carry the entry's new date on their legacy column through the door (`writeRecordLimitation`, BR-34).
 * Each moved cell gets a history row by `actorId` (none without an actor). A confirmation of expiry that the new date
 * contradicts is taken off (`clearUnsettledExpiry`, judged on the Vietnamese day of `now`). Returns how many entries
 * moved.
 */
export async function recomputeAutoLimitations(
  tx: Tx,
  audit: AuditService,
  actorId: string | null,
  now: Date = new Date(),
): Promise<number> {
  const { limitationYears: y } = await readStaySettings(tx);
  await tx.$queryRaw`
    SELECT i.id FROM "incidents" i
    WHERE i.id IN (SELECT "incidentId" FROM "stay_entries"
                   WHERE "status" = 'ACTIVE' AND "limitationMode" IN ('BY_OCCURRENCE', 'PROVISIONAL'))
    ORDER BY i.id FOR NO KEY UPDATE`;
  await tx.$queryRaw`
    SELECT c.id FROM "cases" c
    WHERE c.id IN (SELECT "caseId" FROM "stay_entries"
                   WHERE "status" = 'ACTIVE' AND "limitationMode" IN ('BY_OCCURRENCE', 'PROVISIONAL'))
    ORDER BY c.id FOR NO KEY UPDATE`;
  // The entries themselves, before the statement takes its snapshot: one set by hand or ended by another request in
  // the meantime is waited for, then no longer chosen (FOR NO KEY UPDATE re-checks the condition on the row it waited
  // for). An entry linked to a record is locked after the record, as the door does.
  await tx.$queryRaw`
    SELECT id FROM "stay_entries"
    WHERE "status" = 'ACTIVE' AND "limitationMode" IN ('BY_OCCURRENCE', 'PROVISIONAL')
    ORDER BY id FOR NO KEY UPDATE`;
  // Computed from the row being updated (`e`), never from a copy read earlier: should a row still change under the
  // statement, PostgreSQL re-checks the condition and recomputes the values on the version it then updates.
  const endsOn = Prisma.sql`CASE WHEN e."severity" IS NULL OR COALESCE(e."occurredOn", e."receivedOn") IS NULL THEN NULL
    ELSE (COALESCE(e."occurredOn", e."receivedOn") + make_interval(years => CASE e."severity"
           WHEN 'IT_NGHIEM_TRONG' THEN ${y.IT_NGHIEM_TRONG}::int
           WHEN 'NGHIEM_TRONG' THEN ${y.NGHIEM_TRONG}::int
           WHEN 'RAT_NGHIEM_TRONG' THEN ${y.RAT_NGHIEM_TRONG}::int
           WHEN 'DAC_BIET_NGHIEM_TRONG' THEN ${y.DAC_BIET_NGHIEM_TRONG}::int
         END))::date
    END`;
  const mode = Prisma.sql`CASE WHEN e."severity" IS NOT NULL AND e."occurredOn" IS NULL AND e."receivedOn" IS NOT NULL
    THEN 'PROVISIONAL' ELSE 'BY_OCCURRENCE' END`;
  // `updatedAt` is a timestamp without time zone that Prisma reads as UTC: the instant is written in UTC.
  const rows = await tx.$queryRaw<RecomputedRow[]>`
    UPDATE "stay_entries" AS e
    SET "limitationEndsOn" = ${endsOn},
        "limitationMode" = (${mode})::"StayLimitationMode",
        "updatedAt" = now() AT TIME ZONE 'UTC'
    FROM (
      SELECT id, "limitationEndsOn" AS old_ends_on, "limitationMode" AS old_mode FROM "stay_entries"
      WHERE "status" = 'ACTIVE' AND "limitationMode" IN ('BY_OCCURRENCE', 'PROVISIONAL')
    ) AS o
    WHERE e.id = o.id
      AND e."status" = 'ACTIVE' AND e."limitationMode" IN ('BY_OCCURRENCE', 'PROVISIONAL')
      AND (e."limitationEndsOn" IS DISTINCT FROM ${endsOn} OR e."limitationMode"::text <> ${mode})
    RETURNING e.id, e."incidentId", e."caseId",
              o.old_ends_on AS "oldEndsOn", e."limitationEndsOn" AS "newEndsOn",
              o.old_mode AS "oldMode", e."limitationMode" AS "newMode"`;
  if (rows.length === 0) return 0;

  if (actorId !== null) {
    await tx.stayEntryChange.createMany({
      data: rows.flatMap((row) => [
        ...(sameValue(row.oldEndsOn, row.newEndsOn)
          ? []
          : [
              historyRow(
                row.id,
                'limitationEndsOn',
                row.oldEndsOn,
                row.newEndsOn,
                actorId,
              ),
            ]),
        ...(row.oldMode === row.newMode
          ? []
          : [
              historyRow(
                row.id,
                'limitationMode',
                row.oldMode,
                row.newMode,
                actorId,
              ),
            ]),
      ]),
    });
  }

  const moved = new Map(rows.map((row) => [row.id, row]));
  const confirmed = await tx.stayEntry.findMany({
    where: { id: { in: [...moved.keys()] }, expiryConfirmed: true },
    orderBy: { id: 'asc' },
  });
  for (const entry of confirmed) {
    const row = moved.get(entry.id)!;
    await clearUnsettledExpiry(
      tx,
      audit,
      {
        ...entry,
        limitationEndsOn: row.oldEndsOn,
        limitationMode: row.oldMode,
      },
      entry,
      { id: actorId },
      now,
    );
  }

  const incidentIds = rows.flatMap((row) =>
    row.incidentId ? [row.incidentId] : [],
  );
  const caseIds = rows.flatMap((row) => (row.caseId ? [row.caseId] : []));
  const recordDates = new Map<string, Date | null>([
    ...(
      await tx.incident.findMany({
        where: { id: { in: incidentIds } },
        select: { id: true, ngayHetThoiHieuVV: true },
      })
    ).map((r) => [r.id, r.ngayHetThoiHieuVV] as const),
    ...(
      await tx.case.findMany({
        where: { id: { in: caseIds } },
        select: { id: true, ngayHetThoiHieu: true },
      })
    ).map((r) => [r.id, r.ngayHetThoiHieu] as const),
  ]);
  for (const row of rows) {
    const record = recordOf(row);
    if (record === null) continue;
    const recordDate = recordLimitationAfter(
      { limitationEndsOn: row.newEndsOn, limitationMode: row.newMode },
      recordDates.get(record.id) ?? null,
      row.oldEndsOn,
    );
    if (recordDate !== undefined)
      await writeRecordLimitation(tx, record, recordDate);
  }
  return rows.length;
}

function historyRow(
  entryId: string,
  field: string,
  oldValue: unknown,
  newValue: unknown,
  changedById: string,
): Prisma.StayEntryChangeCreateManyInput {
  return {
    entryId,
    kind: STAY_CHANGE_KIND.UPDATE,
    field,
    oldValue: historyValue(oldValue),
    newValue: historyValue(newValue),
    changedById,
  };
}

/**
 * Takes "Đã xác nhận hết thời hiệu" off an ACTIVE entry whose limitation a write has just moved against it (BR-12,
 * `limitationUnsettlesExpiry`): what was evaluated is no longer the limitation of the entry, the alert of the new day is
 * due again, and DISCONTINUE_EXPIRED waits for a new REVIEW_EXPIRY. The four cells of the decision go with the mark and
 * stay readable in the history; the audit gets one line of metadata. Without an actor nobody can sign either: the mark
 * alone goes and the decision stays on the entry.
 *
 * @param before the entry as locked, before the write; `after`: the limitation the write gave it.
 * @returns the entry as it then is, `null` when nothing was taken off.
 */
export async function clearUnsettledExpiry(
  tx: Tx,
  audit: AuditService,
  before: StayEntry,
  after: Pick<StayEntry, 'limitationEndsOn' | 'limitationMode'>,
  actor: { id: string | null; ipAddress?: string; userAgent?: string },
  now: Date,
): Promise<StayEntry | null> {
  if (!before.expiryConfirmed || before.status !== StayEntryStatus.ACTIVE)
    return null;
  if (!limitationUnsettlesExpiry(before, after, todayInVietnam(now)))
    return null;
  const cleared = await tx.stayEntry.update({
    where: { id: before.id },
    data: {
      expiryConfirmed: false,
      ...(actor.id !== null && {
        expiryDecisionNumber: null,
        expiryDecisionDate: null,
        expiryResult: null,
        expiryReason: null,
      }),
    },
  });
  if (actor.id === null) return cleared;
  await tx.stayEntryChange.create({
    data: {
      entryId: before.id,
      kind: STAY_CHANGE_KIND.CLEAR_EXPIRY,
      oldValue: expiryCellsOf(before),
      newValue: expiryCellsOf(cleared),
      changedById: actor.id,
    },
  });
  await audit.log(
    {
      userId: actor.id,
      action: STAY_AUDIT.ENTRY_EXPIRY_CLEARED,
      subject: registerSubjectOf(before.register),
      subjectId: before.id,
      metadata: { code: before.code, register: before.register },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    },
    tx,
  );
  return cleared;
}

/**
 * Saves a block of the stay settings (AC-55) in the caller's transaction: the saves are serialised, the block is judged
 * as a whole against what is stored (`assertStaySettingsChange`: 12/6/3 → 18/9/3 is one valid change), each value
 * that differs from its row is written (a missing row is created) with one audit line of before and after, and a
 * change of a year count recomputes every auto-computed date before the save returns (F16). A refusal throws the code
 * of the field and writes nothing. The thresholds need nothing more: levels are computed at read time (BR-10).
 */
export async function saveStaySettings(
  tx: Tx,
  audit: AuditService,
  actor: StaySettingsActor,
  changes: Record<string, string>,
): Promise<StaySettingsSaved> {
  assertOnlyStayKeys(changes);
  await lockStaySettings(tx);
  const accepted = await assertStaySettingsChange(tx, changes);
  const keys = Object.keys(accepted) as StaySettingKey[];
  const stored = new Map(
    (await tx.systemSetting.findMany({ where: { key: { in: keys } } })).map(
      (row) => [row.key, row],
    ),
  );
  const changedKeys: StaySettingKey[] = [];
  const rows: SystemSetting[] = [];
  for (const key of keys) {
    const value = accepted[key] as string;
    const before = stored.get(key);
    if (before?.value === value) {
      rows.push(before);
      continue;
    }
    const descriptor = STAY_SETTING_DESCRIPTORS.find((d) => d.key === key)!;
    rows.push(
      before
        ? await tx.systemSetting.update({ where: { key }, data: { value } })
        : await tx.systemSetting.create({
            data: {
              key,
              value,
              label: descriptor.label,
              unit: descriptor.unit,
            },
          }),
    );
    changedKeys.push(key);
    if (actor.id) {
      await audit.log(
        {
          userId: actor.id,
          action: 'SETTING_UPDATED',
          subject: 'SystemSetting',
          subjectId: key,
          metadata: {
            before: { key, value: before?.value ?? null },
            after: { key, value },
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    }
  }
  const recomputedEntries = changedKeys.some((key) => YEAR_KEYS.has(key))
    ? await recomputeAutoLimitations(tx, audit, actor.id ?? null)
    : 0;
  return {
    values: staySettingValues(await readStaySettings(tx)),
    changedKeys,
    rows,
    recomputedEntries,
  };
}

/**
 * The impact of a change before it is saved (AC-55): refused with the same codes as the save, then counted over the
 * ACTIVE entries by `impactOfSettings`, on the Vietnamese day of `now`. Writes nothing.
 */
export async function staySettingsImpact(
  db: Tx,
  changes: Record<string, string>,
  now: Date,
): Promise<StaySettingsImpact> {
  assertOnlyStayKeys(changes);
  const accepted = await assertStaySettingsChange(db, changes);
  const current = await readStaySettings(db);
  const entries = await db.stayEntry.findMany({
    where: {
      status: StayEntryStatus.ACTIVE,
      limitationMode: { not: StayLimitationMode.NOT_APPLICABLE },
    },
    select: {
      register: true,
      limitationMode: true,
      limitationEndsOn: true,
      severity: true,
      occurredOn: true,
      receivedOn: true,
    },
  });
  return impactOfSettings(
    entries,
    current,
    withSettingChanges(current, accepted),
    todayInVietnam(now),
  );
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

  /** The value of each setting of the registers, as the settings block shows them (S-12). */
  async readSettings(db: Tx): Promise<Record<StaySettingKey, number>> {
    return staySettingValues(await readStaySettings(db));
  }

  /** "N bản ghi sẽ đổi mức" before a change is saved (AC-55); see `staySettingsImpact`. */
  settingsImpact(
    db: Tx,
    changes: Record<string, string>,
    now: Date,
  ): Promise<StaySettingsImpact> {
    return staySettingsImpact(db, changes, now);
  }

  /** Saves a block of settings in `tx`; see `saveStaySettings`. */
  saveSettings(
    tx: Tx,
    actor: StaySettingsActor,
    changes: Record<string, string>,
  ): Promise<StaySettingsSaved> {
    return saveStaySettings(tx, this.audit, actor, changes);
  }

  /**
   * The date a form would show for these cells (AC-15), computed with the years of the settings and written nowhere:
   * the one rule, so the screen holds no copy of it.
   */
  async previewLimitation(
    db: Tx,
    values: Pick<LimitationInput, 'severity' | 'occurredOn' | 'receivedOn'>,
  ): Promise<LimitationPreview> {
    const { limitationYears } = await readStaySettings(db);
    return previewLimitation({ ...values, years: limitationYears });
  }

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
      // BR-27: days the register would refuse to save on this entry are not taken from the record either; the caller's
      // transaction rolls the record's write back with it. Not compared with a day the person editing the record may not
      // read: the refusal would tell it.
      const unseen = await stayCellsHiddenFrom(tx, actor.id, entry);
      assertSanity(
        {
          decisionDate: unseen('decisionDate') ? null : entry.decisionDate,
          receivedOn: after.receivedOn,
          occurredOn: unseen('occurredOn') ? null : after.occurredOn,
        },
        {
          today: new Date(),
          changed: SHARED_DAYS.filter((field) => changed.includes(field)),
        },
      );
      if (changed.length > 0) {
        await tx.stayEntry.update({
          where: { id },
          data: Object.fromEntries(
            changed.map((field) => [field, after[field]]),
          ) as Prisma.StayEntryUncheckedUpdateInput,
        });
        await this.recordChanges(tx, entry, after, changed, actor);
        await clearUnsettledExpiry(
          tx,
          this.audit,
          entry,
          after,
          actor,
          new Date(),
        );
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

  /** The columns of a record that follow its entry, as stored now. */
  recordColumnsOf(tx: Tx, record: StayRecordRef): Promise<RecordColumns> {
    return readRecordColumns(tx, record);
  }

  /**
   * "Bỏ gộp" on the record (AC-121): a column still as the merge left it goes back to the value it held before the
   * merge, one that pushing the restored entry could not know (a date typed on the record or kept from the legacy data,
   * over which the merge wrote a computed one). A column changed since the merge is left as it is now. One audit line
   * names the columns, never a value.
   *
   * @param found the record as read before the un-merge wrote anything.
   */
  async giveBackRecordColumns(
    tx: Tx,
    record: StayRecordRef,
    merge: { before: RecordColumns; after: RecordColumns },
    found: RecordColumns,
    actor: StayActor,
    entryId: string,
  ): Promise<void> {
    const now = await readRecordColumns(tx, record);
    const back = (column: keyof RecordColumns) =>
      found[column] === merge.after[column] &&
      now[column] !== merge.before[column];
    const day = (value: string | null) =>
      value === null ? null : new Date(value);
    const incident = record.kind === StayRecordKind.INCIDENT;
    const columnOf: Record<keyof RecordColumns, string> = incident
      ? {
          severity: 'capDoToiPham',
          occurredOn: 'ngayXayRa',
          receivedOn: 'ngayTiepNhanNguonTin',
          limitation: 'ngayHetThoiHieuVV',
        }
      : {
          severity: 'capDoToiPham',
          occurredOn: 'ngayXayRa',
          receivedOn: 'receiveDate',
          limitation: 'ngayHetThoiHieu',
        };
    const returned = (Object.keys(columnOf) as (keyof RecordColumns)[]).filter(
      back,
    );
    if (returned.length === 0) return;
    // Each column written by its own name: the writers gate reads the keys of a write.
    if (incident) {
      await tx.incident.update({
        where: { id: record.id },
        data: {
          ...(back('severity') && { capDoToiPham: merge.before.severity }),
          ...(back('occurredOn') && {
            ngayXayRa: day(merge.before.occurredOn),
          }),
          ...(back('receivedOn') && {
            ngayTiepNhanNguonTin: day(merge.before.receivedOn),
          }),
        },
      });
    } else {
      await tx.case.update({
        where: { id: record.id },
        data: {
          ...(back('severity') && { capDoToiPham: merge.before.severity }),
          ...(back('occurredOn') && {
            ngayXayRa: day(merge.before.occurredOn),
          }),
          ...(back('receivedOn') && {
            receiveDate: day(merge.before.receivedOn),
          }),
        },
      });
    }
    if (back('limitation'))
      await writeRecordLimitation(tx, record, day(merge.before.limitation));
    await this.audit.log(
      {
        userId: actor.id,
        action: incident ? 'INCIDENT_UPDATED' : 'CASE_UPDATED',
        subject: incident ? 'Incident' : 'Case',
        subjectId: record.id,
        metadata: {
          fields: returned.map((column) => columnOf[column]),
          origin: 'REGISTER',
          entryId,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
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
   * What a command on a record that opened an entry suggests to the person `readerId`: a limitation set by hand the
   * time before (`previousManualLimitation`) and the date the record held (`previousRecordLimitation`). Both are
   * limitations of the record: neither for who may not read it (the field policy of a case, BR-18).
   */
  async openingSuggestions(
    tx: Tx,
    opened: { entry: StayEntry; recordLimitationBefore?: Date | null },
    readerId: string,
  ): Promise<{
    previousManualLimitation: PreviousManualLimitation | null;
    previousRecordLimitation: { date: string } | null;
  }> {
    const unseen = await stayCellsHiddenFrom(tx, readerId, opened.entry);
    if (unseen('limitationEndsOn'))
      return {
        previousManualLimitation: null,
        previousRecordLimitation: null,
      };
    // BR-18: the entry of the time before is told of only to who may read it (it can belong to another unit).
    const previous = await this.previousManualLimitation(tx, opened.entry);
    const mayRead =
      previous !== null &&
      (await tx.stayEntry.count({
        where: {
          AND: [
            { id: previous.entryId },
            await stayReadWhere(
              tx as unknown as PrismaService,
              { id: readerId },
              opened.entry.register,
              tx,
            ),
          ],
        },
      })) > 0;
    return {
      previousManualLimitation: mayRead ? previous : null,
      previousRecordLimitation: previousRecordLimitation(
        opened.recordLimitationBefore,
        opened.entry,
      ),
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
    now: Date = new Date(),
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
    const saved =
      (await clearUnsettledExpiry(tx, this.audit, entry, after, actor, now)) ??
      updated;
    await this.pushToRecord(tx, saved, changed, actor, entry.limitationEndsOn);
    return saved;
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
