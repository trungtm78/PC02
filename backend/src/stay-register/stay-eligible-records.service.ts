import { Injectable } from '@nestjs/common';
import {
  CaseStatus,
  IncidentIntakeStage,
  IncidentStatus,
  Prisma,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  CASE_ACTION_CATALOG,
  STAY_REGISTER_EFFECTS,
} from '../cases/governance/legal-action.catalog';
import { buildScopeFilter } from '../common/utils/scope-filter.util';
import { TRANG_THAI_KET_THUC } from '../common/trang-thai/trang-thai-ket-thuc';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { VALID_TRANSITIONS } from '../incidents/incidents.constants';
import { PrismaService } from '../prisma/prisma.service';
import { stayCaseMask } from './stay-case-mask';
import { caseTakesLegalActions } from './stay-entry.rules';

/** How many records one answer carries. */
export const ELIGIBLE_RECORDS_LIMIT = 20;
/** A case the person may not read the code or name of is dropped after the read, so more are read than shown. */
const CASE_OVERFETCH = 2;

/** A record the register may take now, as the dialog "Thêm từ hồ sơ" lists it (WIRE FORMAT). */
export interface EligibleRecord {
  kind: StayRecordKind;
  id: string;
  /** `null` when the case's field policy hides it from this person (BR-18). */
  code: string | null;
  name: string | null;
  /** The status of the record, as its own enum names it. */
  status: string;
  /** A case the governed workflow has taken over: it enters the register by a legal action, not by the dialog. */
  governed: boolean;
  /** For a governed case: the legal action that takes it into this register. */
  actionCode: string | null;
  /** The stamp of the record as read: the dialog that takes it sends it back. */
  updatedAt: Date;
}

/** The statuses an incident may be suspended from: the sources of every edge of the incident map into Tạm đình chỉ. */
const SUSPENDABLE_INCIDENT_STATUSES: IncidentStatus[] = Object.entries(
  VALID_TRANSITIONS,
)
  .filter(([, targets]) => targets.includes(IncidentStatus.TAM_DINH_CHI))
  .map(([from]) => from as IncidentStatus);

/**
 * The statuses a case may enter `register` from: not an ended one, and a case already suspended is not suspended again.
 * A suspended case may be discontinued (the suspension entry then continues in the discontinuation register, BR-33).
 */
function caseSourceStatuses(register: StayRegisterKind): CaseStatus[] {
  const ended: CaseStatus[] = [...TRANG_THAI_KET_THUC.case];
  return Object.values(CaseStatus).filter(
    (status) =>
      !ended.includes(status) &&
      !(
        register === StayRegisterKind.SUSPENSION &&
        status === CaseStatus.TAM_DINH_CHI
      ),
  );
}

/**
 * The legal action that takes a case under legal actions into `register` from where it stands, by the catalogue: the
 * actions that open an entry of the register (or, for the discontinuation register, move a suspension entry on without
 * waiting for the expiry) whose source state is the case's own. `null` when none fits (the case cannot enter now).
 */
export function legalActionIntoRegister(
  register: StayRegisterKind,
  record: { status: string; investigationPhase: string | null },
): string | null {
  const fits = CASE_ACTION_CATALOG.filter((action) => {
    const effect = STAY_REGISTER_EFFECTS[action.code];
    if (!effect || effect.register !== register) return false;
    const takes =
      effect.command === 'OPEN' ||
      (effect.command === 'MOVE_TO_DISCONTINUATION' &&
        !effect.requiresConfirmedExpiry);
    return (
      takes &&
      action.source.status === record.status &&
      action.source.phase === record.investigationPhase
    );
  });
  return fits[0]?.code ?? null;
}

