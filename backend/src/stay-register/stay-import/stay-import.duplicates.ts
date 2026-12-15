import { StayEntryStatus, type Prisma } from '@prisma/client';
import { boDauTiengViet } from '../../common/utils/chuan-hoa-ten.util';
import { hoTenCanBo } from '../../common/xuat-danh-sach/dinh-dang';
import type { PrismaService } from '../../prisma/prisma.service';
import { stayCaseMask, type StayCaseMask } from '../stay-case-mask';
import { stayReadWhere } from '../stay-entry-query.service';
import {
  decisionNumberKey,
  DUPLICATE_CELLS,
  duplicateKey,
  isCaseUnderGovernance,
} from '../stay-entry.rules';
import { cutText } from './cell-parsers';
import {
  fieldRefsOf,
  type ColumnKey,
  type PlacedColumn,
  type SheetLayout,
} from './sheet-layout';
import {
  STAY_IMPORT_CHOICE,
  STAY_IMPORT_DUPLICATE,
  STAY_IMPORT_DUPLICATE_CONTENT_MAX,
  STAY_IMPORT_ISSUE,
  type StayImportChoice,
} from './stay-import.codes';
import { accusedOf as accusedRowsOf } from './stay-import.cells';
import { dayIn, type PreviewRow, type References } from './stay-import.row';
import { previewUpdate, type ImportUpdate } from './stay-import.update';

/**
 * The duplicates of the rows of an import preview (BR-15, AC-61, AC-66). Two things are the same decision by the key of
 * `duplicateKey` (the one a save of the form is checked with): register, kind of record, decision number without blanks
 * nor case, decision date and custody unit. A row without a number is never a duplicate; a row whose date or unit was
 * not read is blocked already and is not judged.
 *
 * Within the file, a later row of a decision is blocking, except on a case sheet when it is the same case with another
 * accused: it then joins the record of the first row. Decisions made here, on what the SPEC leaves open:
 *  - "the same case" needs the number AND the date of the prosecution decision, written on both rows: two rows that
 *    leave them empty are not known to be of one case;
 *  - "another accused" is another name without accents, or another year of birth (how BR-15 matches the accused);
 *  - the record takes the entry cells of its first row; a later row that writes something else in one of them is warned
 *    (nothing is dropped unsaid). An empty cell of a later row says nothing.
 *
 * Against the register, the first row of a decision carries the entry that has it, if the person may read it by THE
 * read policy of the registers (`stayReadWhere`); if not, only that there is one: nothing of it is sent or stored. An
 * ACTIVE entry is the one the row is about: one out of reach is never passed over for an ended one. An entry that hides
 * one of the matching cells from the person (the field policy of its case) is no match for them at all, as at a save of
 * the form: the commit of an import records it on the entry it writes.
 */

/** The entry that has a row's decision, as the person may see it. */
export interface DuplicateEntry {
  id: string;
  code: string;
  status: StayEntryStatus;
  decisionNumber: string;
  decisionDate: string;
  /** The start of its content, on one line. */
  content: string | null;
  /** The stamp of the entry as shown (BR-20). */
  updatedAt: string;
}

export type ImportDuplicate =
  | {
      kind:
        | typeof STAY_IMPORT_DUPLICATE.ACTIVE
        | typeof STAY_IMPORT_DUPLICATE.ENDED;
      /** What the person may choose for the row. */
      choices: StayImportChoice[];
      entry: DuplicateEntry;
      /** For an entry in force: what "Cập nhật" with this row would change on it. */
      update?: ImportUpdate;
    }
  | {
      kind: typeof STAY_IMPORT_DUPLICATE.OUT_OF_REACH;
      choices: StayImportChoice[];
    };

export interface DuplicateContext {
  layout: SheetLayout;
  columns: PlacedColumn[];
  /** Who previews: what they may see of the register is read from the server, for them. */
  actorId: string;
  /** The names of the records the file's cells can point at, the years of the limitation, and "now". */
  refs?: Pick<References, 'labels' | 'limitationYears'>;
  today?: Date;
}

