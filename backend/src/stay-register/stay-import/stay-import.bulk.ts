import { randomUUID } from 'node:crypto';
import {
  StaySource,
  type Prisma,
  type StayRecordKind,
  type StayRegisterKind,
} from '@prisma/client';
import type { DataScope } from '../../auth/services/unit-scope.service';
import {
  assertCustodyInReach,
  duplicateLockName,
  ENTRY_FIELDS,
  OTHER_DECISION_DATES,
  assertOtherDecisionDates,
  reasonCatalogue,
  requiredOf,
  servesKind,
  storedValue,
  type EntryValues,
} from '../stay-entry-command.service';
import { nextStayCodes } from '../stay-entry-code';
import { registerSubjectOf } from '../stay-entry-query.service';
import {
  assertRequiredOnSave,
  assertSanity,
  duplicateKey,
  entryFlags,
} from '../stay-entry.rules';
import { STAY_DIRECTORY_TYPE } from '../stay-directory-types';
import {
  limitationOfEntry,
  type StayEntryLimitation,
} from '../stay-limitation.service';
import { STAY_AUDIT, STAY_CHANGE_KIND } from '../stay-register.codes';
import { readStaySettings } from '../stay-settings';
import { accusedCells, entryCells, textOf } from './stay-import.cells';
import type { PreviewRow, PreviewValue } from './stay-import.row';

/**
 * The bulk path of the confirmation of an Excel import (NF-02, AC-86): the rows that create an entry and raise no
 * question are written together, a handful of multi-row statements for the whole file, where the command of the form
 * (`StayEntryCommandService.create`) costs about sixteen statements a row.
 *
 * It is an optimisation, never a second set of rules. For each row it asks, without writing, whether the command of the
 * form would write it plainly: every rule of the register passes (the required cells, the sanity of the dates, the
 * reach of the custody unit, the directory values), and no entry of the register has the decision of the row (BR-15),
 * nor does an earlier row of the file. A row that answers anything else (a rule refused it, the decision exists, the
 * row is "Tạo bản ghi mới" over an ended entry) is NOT written here: the caller hands it to the command of the form,
 * which refuses it, or writes it, exactly as it always did and names the row. So a refusal is never worded twice.
 *
 * What it writes for a row is what the command writes: the entry (source EXCEL, the flags of `entryFlags`, the
 * limitation of BR-08), its history row `CREATE`, one audit line of metadata, and the accused of the row. The codes come
 * from the register's counter in file order, a block per year, without a gap (BR-25). The decision of each row is
 * locked (BR-15) before the register is looked at, all of them in one order, so two imports at the same moment cannot
 * wait for each other.
 */

type Tx = Prisma.TransactionClient;

/** A row the bulk path may write, with everything it needs to write it. */
export interface PreparedCreate {
  row: PreviewRow;
  values: EntryValues;
  limitation: StayEntryLimitation;
  accused: Record<string, PreviewValue>[];
}

/** A row that passed the rules that need no database, with the key of its decision (BR-15; null: no number). */
interface Candidate {
  row: PreviewRow;
  values: EntryValues;
  key: string | null;
  accused: Record<string, PreviewValue>[];
}

/** One row that will create an entry, in the order of the file; `plain` when no choice of the person is on it. */
export interface CreatingRow {
  row: PreviewRow;
  plain: boolean;
  accused: Record<string, PreviewValue>[];
}

export interface PlanInput {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  rows: readonly CreatingRow[];
  scope: DataScope | null;
  now: Date;
}

/** Rows of an insert cut so that one statement stays under the bind-value limit of PostgreSQL (65,535). */
const ENTRY_CHUNK = 500;
const SMALL_CHUNK = 2000;

const valuesOf = (row: PreviewRow): EntryValues => {
  const cells = entryCells(row.entry, false);
  return Object.fromEntries(
    ENTRY_FIELDS.map((field) => [field, storedValue(field, cells[field])]),
  ) as EntryValues;
};

/** True when the rules of the form that need no database let the row through. */
function passesPlainRules(values: EntryValues, input: PlanInput): boolean {
  try {
    assertRequiredOnSave({
      source: StaySource.EXCEL,
      operation: 'CREATE',
      values: requiredOf(input.recordKind, values),
    });
    assertSanity(values, { today: input.now });
    assertOtherDecisionDates(values, OTHER_DECISION_DATES, input.now);
    assertCustodyInReach(
      values,
      input.scope,
      input.register,
      true,
      'assignedTeamId',
    );
    return true;
  } catch {
    // The command of the form refuses the row, with the code and the cell: it is handed the row.
    return false;
  }
}

const distinct = (ids: ReadonlyArray<string | null | undefined>): string[] => [
  ...new Set(ids.filter((id): id is string => typeof id === 'string')),
];