@Injectable()
export class StayEligibleRecordsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The records `register` may take now (AC-29): the right source status, no entry in force in the register, within
   * what the person may CHANGE (their edit scope: the dialog that follows writes the record), and matching what they
   * typed. The incident register takes incidents only in the suspension register (BR-01). A case the person may not
   * read (restricted, no grant, outside their read reach) is not offered at all; one whose code or name they may not
   * read (BR-18) is shown without them and found by neither, so that searching cannot tell them.
   */
  async find(
    actor: { id: string },
    scope: DataScope | null,
    query: {
      register: StayRegisterKind;
      recordKind: StayRecordKind;
      q?: string;
    },
  ): Promise<{ items: EligibleRecord[] }> {
    const text = (query.q ?? '').trim();
    if (query.recordKind === StayRecordKind.INCIDENT)
      return {
        items:
          query.register === StayRegisterKind.SUSPENSION
            ? await this.incidents(scope, text)
            : [],
      };
    return { items: await this.cases(actor, scope, query.register, text) };
  }

  private async incidents(
    scope: DataScope | null,
    text: string,
  ): Promise<EligibleRecord[]> {
    const rows = await this.prisma.incident.findMany({
      where: {
        AND: [
          {
            deletedAt: null,
            status: { in: SUSPENDABLE_INCIDENT_STATUSES },
            // An incident handed on and not yet received takes no business action (the door refuses it too).
            OR: [
              { intakeStage: null },
              { intakeStage: IncidentIntakeStage.DA_NHAN },
            ],
            stayEntries: {
              none: {
                register: StayRegisterKind.SUSPENSION,
                status: StayEntryStatus.ACTIVE,
              },
            },
          },
          (buildScopeFilter(scope, 'write', 'Incident') ??
            {}) as Prisma.IncidentWhereInput,
          text
            ? {
                OR: [
                  { code: { contains: text, mode: 'insensitive' } },
                  { name: { contains: text, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        updatedAt: true,
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: ELIGIBLE_RECORDS_LIMIT,
    });
    return rows.map((row) => ({
      kind: StayRecordKind.INCIDENT,
      id: row.id,
      code: row.code,
      name: row.name,
      status: row.status,
      governed: false,
      actionCode: null,
      updatedAt: row.updatedAt,
    }));
  }

  private async cases(
    actor: { id: string },
    scope: DataScope | null,
    register: StayRegisterKind,
    text: string,
  ): Promise<EligibleRecord[]> {
    // A case is offered only to a person who may READ it, by the condition of the case list itself (restricted cases,
    // grants, representation): the register lists no entry of a case its reader cannot see (AC-76), nor does this.
    const governance = new CaseGovernanceService(this.prisma);
    if (
      !(await governance.hasEntityPermission(
        this.prisma,
        actor.id,
        'Case',
        'read',
      ))
    )
      return [];
    const readable = await governance.readableCaseWhere(this.prisma, {
      actorId: actor.id,
    });
    const rows = await this.prisma.case.findMany({
      where: {
        AND: [
          {
            deletedAt: null,
            status: { in: caseSourceStatuses(register) },
            stayEntries: { none: { register, status: StayEntryStatus.ACTIVE } },
          },
          readable,
          (buildScopeFilter(scope, 'write', 'Case') ??
            {}) as Prisma.CaseWhereInput,
          text
            ? {
                OR: [
                  { caseCode: { contains: text, mode: 'insensitive' } },
                  { name: { contains: text, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      select: {
        id: true,
        caseCode: true,
        name: true,
        status: true,
        investigationPhase: true,
        governanceRuleVersionId: true,
        fieldDefinitionVersionId: true,
        governanceRevision: true,
        updatedAt: true,
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: ELIGIBLE_RECORDS_LIMIT * CASE_OVERFETCH,
    });
    // `unregistered`: the cases listed here mostly never had an entry, and the mask keeps only cases with one otherwise.
    const mask = await stayCaseMask(
      this.prisma,
      actor.id,
      register,
      rows.map((row) => row.id),
      this.prisma,
      { unregistered: true },
    );
    const items: EligibleRecord[] = [];
    for (const row of rows) {
      const hidden =
        mask.hides(row.id, 'sourceCode') || mask.hides(row.id, 'sourceName');
      // What cannot be read cannot be searched by: a case hiding its code or name is listed only when nothing was typed.
      if (hidden && text) continue;
      const governed = await caseTakesLegalActions(this.prisma, row);
      const actionCode = governed
        ? legalActionIntoRegister(register, {
            status: row.status,
            investigationPhase: row.investigationPhase,
          })
        : null;
      // A case under legal actions that no action takes in from its state is not offered: the dialog would be a dead end.
      if (governed && actionCode === null) continue;
      items.push({
        kind: StayRecordKind.CASE,
        id: row.id,
        code: mask.hides(row.id, 'sourceCode') ? null : row.caseCode,
        name: mask.hides(row.id, 'sourceName') ? null : row.name,
        status: row.status,
        governed,
        actionCode,
        updatedAt: row.updatedAt,
      });
      if (items.length === ELIGIBLE_RECORDS_LIMIT) break;
    }
    return items;
  }
}
