import { Injectable } from '@nestjs/common';
import {
  IncidentStatus,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
  type Incident,
  type LyDoTamDinhChiVuViec,
  type Prisma,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { machMocGiaiQuyet } from '../common/trang-thai/trang-thai-ket-thuc';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { VALID_TRANSITIONS } from '../incidents/incidents.constants';
import { nextStayCode } from './stay-entry-code';
import {
  assertKnownDirectoryEntry,
  assertRequiredOnSave,
  assertSanity,
  counterAfterOpening,
  entryFlags,
  isBlank,
  nextSequenceNo,
  type StaySanityField,
} from './stay-entry.rules';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import { StayRuleError } from './stay-errors';

type Tx = Prisma.TransactionClient;

/** Who acts, and from where (the audit line carries both). */
export interface StayActor {
  id: string;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * "Tạm đình chỉ" of an incident (L1). Every value but the incident is optional: an entry opened from a record is saved
 * however incomplete and flagged (BR-27); the dialog's own required cells are the dialog's to enforce.
 *
 * The decision number, date, reasons and basis left out (`null` or `undefined`) are the ones stored on the incident,
 * as the legacy status door does, so that the old API keeps meaning what it meant.
 */
export interface SuspendIncidentInput {
  incidentId: string;
  /** The `updatedAt` of the incident the person acted on; left out, the stamp is not compared (the caller has). */
  expectedUpdatedAt?: string | Date | null;
  /** Against a command sent twice: the same key gives back the same entry (unique on the entry). */
  requestKey?: string | null;
  decisionNumber?: string | null;
  /** The calendar day of the decision, as a date-only value (midnight UTC); read as a day in Việt Nam. */
  decisionDate?: Date | null;
  reasonCodes?: LyDoTamDinhChiVuViec[] | null;
  /** "Căn cứ": the clause (điểm, khoản, điều) and its content. */
  legalBasisClause?: string | null;
  legalBasisContent?: string | null;
  /** "Đơn vị lưu giữ"; the team holding the incident when left out. */
  assignedTeamId?: string | null;
  /** "Cán bộ quản lý hồ sơ"; the investigator of the incident when left out. */
  custodyOfficerId?: string | null;
  /** The note of the status history row. */
  note?: string | null;
}

export interface SuspendIncidentResult {
  entry: StayEntry;
  /** False when the request key had already opened this entry: nothing was written this time. */
  created: boolean;
}

/** The audit action the legacy status door writes; the door keeps writing the same line (AC-R02). */
const INCIDENT_STATUS_CHANGED = 'INCIDENT_STATUS_CHANGED';

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};

/**
 * The date-only value (midnight UTC) of the calendar day in Việt Nam of `value`. A value that is not a date is handed
 * back as it is, for the sanity check to name it.
 */
function calendarDay(value: Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const day = ngayVN(value);
  return day === '' ? value : new Date(`${day}T00:00:00.000Z`);
}

/** The basis as the single legacy column holds it: the clause and its content, the blank ones left out. */
function legacyBasisText(
  clause: string | null,
  content: string | null,
): string | null {
  const parts = [clause, content].filter(
    (part): part is string => part !== null,
  );
  return parts.length > 0 ? parts.join(': ') : null;
}

/**
 * The transition map of incidents (`VALID_TRANSITIONS`) as the register asks it: a step the map does not have is
 * refused with the status the incident is in.
 */
export function assertIncidentTransition(
  from: IncidentStatus,
  to: IncidentStatus,
): void {
  if (!(VALID_TRANSITIONS[from] ?? []).includes(to)) {
    throw new StayRuleError(STAY_ERROR.RECORD_STATUS_NOT_ALLOWED, {
      status: from,
      target: to,
    });
  }
}

/**
 * The ONE door through which a record goes into or out of suspension or discontinuation (BR-03, BR-40): it opens or
 * closes the register entry and writes the record's status and legacy columns (BR-21) in the caller's transaction.
 *
 * Every command takes the transaction it runs in, so that the status door of the incidents, the legal actions of the
 * cases and the register's own routes compose it into theirs. Permission and reach are the caller's; this door owns
 * the rules of the register.
 */
@Injectable()
export class StayRegisterService {
  constructor(private readonly audit: AuditService) {}

  /**
   * Suspends an incident: the row locked, the request key and the stamp compared, one ACTIVE entry per register
   * (BR-02), the transition map, the rules of an entry (BR-27), then the entry (source FROM_INCIDENT, the status
   * before, "Lần thứ" by BR-07, a code by BR-25), the legacy columns (the counter never goes down), the status, the
   * status history row and the audit lines of the legacy door, the entry's history row and audit line.
   *
   * @param now the clock: "today" of the date checks, and the year of the code of an entry without a decision date.
   */
  async suspendIncident(
    tx: Tx,
    input: SuspendIncidentInput,
    actor: StayActor,
    now: Date = new Date(),
  ): Promise<SuspendIncidentResult> {
    const incident = await lockIncident(tx, input.incidentId);

    // After the lock: a command resent while the first was running reads what the first wrote.
    const requestKey = trimmed(input.requestKey);
    if (requestKey !== null) {
      const sent = await tx.stayEntry.findUnique({ where: { requestKey } });
      if (sent) {
        if (sent.incidentId !== incident.id)
          throw new StayRuleError(STAY_ERROR.REQUEST_KEY_REUSED);
        return { entry: sent, created: false };
      }
    }

    if (
      input.expectedUpdatedAt !== null &&
      input.expectedUpdatedAt !== undefined &&
      new Date(input.expectedUpdatedAt).getTime() !==
        incident.updatedAt.getTime()
    ) {
      throw new StayRuleError(STAY_ERROR.RECORD_CHANGED, {
        updatedAt: incident.updatedAt.toISOString(),
      });
    }

    const active = await tx.stayEntry.findFirst({
      where: {
        incidentId: incident.id,
        register: StayRegisterKind.SUSPENSION,
        status: StayEntryStatus.ACTIVE,
      },
      select: { id: true, code: true },
    });
    if (active) {
      throw new StayRuleError(STAY_ERROR.RECORD_ALREADY_IN_REGISTER, {
        entryId: active.id,
        code: active.code,
      });
    }
    assertIncidentTransition(incident.status, IncidentStatus.TAM_DINH_CHI);

    const values = await this.suspensionValues(tx, incident, input);
    assertRequiredOnSave({
      source: StaySource.FROM_INCIDENT,
      operation: 'CREATE',
      values: values.required,
    });
    assertSanity(
      {
        decisionNumber: values.decisionNumber,
        decisionDate: values.decisionDate,
        receivedOn: values.receivedOn,
      },
      { today: now, changed: values.given },
    );
    const flags = entryFlags(StaySource.FROM_INCIDENT, values.required);

    const existingEntries = await tx.stayEntry.count({
      where: { incidentId: incident.id, register: StayRegisterKind.SUSPENSION },
    });
    const sequenceNo = nextSequenceNo({
      recordCounter: incident.soLanTamDinhChiVV,
      existingEntries,
    });
    const code = await nextStayCode(
      tx,
      StayRegisterKind.SUSPENSION,
      values.decisionDate,
      now,
    );

    const entry = await tx.stayEntry.create({
      data: {
        code,
        register: StayRegisterKind.SUSPENSION,
        recordKind: StayRecordKind.INCIDENT,
        incidentId: incident.id,
        source: StaySource.FROM_INCIDENT,
        sequenceNo,
        previousStatus: incident.status,
        crimeId: incident.crimeChinhId,
        content: values.content,
        receivedOn: values.receivedOn,
        occurredOn: calendarDay(incident.ngayXayRa),
        severity: incident.capDoToiPham,
        assignmentDecisionNumber: trimmed(incident.soQDPhanCongNguonTin),
        assignmentDecisionDate: calendarDay(incident.ngayQDPhanCongNguonTin),
        decisionNumber: values.decisionNumber,
        decisionDate: values.decisionDate,
        reasonCodes: values.reasonCodes,
        legalBasisClause: values.legalBasisClause,
        legalBasisContent: values.legalBasisContent,
        assignedTeamId: values.assignedTeamId,
        custodyOfficerId: values.custodyOfficerId,
        // The dialog requires the basis (AC-23): an entry without one is incomplete too.
        missingInfo:
          flags.missingInfo ||
          (values.legalBasisClause === null &&
            values.legalBasisContent === null),
        missingDecision: flags.missingDecision,
        officerUnassigned: values.custodyOfficerId === null,
        everLinked: true,
        requestKey,
        createdById: actor.id,
      },
    });

    await tx.incident.update({
      where: { id: incident.id },
      data: {
        status: IncidentStatus.TAM_DINH_CHI,
        soQuyetDinhTamDinhChiVV: values.decisionNumber,
        ngayTamDinhChiVV: values.decisionDate,
        lyDoTamDinhChiVuViec: values.reasonCodes,
        canCuTamDinhChi: values.legacyBasis,
        soLanTamDinhChiVV: counterAfterOpening(
          incident.soLanTamDinhChiVV,
          sequenceNo,
        ),
        ...machMocGiaiQuyet(
          'incident',
          incident.status,
          IncidentStatus.TAM_DINH_CHI,
          incident.ngayGiaiQuyet,
          now,
        ),
      },
    });
    await tx.incidentStatusHistory.create({
      data: {
        incidentId: incident.id,
        fromStatus: incident.status,
        toStatus: IncidentStatus.TAM_DINH_CHI,
        changedById: actor.id,
        note: input.note ?? null,
      },
    });
    await tx.stayEntryChange.create({
      data: {
        entryId: entry.id,
        kind: STAY_CHANGE_KIND.CREATE,
        newValue: {
          source: entry.source,
          sequenceNo,
          previousStatus: incident.status,
        },
        changedById: actor.id,
      },
    });
    const origin = { ipAddress: actor.ipAddress, userAgent: actor.userAgent };
    await this.audit.log(
      {
        userId: actor.id,
        action: INCIDENT_STATUS_CHANGED,
        subject: 'Incident',
        subjectId: incident.id,
        metadata: {
          from: incident.status,
          to: IncidentStatus.TAM_DINH_CHI,
          note: input.note ?? undefined,
          decision: {
            number: values.decisionNumber,
            date: values.decisionDate?.toISOString(),
          },
          beforeDecision: {
            number: incident.soQuyetDinhTamDinhChiVV,
            date: incident.ngayTamDinhChiVV?.toISOString(),
          },
        },
        ...origin,
      },
      tx,
    );
    await this.audit.log(
      {
        userId: actor.id,
        action: STAY_AUDIT.ENTRY_CREATED,
        subject: 'SuspensionEntry',
        subjectId: entry.id,
        metadata: {
          code,
          register: entry.register,
          recordKind: entry.recordKind,
          source: entry.source,
          incidentId: incident.id,
          sequenceNo,
          previousStatus: incident.status,
        },
        ...origin,
      },
      tx,
    );
    return { entry, created: true };
  }

  /** The values of a new suspension entry of `incident`: the input, else what the incident holds. */
  private async suspensionValues(
    tx: Tx,
    incident: Incident,
    input: SuspendIncidentInput,
  ) {
    const given: StaySanityField[] = [];
    if (!isBlank(input.decisionNumber)) given.push('decisionNumber');
    if (input.decisionDate !== null && input.decisionDate !== undefined)
      given.push('decisionDate');

    const decisionNumber = trimmed(
      input.decisionNumber ?? incident.soQuyetDinhTamDinhChiVV,
    );
    const decisionDate = calendarDay(
      input.decisionDate ?? incident.ngayTamDinhChiVV,
    );
    const basisGiven =
      (input.legalBasisClause !== null &&
        input.legalBasisClause !== undefined) ||
      (input.legalBasisContent !== null &&
        input.legalBasisContent !== undefined);
    const legalBasisClause = basisGiven
      ? trimmed(input.legalBasisClause)
      : trimmed(incident.canCuTamDinhChi);
    const legalBasisContent = basisGiven
      ? trimmed(input.legalBasisContent)
      : null;

    const assignedTeamId = input.assignedTeamId ?? incident.assignedTeamId;
    const custodyOfficerId = input.custodyOfficerId ?? incident.investigatorId;
    if (input.assignedTeamId) {
      const team = await tx.team.findUnique({
        where: { id: input.assignedTeamId },
        select: { id: true },
      });
      assertKnownDirectoryEntry(
        'assignedTeamId',
        input.assignedTeamId,
        team ? [team.id] : [],
      );
    }
    if (input.custodyOfficerId) {
      const officer = await tx.user.findUnique({
        where: { id: input.custodyOfficerId },
        select: { id: true },
      });
      assertKnownDirectoryEntry(
        'custodyOfficerId',
        input.custodyOfficerId,
        officer ? [officer.id] : [],
      );
    }

    const content = trimmed(incident.description) ?? trimmed(incident.name);
    return {
      given,
      decisionNumber,
      decisionDate,
      reasonCodes: input.reasonCodes ?? incident.lyDoTamDinhChiVuViec,
      legalBasisClause,
      legalBasisContent,
      legacyBasis: basisGiven
        ? legacyBasisText(legalBasisClause, legalBasisContent)
        : incident.canCuTamDinhChi,
      assignedTeamId,
      custodyOfficerId,
      content,
      receivedOn: calendarDay(incident.ngayTiepNhanNguonTin),
      required: {
        recordKind: StayRecordKind.INCIDENT,
        crimeId: incident.crimeChinhId,
        content,
        decisionNumber,
        decisionDate,
        assignedTeamId,
      },
    };
  }
}

/** The incident's row, locked for the rest of the transaction; `RECORD_NOT_FOUND` when absent or deleted. */
async function lockIncident(tx: Tx, incidentId: string): Promise<Incident> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "incidents" WHERE id = ${incidentId} AND "deletedAt" IS NULL FOR UPDATE`;
  if (locked.length === 0) {
    throw new StayRuleError(STAY_ERROR.RECORD_NOT_FOUND, {
      recordKind: StayRecordKind.INCIDENT,
    });
  }
  return tx.incident.findUniqueOrThrow({ where: { id: incidentId } });
}