function keyOf(row: PreviewRow, layout: SheetLayout): string | null {
  const decisionDate = dayIn(row.entry, 'decisionDate');
  const { assignedTeamId, decisionNumber } = row.entry;
  if (decisionDate === null || typeof assignedTeamId !== 'string') return null;
  return duplicateKey({
    register: layout.register,
    recordKind: layout.recordKind,
    decisionNumber: decisionNumber as string | null | undefined,
    decisionDate,
    assignedTeamId,
  });
}

// ── Within the file ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The cells that decide whether two rows of one decision are one case with two accused. */
const DECIDING_COLUMNS: ReadonlySet<ColumnKey> = new Set<ColumnKey>([
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'accusedName',
  'accusedBirthYear',
]);

/** The fields that are the same on every row of a record by construction: they are compared by their keys. */
const KEY_FIELDS: ReadonlySet<string> = new Set([
  'decisionNumber',
  'prosecutionDecisionNumber',
]);

/** A deciding cell of the row is wrong: the row is blocked for it, and nothing more is concluded from it. */
const undecidable = (row: PreviewRow): boolean =>
  row.errors.some(
    (issue) => issue.column !== null && DECIDING_COLUMNS.has(issue.column),
  );

function caseOf(row: PreviewRow): string | null {
  const { prosecutionDecisionNumber: number, prosecutionDecisionDate: date } =
    row.entry;
  return typeof number === 'string' && typeof date === 'string'
    ? JSON.stringify([decisionNumberKey(number), date])
    : null;
}

function accusedOf(row: PreviewRow): string | null {
  const name = row.accused?.fullName;
  return typeof name === 'string'
    ? JSON.stringify([boDauTiengViet(name), row.accused?.birthYear ?? null])
    : null;
}

/** The fields of the entry a column writes (the officer column also keeps the name of no account). */
function entryFieldsOf({ value }: PlacedColumn): string[] {
  const fields: string[] = fieldRefsOf(value)
    .filter((target) => target.on === 'ENTRY')
    .map((target) => target.field);
  if (value.kind === 'TEXT' && value.lookup === 'OFFICER')
    fields.push('custodyOfficerName');
  return fields.filter((field) => !KEY_FIELDS.has(field));
}

/** `row` joins the record of `first`, and says where it writes something else than the record takes. */
function join(
  first: PreviewRow,
  row: PreviewRow,
  columns: PlacedColumn[],
): void {
  row.mergedInto = first.rowNumber;
  first.mergedRows.push(row.rowNumber);
  for (const column of columns) {
    const differs = entryFieldsOf(column).some((field) => {
      const written = row.entry[field] ?? null;
      return written !== null && written !== first.entry[field];
    });
    if (differs)
      row.warnings.push({
        code: STAY_IMPORT_ISSUE.MERGED_CELL_DIFFERS,
        column: column.key,
        cell: `${column.letter}${row.rowNumber}`,
        otherRow: first.rowNumber,
      });
  }
}

/** The rows of one decision: the later ones join the first (a case sheet, another accused) or are blocked. */
function judgeGroup(
  [first, ...later]: PreviewRow[],
  { layout, columns }: DuplicateContext,
): void {
  // Every sheet declares the column of the decision number.
  const decision = columns.find(
    ({ value }) =>
      value.kind === 'CODE' && value.target.field === 'decisionNumber',
  )!;
  const listed = new Set([accusedOf(first)]);
  for (const row of later) {
    if (layout.recordKind === 'CASE') {
      if (undecidable(first) || undecidable(row)) continue;
      const accused = accusedOf(row);
      const sameCase = caseOf(row) !== null && caseOf(row) === caseOf(first);
      if (
        sameCase &&
        accused !== null &&
        accusedOf(first) !== null &&
        !listed.has(accused)
      ) {
        listed.add(accused);
        join(first, row, columns);
        continue;
      }
    }
    row.errors.push({
      code: STAY_IMPORT_ISSUE.DUPLICATE_IN_FILE,
      column: decision.key,
      cell: `${decision.letter}${row.rowNumber}`,
      otherRow: first.rowNumber,
    });
  }
}

