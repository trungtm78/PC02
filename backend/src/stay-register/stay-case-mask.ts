/**
 * The case's field policy on the register (BR-18): which cells of an entry are copies of which fields of its case, and
 * which of them a person may not read. The values stay stored (the scope, the limitation and the case itself need
 * them); EVERY read of the register that shows, searches, filters or orders by a cell asks here.
 *
 * Who may read is the case screen's answer: the pinned definition of the case (`caseFieldsFor`, nothing of a case whose
 * definition cannot be applied), and sensitive access to that case (`read_sensitive`, as a permission or granted on
 * the case).
 */
import type { Prisma, StayRegisterKind } from '@prisma/client';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import type { PrismaService } from '../prisma/prisma.service';
import { caseFieldsFor } from './stay-case-fields';

/** The crime of an entry is the one the case was prosecuted for, else the one first identified: either hides it. */
const CRIME = ['crime', 'crimeChinhId', 'toiDanhChinhKhoiToId'] as const;
/** The last day of the limitation is computed from the class and the day of the offence: showing it gives them away. */
const LIMITATION = ['ngayHetThoiHieu', 'capDoToiPham', 'ngayXayRa'] as const;

/** The case columns the decision cells of each register mirror (`stay-record-columns.ts`). */
const DECISION = {
  SUSPENSION: {
    number: ['soQuyetDinhTamDinhChi'],
    date: ['ngayTamDinhChi'],
    reasons: ['lyDoTamDinhChiVuAn'],
    basis: ['canCuTamDinhChiVuAn'],
  },
  DISCONTINUATION: {
    number: ['soQDDinhChiVuAn'],
    date: ['ngayDinhChiVuAn'],
    reasons: [],
    basis: [],
  },
} as const;

/**
 * Each cell of an entry (its column or relation, as it travels) that comes from the case, with the case policy keys it
 * is copied from: the cell is hidden when the person may not read ANY of them. `sourceName` / `sourceCode` are the case
 * as the detail names it. `receivedOn` is not listed: the case's `receiveDate` has no policy key, so the case screen
 * cannot restrict it either.
 */
export function stayCellSources(register: StayRegisterKind) {
  const decision = DECISION[register];
  return {
    crimeId: CRIME,
    crime: CRIME,
    crimeAbbreviation: CRIME,
    content: ['description', 'name'],
    occurredOn: ['ngayXayRa'],
    severity: ['capDoToiPham'],
    prosecutionDecisionNumber: ['soQuyetDinhKhoiTo'],
    prosecutionDecisionDate: ['ngayKhoiTo'],
    decisionNumber: decision.number,
    decisionDate: decision.date,
    reasonCodes: decision.reasons,
    legalBasisClause: decision.basis,
    legalBasisContent: decision.basis,
    limitationEndsOn: LIMITATION,
    limitationAdjustReason: LIMITATION,
    // The evaluation that the limitation has run out says what the limitation date says (BR-12).
    expiryConfirmed: LIMITATION,
    expiryDecisionNumber: LIMITATION,
    expiryDecisionDate: LIMITATION,
    expiryResult: LIMITATION,
    expiryReason: LIMITATION,
    assignedTeamId: ['assignedTeamId'],
    assignedTeam: ['assignedTeamId'],
    custodyOfficerId: ['investigatorId'],
    custodyOfficer: ['investigatorId'],
    custodyOfficerName: ['investigatorId'],
    restoreDecisionNumber: ['soQuyetDinhPhucHoi'],
    restoreDecisionDate: ['ngayPhucHoi'],
    restoreBasis: ['canCuPhucHoiVuAn'],
    previousStatus: ['status'],
    previousInvestigationPhase: ['investigationPhase'],
    sourceName: ['name'],
    sourceCode: ['caseCode'],
  } satisfies Record<string, readonly string[]>;
}

export type StayCell = keyof ReturnType<typeof stayCellSources>;

/** The decision cells of an accused of the entry, and the cell of the entry each follows. */
export const ACCUSED_CELLS = {
  prosecutionDecisionNumber: 'prosecutionDecisionNumber',
  prosecutionDecisionDate: 'prosecutionDecisionDate',
  stayDecisionNumber: 'decisionNumber',
  stayDecisionDate: 'decisionDate',
} as const satisfies Record<string, StayCell>;

/**
 * What a row says that is computed from cells, and so tells them: the key, the cells it is computed from (hidden when
 * the person may not read ANY of them) and what it says instead. A flag that a hidden cell is blank, or a verdict on a
 * hidden date, confirms a guess of the value as much as the value does. The stored flags stay (the save and the
 * filters judge on them); only what travels is blanked, and the filters on them leave such entries out of both sides
 * (`filteredCells`).
 * - `alert` (BR-10), `limitationState` (AC-97): from the end of the limitation.
 * - `officerUnassigned`: from the custody officer. `divergesFromRecord`: from the case status.
 * - `missingDecision`: from the decision number. `missingInfo`: from every cell the form requires (BR-27).
 */