/** The directory values (the crime, the two directory items, the unit, the officer) every row names exist (AC-79). */
async function referencesExist(
  tx: Tx,
  input: PlanInput,
  rows: readonly { values: EntryValues }[],
): Promise<(values: EntryValues) => boolean> {
  const crimes = new Set(
    (
      await tx.crime.findMany({
        where: { id: { in: distinct(rows.map((r) => r.values.crimeId)) } },
        select: { id: true },
      })
    ).map((c) => c.id),
  );
  const directory = async (type: string, ids: string[]): Promise<Set<string>> =>
    new Set(
      (
        await tx.directory.findMany({
          where: { id: { in: ids }, type, isActive: true },
          select: { id: true, metadata: true },
        })
      )
        .filter((item) => servesKind(item.metadata, input.recordKind))
        .map((item) => item.id),
    );
  const fileStatuses = await directory(
    STAY_DIRECTORY_TYPE.FILE_STATUS,
    distinct(rows.map((r) => r.values.fileStatusId)),
  );
  const results = await directory(
    STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
    distinct(rows.map((r) => r.values.resolutionResultId)),
  );
  // The units are held for share, as the form holds them: a merge or a stop of a team waits for this transaction.
  const teamIds = distinct(rows.map((r) => r.values.assignedTeamId));
  const teams = new Set(
    teamIds.length === 0
      ? []
      : (
          await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM "teams" WHERE id = ANY(${teamIds}::text[]) AND status = 'ACTIVE' ORDER BY id FOR SHARE`
        ).map((t) => t.id),
  );
  const officers = new Set(
    (
      await tx.user.findMany({
        where: {
          id: { in: distinct(rows.map((r) => r.values.custodyOfficerId)) },
        },
        select: { id: true },
      })
    ).map((u) => u.id),
  );
  const catalogue = reasonCatalogue(input.register, input.recordKind);
  const known = (id: string | null, set: ReadonlySet<string>) =>
    id === null || set.has(id);
  return (values) =>
    known(values.crimeId, crimes) &&
    known(values.fileStatusId, fileStatuses) &&
    known(values.resolutionResultId, results) &&
    known(values.assignedTeamId, teams) &&
    known(values.custodyOfficerId, officers) &&
    (catalogue === null ||
      (values.reasonCodes ?? []).every((code) => catalogue.includes(code)));
}

/**
 * The decisions of all the rows locked, in one order and one statement: the lock of a decision is the one every save of
 * the form takes (`duplicateLockName`), so a save of the same decision at the same moment waits for this transaction,
 * and the rows are then compared with a register nobody can change under them (BR-15).
 */
async function lockDecisions(tx: Tx, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  const names = [...new Set(keys.map(duplicateLockName))];
  // The subquery is the fence that keeps the order: the aggregate takes the locks in the order the rows come out.
  await tx.$queryRaw`
    SELECT count(pg_advisory_xact_lock(hashtext(s.n)))::int AS locked
    FROM (SELECT n FROM unnest(${names}::text[]) AS t(n) ORDER BY hashtext(n), n OFFSET 0) s`;
}

/** The keys of the decisions the register already holds among `rows` (BR-15: every status counts). */
async function keysInRegister(
  tx: Tx,
  input: PlanInput,
  rows: readonly { values: EntryValues }[],
): Promise<Set<string>> {
  // The day and the unit of a key are matched as they are, empty included.
  const days = distinct(
    rows.map((r) => r.values.decisionDate?.toISOString() ?? null),
  );
  const teams = distinct(rows.map((r) => r.values.assignedTeamId));
  const noDay = rows.some((r) => r.values.decisionDate === null);
  const noTeam = rows.some((r) => r.values.assignedTeamId === null);
  const found = await tx.stayEntry.findMany({
    where: {
      register: input.register,
      recordKind: input.recordKind,
      decisionNumber: { not: null },
      AND: [
        {
          OR: [
            { decisionDate: { in: days.map((day) => new Date(day)) } },
            ...(noDay ? [{ decisionDate: null }] : []),
          ],
        },
        {
          OR: [
            { assignedTeamId: { in: teams } },
            ...(noTeam ? [{ assignedTeamId: null }] : []),
          ],
        },
      ],
    },
    select: {
      register: true,
      recordKind: true,
      decisionNumber: true,
      decisionDate: true,
      assignedTeamId: true,
    },
  });
  return new Set(
    found
      .map((entry) => duplicateKey(entry))
      .filter((k): k is string => k !== null),
  );
}

/**
 * Which rows the bulk path may write (see the top of the file), by row number. The rows that are not in the answer go
 * one by one through the command of the form. Locks the decision of every creating row, the plain ones and the others.
 */
export async function planBulkCreates(
  tx: Tx,
  input: PlanInput,
): Promise<Map<number, PreparedCreate>> {
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  const allKeys: string[] = [];
  for (const { row, plain, accused } of input.rows) {
    let values: EntryValues | null = null;
    try {
      values = valuesOf(row);
    } catch {
      values = null;
    }
    const key =
      values === null
        ? null
        : (() => {
            try {
              return duplicateKey({
                register: input.register,
                recordKind: input.recordKind,
                ...values,
              });
            } catch {
              return null;
            }
          })();
    // The entry an earlier row of the file makes is a duplicate for this row: the command of the form says so.
    const repeated = key !== null && seen.has(key);
    if (key !== null) {
      seen.add(key);
      allKeys.push(key);
    }
    if (
      plain &&
      !repeated &&
      values !== null &&
      passesPlainRules(values, input)
    )
      candidates.push({ row, values, key, accused });
  }
  if (candidates.length === 0) {
    await lockDecisions(tx, allKeys);
    return new Map();
  }

  const exists = await referencesExist(tx, input, candidates);
  const referenced = candidates.filter((c) => exists(c.values));

  await lockDecisions(tx, allKeys);
  const held = await keysInRegister(
    tx,
    input,
    referenced.filter((c) => c.key !== null),
  );
  const { limitationYears } = await readStaySettings(tx);
  const plan = new Map<number, PreparedCreate>();
  for (const candidate of referenced) {
    if (candidate.key !== null && held.has(candidate.key)) continue;
    plan.set(candidate.row.rowNumber, {
      row: candidate.row,
      values: candidate.values,
      accused: candidate.accused,
      limitation: limitationOfEntry(candidate.values, null, limitationYears),
    });
  }
  return plan;
}

export interface WriteContext {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  actor: { id: string; ipAddress?: string | null; userAgent?: string | null };
  batchId: string;
  now: Date;
  /** The creation time of the next entry written: one millisecond after the last, so the file order is the age order. */
  clock: { next: number };
}

/** An insert of many rows cut in statements of `size` rows. */
async function inChunks<T>(
  rows: readonly T[],
  size: number,
  insert: (chunk: T[]) => Promise<unknown>,
): Promise<void> {
  for (let from = 0; from < rows.length; from += size)
    await insert(rows.slice(from, from + size));
}

/** Writes the group, in the order given; returns the id of the entry of each row. */
export async function writeBulkCreates(
  tx: Tx,
  group: readonly PreparedCreate[],
  context: WriteContext,
): Promise<{ rowNumber: number; entryId: string }[]> {
  if (group.length === 0) return [];
  const { register, recordKind, actor } = context;
  const codes = await nextStayCodes(
    tx,
    register,
    group.map((g) => g.values.decisionDate),
    context.now,
  );
  const ids = group.map(() => randomUUID());

  const entries: Prisma.StayEntryCreateManyInput[] = group.map((g, i) => ({
    ...g.values,
    ...g.limitation,
    id: ids[i],
    code: codes[i],
    register,
    recordKind,
    source: StaySource.EXCEL,
    ...entryFlags(StaySource.EXCEL, requiredOf(recordKind, g.values)),
    officerUnassigned: g.values.custodyOfficerId === null,
    custodyOfficerName: textOf(g.row.entry.custodyOfficerName),
    importBatchId: context.batchId,
    requestKey: null,
    createdById: actor.id,
    createdAt: new Date(context.clock.next++),
  }));
  await inChunks(entries, ENTRY_CHUNK, (data) =>
    tx.stayEntry.createMany({ data }),
  );

  await inChunks(ids, SMALL_CHUNK, (entryIds) =>
    tx.stayEntryChange.createMany({
      data: entryIds.map((entryId) => ({
        entryId,
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: { source: StaySource.EXCEL, register, recordKind },
        changedById: actor.id,
      })),
    }),
  );

  const accused = group.flatMap((g, i) =>
    g.accused.map((a, position) => ({
      entryId: ids[i],
      position,
      ...accusedCells(a),
    })),
  );
  await inChunks(accused, SMALL_CHUNK, (data) =>
    tx.stayEntryAccused.createMany({ data }),
  );

  // One audit line of metadata for each entry, as the command of the form writes it, in one statement (BR-24).
  const metadata = codes.map((code) =>
    JSON.stringify({ code, register, recordKind, source: StaySource.EXCEL }),
  );
  await tx.$executeRaw`
    INSERT INTO "audit_logs" (id, "userId", action, subject, "subjectId", metadata, "ipAddress", "userAgent", "createdAt")
    SELECT gen_random_uuid()::text, ${actor.id}::text, ${STAY_AUDIT.ENTRY_CREATED}::text, ${registerSubjectOf(register)}::text,
           e.entry_id, e.metadata::jsonb, ${actor.ipAddress ?? null}::text, ${actor.userAgent ?? null}::text, NOW() AT TIME ZONE 'UTC'
    FROM unnest(${ids}::text[], ${metadata}::text[]) AS e(entry_id, metadata)`;

  return group.map((g, i) => ({
    rowNumber: g.row.rowNumber,
    entryId: ids[i],
  }));
}