// ── Against the register ────────────────────────────────────────────────────────────────────────────────────────────

type Candidate = Prisma.StayEntryGetPayload<{
  select: typeof CANDIDATE_SELECT;
}>;

const CANDIDATE_SELECT = {
  id: true,
  code: true,
  register: true,
  recordKind: true,
  status: true,
  decisionNumber: true,
  decisionDate: true,
  assignedTeamId: true,
  content: true,
  updatedAt: true,
  caseId: true,
} satisfies Prisma.StayEntrySelect;

function duplicateOf(
  same: Candidate[],
  readable: ReadonlySet<string>,
): ImportDuplicate {
  const active = same.filter((c) => c.status === StayEntryStatus.ACTIVE);
  const shown = (active.length > 0 ? active : same).find((c) =>
    readable.has(c.id),
  );
  if (shown === undefined)
    return {
      kind: STAY_IMPORT_DUPLICATE.OUT_OF_REACH,
      choices: [STAY_IMPORT_CHOICE.SKIP],
    };
  const running = shown.status === StayEntryStatus.ACTIVE;
  return {
    kind: running ? STAY_IMPORT_DUPLICATE.ACTIVE : STAY_IMPORT_DUPLICATE.ENDED,
    choices: [
      STAY_IMPORT_CHOICE.SKIP,
      running ? STAY_IMPORT_CHOICE.UPDATE : STAY_IMPORT_CHOICE.CREATE,
    ],
    entry: {
      id: shown.id,
      code: shown.code,
      status: shown.status,
      // A candidate matched by its key has a number and the date of the row.
      decisionNumber: shown.decisionNumber!,
      decisionDate: shown.decisionDate!.toISOString().slice(0, 10),
      content:
        shown.content === null
          ? null
          : cutText(
              shown.content.replace(/\s+/g, ' ').trim(),
              STAY_IMPORT_DUPLICATE_CONTENT_MAX,
            ),
      updatedAt: shown.updatedAt.toISOString(),
    },
  };
}

/** What "Cập nhật" would change, told on each row that duplicates an entry in force the person reads (BR-15). */
async function tellUpdates(
  prisma: PrismaService,
  rows: readonly PreviewRow[],
  { layout, actorId, refs, today }: DuplicateContext,
  mask: StayCaseMask,
): Promise<void> {
  // The caller that only asks whether a row is a duplicate (the import of the other entry points) has no references.
  if (refs === undefined || today === undefined) return;
  const updatable = rows.flatMap((row) =>
    row.duplicate?.kind === STAY_IMPORT_DUPLICATE.ACTIVE
      ? [{ row, duplicate: row.duplicate }]
      : [],
  );
  if (updatable.length === 0) return;
  // Only entries the person reads (BR-18): the duplicate was marked from them, and the read is asked again here.
  const policy = await stayReadWhere(prisma, { id: actorId }, layout.register);
  const found = await prisma.stayEntry.findMany({
    where: {
      AND: [{ id: { in: updatable.map((u) => u.duplicate.entry.id) } }, policy],
    },
    include: {
      accused: {
        select: { fullName: true, birthYear: true },
        orderBy: { position: 'asc' },
      },
      crime: { select: { articleNo: true, name: true } },
      custodyOfficer: {
        select: { firstName: true, lastName: true, username: true },
      },
      fileStatus: { select: { name: true } },
      resolutionResult: { select: { name: true } },
      case: {
        select: {
          governanceRuleVersionId: true,
          fieldDefinitionVersionId: true,
          governanceRevision: true,
        },
      },
    },
  });
  const byId = new Map(found.map((entry) => [entry.id, entry]));
  const byNumber = new Map(rows.map((row) => [row.rowNumber, row]));
  for (const { row, duplicate } of updatable) {
    const stored = byId.get(duplicate.entry.id);
    if (stored === undefined) continue;
    // A stored value no longer offered has no name among the file's references: the entry's own relations name it.
    const own = new Map<string | null, string>([
      [
        stored.crimeId,
        stored.crime ? `${stored.crime.articleNo} – ${stored.crime.name}` : '',
      ],
      [stored.custodyOfficerId, hoTenCanBo(stored.custodyOfficer)],
      [stored.fileStatusId, stored.fileStatus?.name ?? ''],
      [stored.resolutionResultId, stored.resolutionResult?.name ?? ''],
    ]);
    duplicate.update = previewUpdate({
      stored,
      row: row.entry,
      accused: accusedRowsOf(row, byNumber),
      governed: stored.case !== null && isCaseUnderGovernance(stored.case),
      hides: (cell) => mask.hides(stored.caseId, cell),
      named: (_, value) => refs.labels.get(value) || own.get(value) || value,
      years: refs.limitationYears,
      today,
    });
  }
}