/** The cells of the form marked * that are copies of the case (`STAY_REQUIRED_FIELDS`, BR-27): the flag "Thiếu thông tin" is computed from them. */
export const MISSING_INFO_CELLS = [
  'crimeId',
  'content',
  'decisionNumber',
  'decisionDate',
  'assignedTeamId',
] as const satisfies readonly StayCell[];

const DERIVED_FROM: readonly (readonly [
  key: string,
  cells: readonly StayCell[],
  blank: unknown,
])[] = [
  ['alert', ['limitationEndsOn'], null],
  ['limitationState', ['limitationEndsOn'], null],
  ['officerUnassigned', ['custodyOfficerId'], false],
  // The entry diverges from its case when the case is not in the status of the register: its status is the cell (AC-67).
  ['divergesFromRecord', ['previousStatus'], false],
  ['missingDecision', ['decisionNumber'], false],
  ['missingInfo', MISSING_INFO_CELLS, false],
];

/**
 * What only the history says besides `DERIVED_FROM`: the mode the limitation was computed in (from the class and the day
 * of the offence, or the day of receipt) tells what the limitation date tells. The entry itself carries it as a plain
 * enumeration, so the rows above do not blank it; a change of it written in the history is as hidden as the date.
 */
const DERIVED_IN_HISTORY: readonly (readonly [
  key: string,
  cells: readonly StayCell[],
])[] = [['limitationMode', ['limitationEndsOn']]];

/**
 * Whether `key` is a value computed from cells the reader may not read (`hides` says which): a row of the history that
 * names it says what the cell says, as the detail's flags do (BR-18, I-3).
 */
export function hidesDerived(
  key: string,
  hides: (cell: string) => boolean,
): boolean {
  const cells = [...DERIVED_FROM, ...DERIVED_IN_HISTORY].find(
    ([derived]) => derived === key,
  )?.[1];
  return cells !== undefined && cells.some(hides);
}

/** Stored copies of the cells (snapshots, search shadows): they never travel with an entry that hides something. */
const STORED_COPIES = /(Snapshot|Bd)$/;

/** Columns the screens never read and that are no business of the reply of a write: the idempotency key and the alert counters. */
const INTERNAL_COLUMNS: ReadonlySet<string> = new Set([
  'requestKey',
  'alertGeneration',
  'alertedLevel',
]);

/** The columns of a stored entry that only the server reads. */
type ServerOnlyColumn =
  | 'requestKey'
  | 'alertGeneration'
  | 'alertedLevel'
  | `${string}Snapshot`
  | `${string}Bd`;

/** An accused without the search shadows of their name. */
type Shadowless<Person> = {
  [K in keyof Person as K extends `${string}Bd` ? never : K]: Person[K];
};

export type PublicStayEntry<Entry> = {
  [K in keyof Entry as K extends ServerOnlyColumn
    ? never
    : K]: K extends 'accused'
    ? Entry[K] extends readonly (infer Person)[]
      ? Shadowless<Person>[]
      : Entry[K]
    : Entry[K];
};

const serverOnly = (key: string) =>
  STORED_COPIES.test(key) || INTERNAL_COLUMNS.has(key);

/**
 * An entry as ANY answer of the server carries it, the detail and every reply of a write (M-2, C1): the stored copies
 * (snapshots, search shadows) and the bookkeeping columns are left out, whatever the mask hid or not; the stored columns
 * themselves stay in the database. The snapshots name other entries, their records and the people copied, which the
 * reader of this entry may not be allowed to know (BR-18). `stay-response-projection.gate.spec.ts` holds every route of
 * the module to it.
 */
export function publicStayEntry<T extends object>(
  entry: T,
): PublicStayEntry<T> {
  return Object.fromEntries(
    Object.entries(entry)
      .filter(([key]) => !serverOnly(key))
      .map(([key, value]) => [
        key,
        key === 'accused' && Array.isArray(value)
          ? (value as object[]).map((person) =>
              Object.fromEntries(
                Object.entries(person).filter(
                  ([column]) => !serverOnly(column),
                ),
              ),
            )
          : (value as unknown),
      ]),
  ) as PublicStayEntry<T>;
}

/** What one person may not see of the entries of the cases shown or written to, case by case. */
export class StayCaseMask {
  constructor(
    private readonly byCase: ReadonlyMap<string, ReadonlySet<string>>,
  ) {}

