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
const ACCUSED_CELLS = {
  prosecutionDecisionNumber: 'prosecutionDecisionNumber',
  prosecutionDecisionDate: 'prosecutionDecisionDate',
  stayDecisionNumber: 'decisionNumber',
  stayDecisionDate: 'decisionDate',
} as const satisfies Record<string, StayCell>;

/** Stored copies of the cells (snapshots, search shadows): they never travel with an entry that hides something. */
const STORED_COPIES = /(Snapshot|Bd)$/;

/** What one person may not see of the entries of one register, case by case. */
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

  /** The cases that hide at least one of `cells`. */
  casesHiding(cells: readonly string[]): string[] {
    return [...this.byCase]
      .filter(([, hidden]) => cells.some((cell) => hidden.has(cell)))
      .map(([caseId]) => caseId);
  }

  /** Of those cases, the ones that hide the same of `cells`, together. */
  groupsHiding(
    cells: readonly string[],
  ): { caseIds: string[]; hidden: ReadonlySet<string> }[] {
    const groups = new Map<
      string,
      { caseIds: string[]; hidden: ReadonlySet<string> }
    >();
    for (const caseId of this.casesHiding(cells)) {
      const hidden = new Set(cells.filter((cell) => this.hides(caseId, cell)));
      const key = [...hidden].sort().join(' ');
      const group = groups.get(key);
      if (group) group.caseIds.push(caseId);
      else groups.set(key, { caseIds: [caseId], hidden });
    }
    return [...groups.values()];
  }

  /**
   * The entries that hide none of `cells`: all a search, a filter or an order on those cells may look at, a match on a
   * hidden value being a reading of it.
   */
  visible(cells: readonly string[]): Prisma.StayEntryWhereInput {
    const ids = this.casesHiding(cells);
    if (ids.length === 0) return {};
    // Said both ways: `notIn` alone leaves out the entries without a case.
    return { OR: [{ caseId: null }, { caseId: { notIn: ids } }] };
  }

  /**
   * The entry, row or reply as this person gets it: every hidden cell blank (`[]` for the reasons), the accused without
   * the hidden decisions, no stored copy, no alert computed from a hidden limitation. An entry that hides nothing is
   * given back as it is.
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
          : null;
    }
    if (hidden.has('custodyOfficerId') && 'officerUnassigned' in shown)
      shown.officerUnassigned = false;
    if (hidden.has('limitationEndsOn') && 'alert' in shown) shown.alert = null;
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

/**
 * The mask of `actorId` over the entries of `register`: of the cases named, or (for a search, a filter or an order,
 * which look at the whole register) of every case that has an entry there. `client` is the transaction to read in.
 */
export async function stayCaseMask(
  prisma: PrismaService,
  actorId: string,
  register: StayRegisterKind,
  caseIds?: readonly (string | null)[],
  client: Prisma.TransactionClient = prisma,
): Promise<StayCaseMask> {
  const asked = caseIds?.filter((id): id is string => id !== null);
  if (asked?.length === 0) return new StayCaseMask(new Map());
  const cases = await client.case.findMany({
    where: {
      fieldDefinitionVersionId: { not: null },
      stayEntries: { some: { register } },
      ...(asked && { id: { in: asked } }),
    },
    select: { id: true, fieldDefinitionVersionId: true },
  });
  if (cases.length === 0) return new StayCaseMask(new Map());

  const sensitive = await new CaseGovernanceService(
    prisma,
  ).casesWithSensitiveAccess(
    client,
    cases.map((record) => record.id),
    { actorId },
  );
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

  const byCase = new Map<string, ReadonlySet<string>>();
  for (const record of cases) {
    const hidden = await hiddenBy(
      record.fieldDefinitionVersionId!,
      sensitive.has(record.id),
    );
    if (hidden.size > 0) byCase.set(record.id, hidden);
  }
  return new StayCaseMask(byCase);
}
