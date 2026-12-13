import {
  IncidentStatus,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
  type Incident,
  type Prisma,
  type StayEntry,
} from '@prisma/client';
import type { AuditService } from '../audit/audit.service';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { nextStayCode } from './stay-entry-code';
import { entryFlags, legacySequenceNo } from './stay-entry.rules';
import { STAY_AUDIT, STAY_CHANGE_KIND } from './stay-register.codes';

type Tx = Prisma.TransactionClient;

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};

/** A unique violation, as Prisma reports it or as PostgreSQL does through the driver adapter. */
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
  ].some((value) => value === 'P2002' || value === '23505');
}

/** The date-only value (midnight UTC) of the calendar day in Việt Nam of `value`. */
function calendarDay(value: Date | null): Date | null {
  if (value === null) return null;
  const day = ngayVN(value);
  return day === '' ? null : new Date(`${day}T00:00:00.000Z`);
}

/**
 * The legacy door's half of BR-31: an incident in Tạm đình chỉ that has no ACTIVE entry of the suspension register
 * (suspended before the register existed, and not loaded yet) gets one now, of source "Dữ liệu cũ" (LEGACY), so that
 * the restoration that follows has an entry to close. Inside the caller's transaction; nothing when the incident is not
 * in Tạm đình chỉ or already has its entry.
 *
 * Called by the door only (`StayRegisterService.restoreIncident` with `openLegacyWhenMissing`), with the incident it has
 * just locked and AFTER it has read the versioned deadline rule: the code counter's row lock taken here (one row per
 * register and year, shared by every opening) and the ACTIVE slot of the incident are then held by a transaction that
 * never waits for a second connection of the pool. Called before that read, two legacy restorations at once could each
 * hold a connection while waiting for the other's lock or for a free connection: the pool would starve.
 *
 * A unique violation while opening (another writer, such as the load of legacy data, committed an ACTIVE entry of the
 * incident meanwhile) opens nothing, under a savepoint, and the door restores that entry.
 *
 * The entry is the one the load of legacy data makes (BR-28): the status before from the latest history row into Tạm
 * đình chỉ (none: empty, AC-38); the decision, reasons and basis from the incident's columns; custody unit = the team
 * holding the incident, managing officer = its investigator; "Lần thứ" = the counter column as it is, 1 at least;
 * flagged as incomplete; the incident's columns are NOT written (the counter, the limitation and the review stay).
 *
 * @returns the entry opened, or `null` when none was needed.
 */
export async function openLegacySuspensionIfMissing(
  tx: Tx,
  incident: Incident,
  actor: { id: string; ipAddress?: string; userAgent?: string },
  audit: AuditService,
  now: Date = new Date(),
): Promise<StayEntry | null> {
  if (incident.status !== IncidentStatus.TAM_DINH_CHI) return null;
  const incidentId = incident.id;
  const active = await tx.stayEntry.findFirst({
    where: {
      incidentId,
      register: StayRegisterKind.SUSPENSION,
      status: StayEntryStatus.ACTIVE,
    },
    select: { id: true },
  });
  if (active) return null;

  const into = await tx.incidentStatusHistory.findFirst({
    where: { incidentId, toStatus: IncidentStatus.TAM_DINH_CHI },
    orderBy: { createdAt: 'desc' },
    select: { fromStatus: true },
  });
  const previousStatus = into?.fromStatus ?? null;
  const sequenceNo = legacySequenceNo(incident.soLanTamDinhChiVV);
  const decisionNumber = trimmed(incident.soQuyetDinhTamDinhChiVV);
  const decisionDate = calendarDay(incident.ngayTamDinhChiVV);
  const legalBasisClause = trimmed(incident.canCuTamDinhChi);
  const content = trimmed(incident.description) ?? trimmed(incident.name);
  const flags = entryFlags(StaySource.LEGACY, {
    recordKind: StayRecordKind.INCIDENT,
    crimeId: incident.crimeChinhId,
    content,
    decisionNumber,
    decisionDate,
    assignedTeamId: incident.assignedTeamId,
  });

  await tx.$executeRawUnsafe('SAVEPOINT stay_legacy_open');
  let entry: StayEntry;
  try {
    const code = await nextStayCode(
      tx,
      StayRegisterKind.SUSPENSION,
      decisionDate,
      now,
    );
    entry = await tx.stayEntry.create({
      data: {
        code,
        register: StayRegisterKind.SUSPENSION,
        recordKind: StayRecordKind.INCIDENT,
        incidentId,
        source: StaySource.LEGACY,
        sequenceNo,
        previousStatus,
        crimeId: incident.crimeChinhId,
        content,
        receivedOn: calendarDay(incident.ngayTiepNhanNguonTin),
        occurredOn: calendarDay(incident.ngayXayRa),
        severity: incident.capDoToiPham,
        assignmentDecisionNumber: trimmed(incident.soQDPhanCongNguonTin),
        assignmentDecisionDate: calendarDay(incident.ngayQDPhanCongNguonTin),
        decisionNumber,
        decisionDate,
        reasonCodes: incident.lyDoTamDinhChiVuViec,
        legalBasisClause,
        assignedTeamId: incident.assignedTeamId,
        custodyOfficerId: incident.investigatorId,
        // As the door's own entries: an entry without a basis is incomplete too (the dialog requires it, AC-23).
        missingInfo: flags.missingInfo || legalBasisClause === null,
        missingDecision: flags.missingDecision,
        officerUnassigned: incident.investigatorId === null,
        everLinked: true,
        createdById: actor.id,
      },
    });
    await tx.$executeRawUnsafe('RELEASE SAVEPOINT stay_legacy_open');
  } catch (error) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT stay_legacy_open');
    if (isUniqueViolation(error)) return null;
    throw error;
  }
  const { code } = entry;
  await tx.stayEntryChange.create({
    data: {
      entryId: entry.id,
      kind: STAY_CHANGE_KIND.CREATE,
      newValue: { source: entry.source, sequenceNo, previousStatus },
      changedById: actor.id,
    },
  });
  await audit.log(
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
        incidentId,
        sequenceNo,
        previousStatus,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    },
    tx,
  );
  return entry;
}