  /** Whether `cell` of the entries of `caseId` is hidden; never for an entry without a case. */
  hides(caseId: string | null, cell: string): boolean {
    return caseId !== null && (this.byCase.get(caseId)?.has(cell) ?? false);
  }

  /**
   * The names of the cells hidden for the entries of `caseId`, so that the screen says "restricted" instead of showing
   * an empty cell. WIRE FORMAT: names only, never a value.
   */
  hiddenCells(caseId: string | null): StayCell[] {
    return caseId === null
      ? []
      : [...((this.byCase.get(caseId) ?? []) as Set<StayCell>)];
  }

  /**
   * The entry, row or reply as this person gets it: every hidden cell blank (`[]` for the reasons, `false` for the
   * confirmation of expiry), the accused without the hidden decisions, no stored copy, no alert computed from a hidden
   * limitation. An entry that hides nothing is given back as it is.
   */
  apply<Entry extends { caseId: string | null }>(entry: Entry): Entry {
    const hidden =
      entry.caseId === null ? undefined : this.byCase.get(entry.caseId);
    if (!hidden?.size) return entry;
    const shown: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(entry)) {
      if (STORED_COPIES.test(key)) continue;
      shown[key] = !hidden.has(key)
        ? (value as unknown)
        : key === 'reasonCodes'
          ? []
          : key === 'expiryConfirmed'
            ? false
            : null;
    }
    // What the row says of a hidden cell is as hidden as the cell (BR-18): see `DERIVED_FROM`.
    for (const [key, cells, blank] of DERIVED_FROM)
      if (key in shown && cells.some((cell) => hidden.has(cell)))
        shown[key] = blank;
    if (Array.isArray(shown.accused))
      shown.accused = (shown.accused as Record<string, unknown>[]).map(
        (person) => ({
          ...person,
          ...Object.fromEntries(
            Object.entries(ACCUSED_CELLS)
              .filter(([, cell]) => hidden.has(cell))
              .map(([column]) => [column, null]),
          ),
        }),
      );
    return shown as Entry;
  }
}

/** Cases of the register that hide the same cells from the person, said as a condition on the case. */
interface HidingCases {
  where: Prisma.CaseWhereInput;
  hidden: ReadonlySet<string>;
}

/**
 * The same policy as conditions, for what looks at the whole register: a search, a filter, an order. It names no case,
 * so its size follows the case definitions and not the number of cases (a statement takes a limited number of values).
 */
export class StayCaseFilter {
  constructor(private readonly cases: readonly HidingCases[]) {}

  /** Whether any case of the register hides one of `cells`. */
  hidesAny(cells: readonly string[]): boolean {
    return this.hidingAny(cells).length > 0;
  }

  /** The entries that hide at least one of `cells`; asked only when some do (`hidesAny`). */
  hiding(cells: readonly string[]): Prisma.StayEntryWhereInput {
    return { case: { is: { OR: this.hidingAny(cells) } } };
  }

  /** Those entries, the ones that hide the same of `cells` together. */
  groupsHiding(
    cells: readonly string[],
  ): { entries: Prisma.StayEntryWhereInput; hidden: ReadonlySet<string> }[] {
    const groups = new Map<
      string,
      { cases: Prisma.CaseWhereInput[]; hidden: ReadonlySet<string> }
    >();
    for (const { where, hidden } of this.cases) {
      const same = cells.filter((cell) => hidden.has(cell));
      if (same.length === 0) continue;
      const key = [...same].sort().join(' ');
      const group = groups.get(key);
      if (group) group.cases.push(where);
      else groups.set(key, { cases: [where], hidden: new Set(same) });
    }
    return [...groups.values()].map(({ cases, hidden }) => ({
      entries: { case: { is: { OR: cases } } },
      hidden,
    }));
  }

  /**
   * The entries that hide none of `cells`: all a search, a filter or an order on those cells may look at, a match on a
   * hidden value being a reading of it.
   */
  visible(cells: readonly string[]): Prisma.StayEntryWhereInput {
    const hiding = this.hidingAny(cells);
    if (hiding.length === 0) return {};
    // Each way of hiding nothing is said on its own: a NOT over an absent case or definition leaves the row out (SQL
    // NULL).
    return {
      OR: [
        { caseId: null },
        { case: { is: { fieldDefinitionVersionId: null } } },
        {
          case: {
            is: {
              fieldDefinitionVersionId: { not: null },
              NOT: { OR: hiding },
            },
          },
        },
      ],
    };
  }

  private hidingAny(cells: readonly string[]): Prisma.CaseWhereInput[] {
    return this.cases
      .filter(({ hidden }) => cells.some((cell) => hidden.has(cell)))
      .map(({ where }) => where);
  }
}