/** The entries of the register that have the decision of a row: each first row gets what its person may see of them. */
async function markEntries(
  prisma: PrismaService,
  firstRows: ReadonlyMap<string, PreviewRow>,
  { layout, actorId }: DuplicateContext,
): Promise<StayCaseMask | null> {
  if (firstRows.size === 0) return null;
  const rows = [...firstRows.values()];
  const distinct = (values: unknown[]) => [...new Set(values as string[])];
  const candidates = await prisma.stayEntry.findMany({
    where: {
      register: layout.register,
      recordKind: layout.recordKind,
      decisionNumber: { not: null },
      decisionDate: {
        in: distinct(rows.map((row) => row.entry.decisionDate)).map(
          (day) => new Date(`${day}T00:00:00.000Z`),
        ),
      },
      assignedTeamId: {
        in: distinct(rows.map((row) => row.entry.assignedTeamId)),
      },
    },
    select: CANDIDATE_SELECT,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const matches = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const key = duplicateKey(candidate);
    if (key === null || !firstRows.has(key)) continue;
    matches.set(key, [...(matches.get(key) ?? []), candidate]);
  }
  if (matches.size === 0) return null;
  const policy = await stayReadWhere(prisma, { id: actorId }, layout.register);
  const found = [...matches.values()].flat().map((candidate) => candidate.id);
  const readable = new Set(
    (
      await prisma.stayEntry.findMany({
        where: { AND: [{ id: { in: found } }, policy] },
        select: { id: true },
      })
    ).map((entry) => entry.id),
  );
  const mask = await stayCaseMask(
    prisma,
    actorId,
    layout.register,
    [...matches.values()].flat().map((candidate) => candidate.caseId),
  );
  for (const [key, same] of matches) {
    // A match on a hidden cell is not told: it would confirm the guess the row makes of the value.
    const told = same.filter(
      (candidate) =>
        !DUPLICATE_CELLS.some((cell) => mask.hides(candidate.caseId, cell)),
    );
    if (told.length === 0) continue;
    firstRows.get(key)!.duplicate = duplicateOf(
      told.map((candidate) => mask.apply(candidate)),
      readable,
    );
  }
  return mask;
}

/** Marks the duplicates of the rows read, within the file and against the register. */
export async function markDuplicates(
  prisma: PrismaService,
  rows: PreviewRow[],
  context: DuplicateContext,
): Promise<void> {
  const groups = new Map<string, PreviewRow[]>();
  for (const row of rows) {
    const key = keyOf(row, context.layout);
    if (key === null) continue;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const firstRows = new Map<string, PreviewRow>();
  for (const [key, group] of groups) {
    judgeGroup(group, context);
    firstRows.set(key, group[0]);
  }
  const mask = await markEntries(prisma, firstRows, context);
  if (mask !== null) await tellUpdates(prisma, rows, context, mask);
}