/**
 * The field policy of the cases of `register` for `actorId`, for one request: the mask of the entries shown and the
 * filter over the whole register, which ask each definition once between them. `client` is the transaction to read in.
 */
export function stayCasePolicy(
  prisma: PrismaService,
  actorId: string,
  register: StayRegisterKind,
  client: Prisma.TransactionClient = prisma,
) {
  const governance = new CaseGovernanceService(prisma);
  const sources = Object.entries(stayCellSources(register));
  const keys = [...new Set(sources.flatMap(([, from]) => [...from]))];
  /** The hidden cells are one answer per definition and per sensitive or not: each asked of the policy once. */
  const views = new Map<string, Promise<ReadonlySet<string>>>();
  const hiddenBy = (versionId: string, may: boolean) => {
    const view = `${versionId}:${may}`;
    let hidden = views.get(view);
    if (!hidden) {
      hidden = caseFieldsFor(
        client,
        versionId,
        Object.fromEntries(keys.map((key) => [key, true])),
        () => Promise.resolve(may),
      ).then(
        (readable) =>
          new Set(
            sources
              .filter(([, from]) => from.some((key) => !(key in readable)))
              .map(([cell]) => cell),
          ),
      );
      views.set(view, hidden);
    }
    return hidden;
  };

  return {
    /**
     * The mask over the entries of the cases named. `unregistered`: also for a case that has no entry in the register
     * yet (the case an entry is about to be attached to, or merged into: the cells it would copy are the case's already).
     */
    async maskOf(
      caseIds: readonly (string | null)[],
      options: { unregistered?: boolean } = {},
    ): Promise<StayCaseMask> {
      const asked = caseIds.filter((id): id is string => id !== null);
      const byCase = new Map<string, ReadonlySet<string>>();
      if (asked.length === 0) return new StayCaseMask(byCase);
      const cases = await client.case.findMany({
        where: {
          id: { in: asked },
          fieldDefinitionVersionId: { not: null },
          ...(options.unregistered
            ? {}
            : { stayEntries: { some: { register } } }),
        },
        select: { id: true, fieldDefinitionVersionId: true },
      });
      if (cases.length === 0) return new StayCaseMask(byCase);
      const sensitive = await governance.casesWithSensitiveAccess(
        client,
        cases.map((record) => record.id),
        { actorId },
      );
      for (const record of cases) {
        const hidden = await hiddenBy(
          record.fieldDefinitionVersionId!,
          sensitive.has(record.id),
        );
        if (hidden.size > 0) byCase.set(record.id, hidden);
      }
      return new StayCaseMask(byCase);
    },

    /** The filter over every case that has an entry in the register. */
    async filter(): Promise<StayCaseFilter> {
      const versions = await client.caseFieldDefinitionVersion.findMany({
        where: { cases: { some: { stayEntries: { some: { register } } } } },
        select: { id: true },
      });
      if (versions.length === 0) return new StayCaseFilter([]);
      const granted = await governance.sensitiveCaseWhere(client, { actorId });
      const cases: HidingCases[] = [];
      for (const { id } of versions) {
        const under = { fieldDefinitionVersionId: id };
        if (!granted) {
          cases.push({ where: under, hidden: await hiddenBy(id, true) });
          continue;
        }
        cases.push(
          {
            where: { ...under, NOT: granted },
            hidden: await hiddenBy(id, false),
          },
          {
            where: { AND: [under, granted] },
            hidden: await hiddenBy(id, true),
          },
        );
      }
      return new StayCaseFilter(cases.filter(({ hidden }) => hidden.size > 0));
    },
  };
}

/** `stayCasePolicy(...).maskOf`, for who masks the entries of some cases and asks nothing of the register. */
export function stayCaseMask(
  prisma: PrismaService,
  actorId: string,
  register: StayRegisterKind,
  caseIds: readonly (string | null)[],
  client: Prisma.TransactionClient = prisma,
  options: { unregistered?: boolean } = {},
): Promise<StayCaseMask> {
  return stayCasePolicy(prisma, actorId, register, client).maskOf(
    caseIds,
    options,
  );
}

/**
 * Which cells of `entry` the person `actorId` may not read, asked inside the transaction of a write on its record. No
 * answer of such a write may depend on the value of one of them: the refusal would tell it.
 */
export async function stayCellsHiddenFrom(
  tx: Prisma.TransactionClient,
  actorId: string,
  entry: { register: StayRegisterKind; caseId: string | null },
): Promise<(cell: StayCell) => boolean> {
  // `tx` reads everything the mask asks: the service is only what the case policy is built from.
  const mask = await stayCaseMask(
    tx as unknown as PrismaService,
    actorId,
    entry.register,
    [entry.caseId],
    tx,
  );
  return (cell) => mask.hides(entry.caseId, cell);
}
