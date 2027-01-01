import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CaseProvenance,
  CaseStatus,
  IncidentStatus,
  PetitionStatus,
  StayRecordKind,
  type Petition,
  type Prisma,
} from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../../cases/governance/case-governance.service';
import { ROLE_NAMES } from '../../common/constants/role.constants';
import { SETTINGS_KEY } from '../../common/constants/settings-keys.constants';
import { maHoSoNgan } from '../../common/utils/ho-so-code.util';
import { recordInScope } from '../../common/utils/scope-filter.util';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { assertNoActiveStayEntry } from '../../stay-register/stay-record-delete-guard';
import { mayEditPetition } from '../petition-rights';
import { CHANGED_BY_ANOTHER, orConflict, takeWriteLocks } from '../write-locks';
import {
  CONVERSION_UNDO as TEXT,
  CONVERTED_KIND_LABEL,
  DEFAULT_UNDO_HOURS,
} from './conversion-undo.constants';

type Tx = Prisma.TransactionClient;
type Kind = keyof typeof CONVERTED_KIND_LABEL;

/** What the petition became, as far as taking it back is concerned. */
interface Converted {
  kind: Kind;
  id: string;
  code: string | null;
  name: string;
  deleted: boolean;
  madeFromPetition: boolean;
  createdById: string | null;
  createdAt: Date;
  assignedTeamId: string | null;
  ownerId: string | null;
  received: boolean;
  /** Work of its own, in words: none of it may be lost. */
  work: string[];
}

interface Verdict {
  /** Refused to this person, whatever the state of the record. */
  forbidden: string | null;
  reasons: string[];
  hours: number;
}

const counted = (entries: readonly (readonly [number, string])[]) =>
  entries.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`);
const alive = { where: { deletedAt: null } };

/**
 * The way back of "Chuyển đổi" (BH-63). The incident or the case made by mistake is soft-deleted, its files stay with
 * the petition, and the petition returns to the status it had and can be converted again. It is the inverse of an edit
 * of the petition, so it asks for the permission to edit it, not to delete cases; within the limits of a deletion: the
 * person who converted, for a limited time, or an administrator; a record still received and without work of its own.
 */
@Injectable()
export class ConversionUndoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly governance: CaseGovernanceService,
  ) {}

  async preview(petitionId: string, actorId: string, scope?: DataScope | null) {
    const petition = await this.petitionOf(this.prisma, petitionId, scope);
    const record = await this.convertedOf(this.prisma, petition);
    const verdict = await this.judge(this.prisma, record, actorId, scope);
    const reasons = [verdict.forbidden, ...verdict.reasons].filter(
      (reason): reason is string => !!reason,
    );
    return {
      success: true,
      data: {
        kind: record.kind,
        recordId: record.id,
        code: record.code,
        name: record.name,
        alreadyDeleted: record.deleted,
        files: await this.prisma.document.count({
          where: { petitionId, deletedAt: null },
        }),
        hours: verdict.hours,
        allowed: reasons.length === 0,
        reasons,
      },
    };
  }

  async undo(
    petitionId: string,
    reason: string,
    actorId: string,
    scope?: DataScope | null,
    meta?: { ipAddress?: string; userAgent?: string },
  ) {
    await orConflict(CHANGED_BY_ANOTHER, () =>
      this.prisma.$transaction(async (tx) => {
        const seen = await tx.petition.findUnique({
          where: { id: petitionId },
          select: { linkedCaseId: true },
        });
        await takeWriteLocks(tx, {
          actorId,
          caseIds: [seen?.linkedCaseId],
          petitionIds: [petitionId],
        });
        const petition = await this.petitionOf(tx, petitionId, scope);
        if (petition.linkedIncidentId)
          await tx.$queryRaw`SELECT id FROM incidents WHERE id = ${petition.linkedIncidentId} FOR UPDATE`;
        const record = await this.convertedOf(tx, petition);
        const verdict = await this.judge(tx, record, actorId, scope);
        if (verdict.forbidden) throw new ForbiddenException(verdict.forbidden);
        if (verdict.reasons.length > 0)
          throw new BadRequestException(verdict.reasons.join(' '));

        const before = await this.statusBefore(tx, petition, record);
        if (!record.deleted)
          await this.takeBack(tx, petition, record, actorId, reason, meta);
        await tx.petition.update({
          where: { id: petitionId },
          data: { linkedCaseId: null, linkedIncidentId: null, ...before },
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'PETITION_CONVERSION_UNDONE',
            subject: 'Petition',
            subjectId: petitionId,
            metadata: {
              kind: record.kind,
              recordId: record.id,
              recordCode: record.code,
              reason,
              status: before.status ?? petition.status,
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
      }),
    );
    return { success: true, message: TEXT.DONE };
  }

  private async petitionOf(
    tx: Tx,
    id: string,
    scope?: DataScope | null,
  ): Promise<Petition> {
    const petition = await tx.petition.findFirst({
      where: { id, deletedAt: null },
    });
    if (!petition) throw new NotFoundException(TEXT.NOT_FOUND);
    if (!mayEditPetition(petition, scope))
      throw new ForbiddenException(TEXT.NOT_EDITABLE);
    return petition;
  }

  private async convertedOf(tx: Tx, petition: Petition): Promise<Converted> {
    if (petition.linkedCaseId)
      return this.caseOf(tx, petition.linkedCaseId, petition.id);
    if (petition.linkedIncidentId)
      return this.incidentOf(tx, petition.linkedIncidentId, petition.id);
    throw new BadRequestException(TEXT.NOT_CONVERTED);
  }

  /** Files that are not the petition's own: the ones of the petition only go back. */
  private ownFiles(petitionId: string) {
    return {
      where: {
        deletedAt: null,
        OR: [{ petitionId: null }, { petitionId: { not: petitionId } }],
      },
    };
  }

  private async caseOf(
    tx: Tx,
    id: string,
    petitionId: string,
  ): Promise<Converted> {
    const row = await tx.case.findUniqueOrThrow({
      where: { id },
      include: {
        _count: {
          select: {
            documents: this.ownFiles(petitionId),
            subjects: alive,
            lawyers: alive,
            conclusions: alive,
            evidences: alive,
            proposals: alive,
            delegations: alive,
            linkedIncidents: alive,
            supplements: true,
            vksMeetings: true,
            actionPlans: true,
            caseDecision_case: true,
            caseActionRequest_case: true,
            caseHandoff_case: true,
            caseRelation_sourceCase: alive,
            caseRelation_targetCase: alive,
            caseAssetVersion_case: true,
            caseCustodyEvent_case: true,
            caseDisclosurePacket_case: true,
            caseEvidenceHold_case: { where: { releasedAt: null } },
            caseRepresentationGrant_case: { where: { revokedAt: null } },
            caseDispositionRequest_case: true,
          },
        },
      },
    });
    const n = row._count;
    return {
      kind: 'CASE',
      id,
      code: row.caseCode,
      name: row.name,
      deleted: row.deletedAt !== null,
      madeFromPetition: row.linkedPetitionId === petitionId,
      createdById: row.createdById,
      createdAt: row.createdAt,
      assignedTeamId: row.assignedTeamId,
      ownerId: row.investigatorId,
      received: row.status === CaseStatus.TIEP_NHAN,
      work: counted([
        [n.documents, 'tệp đính kèm thêm'],
        [n.subjects, 'đối tượng'],
        [n.lawyers, 'luật sư'],
        [n.conclusions, 'kết luận điều tra'],
        [
          n.evidences +
            n.caseAssetVersion_case +
            n.caseCustodyEvent_case +
            n.caseEvidenceHold_case,
          'mục vật chứng',
        ],
        [n.proposals, 'đề xuất'],
        [n.delegations, 'uỷ thác'],
        [n.linkedIncidents, 'vụ việc liên kết'],
        [n.supplements, 'lần điều tra bổ sung'],
        [n.vksMeetings, 'lần họp với Viện kiểm sát'],
        [n.actionPlans, 'kế hoạch xử lý'],
        [n.caseHandoff_case, 'lần bàn giao'],
        [
          n.caseRelation_sourceCase + n.caseRelation_targetCase,
          'vụ án liên quan',
        ],
        [
          n.caseDecision_case +
            n.caseActionRequest_case +
            n.caseDisclosurePacket_case +
            n.caseRepresentationGrant_case +
            n.caseDispositionRequest_case,
          'quyết định hoặc yêu cầu nghiệp vụ',
        ],
      ]),
    };
  }

  private async incidentOf(
    tx: Tx,
    id: string,
    petitionId: string,
  ): Promise<Converted> {
    const row = await tx.incident.findUniqueOrThrow({
      where: { id },
      include: {
        _count: {
          select: {
            documents: this.ownFiles(petitionId),
            petitions: { where: { deletedAt: null, id: { not: petitionId } } },
            vksMeetings: true,
            actionPlans: true,
            handoffs: true,
            mergedFrom: true,
            sourceForCases: alive,
          },
        },
      },
    });
    const n = row._count;
    return {
      kind: 'INCIDENT',
      id,
      code: row.code,
      name: row.name,
      deleted: row.deletedAt !== null,
      madeFromPetition: row.sourcePetitionId === petitionId,
      createdById: row.createdById,
      createdAt: row.createdAt,
      assignedTeamId: row.assignedTeamId,
      ownerId: row.investigatorId,
      received: row.status === IncidentStatus.TIEP_NHAN,
      work: counted([
        [n.documents, 'tệp đính kèm thêm'],
        [n.petitions, 'đơn thư khác liên kết'],
        [n.vksMeetings, 'lần họp với Viện kiểm sát'],
        [n.actionPlans, 'kế hoạch xử lý'],
        [n.handoffs, 'lần bàn giao'],
        [n.mergedFrom, 'vụ việc đã nhập vào'],
        [Math.max(n.sourceForCases, row.linkedCaseId ? 1 : 0), 'vụ án'],
      ]),
    };
  }

  private async judge(
    tx: Tx,
    record: Converted,
    actorId: string,
    scope?: DataScope | null,
  ): Promise<Verdict> {
    const label = CONVERTED_KIND_LABEL[record.kind];
    // One limit for both kinds. The setting of incidents is labelled as days a deleted incident is kept: not this one.
    const hours = await this.settings.getNumericValue(
      SETTINGS_KEY.THOI_HAN_XOA_VU_AN,
      DEFAULT_UNDO_HOURS,
    );
    const verdict: Verdict = { forbidden: null, reasons: [], hours };
    // The record is gone already: there is nothing to lose, the petition is only set free.
    if (record.deleted) return verdict;
    if (!record.madeFromPetition) {
      verdict.reasons.push(TEXT.NOT_MADE_FROM_IT(label));
      return verdict;
    }

    const actor = await tx.user.findUnique({
      where: { id: actorId },
      select: { role: { select: { name: true } } },
    });
    if (actor?.role.name !== ROLE_NAMES.ADMIN) {
      const placed = {
        assignedTeamId: record.assignedTeamId,
        ownerId: record.ownerId,
      };
      const subject = record.kind === 'CASE' ? 'Case' : 'Incident';
      if (record.createdById !== actorId)
        verdict.forbidden = TEXT.NOT_THE_PERSON;
      // A new incident may belong to no unit at all: then nobody else holds it.
      else if (
        (record.assignedTeamId || record.ownerId) &&
        !recordInScope(placed, scope, 'write', subject)
      )
        verdict.forbidden = TEXT.OUT_OF_REACH(label);
      if (Date.now() - record.createdAt.getTime() > hours * 3_600_000)
        verdict.reasons.push(TEXT.TOO_LATE(hours));
    }
    if (!record.received) verdict.reasons.push(TEXT.MOVED_ON(label));
    if (record.work.length > 0)
      verdict.reasons.push(TEXT.HAS_WORK(label, record.work));
    return verdict;
  }

  /**
   * The status and the closing date the petition had. A status given to it since the conversion is somebody's work and
   * stays. A conversion older than this feature did not keep them: the petition is then being processed again.
   */
  private async statusBefore(
    tx: Tx,
    petition: Petition,
    record: Converted,
  ): Promise<{ status?: PetitionStatus; ngayGiaiQuyet?: Date | null }> {
    const converted: PetitionStatus[] = [
      PetitionStatus.DA_CHUYEN_VU_AN,
      PetitionStatus.DA_CHUYEN_VU_VIEC,
    ];
    if (!converted.includes(petition.status)) return {};
    const made = await tx.auditLog.findFirst({
      where: {
        OR: [
          {
            subjectId: petition.id,
            action: {
              in: [
                'PETITION_CONVERTED_TO_CASE',
                'PETITION_CONVERTED_TO_INCIDENT',
              ],
            },
          },
          { subjectId: record.id, action: 'CASE_CREATED' },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { metadata: true },
    });
    const kept = (made?.metadata ?? {}) as {
      previousStatus?: string;
      previousNgayGiaiQuyet?: string | null;
    };
    const status = Object.values(PetitionStatus).find(
      (known) => known === kept.previousStatus,
    );
    if (!status)
      return { status: PetitionStatus.DANG_XU_LY, ngayGiaiQuyet: null };
    return {
      status,
      ngayGiaiQuyet: kept.previousNgayGiaiQuyet
        ? new Date(kept.previousNgayGiaiQuyet)
        : null,
    };
  }

  /**
   * Soft-deletes the record. It also drops its source, so that an administrator who restores it later gets a record of
   * its own and not a second claim on a petition that may have been converted again.
   */
  private async takeBack(
    tx: Tx,
    petition: Petition,
    record: Converted,
    actorId: string,
    reason: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    const { id } = record;
    const isCase = record.kind === 'CASE';
    await assertNoActiveStayEntry(
      this.prisma,
      isCase ? StayRecordKind.CASE : StayRecordKind.INCIDENT,
      id,
      actorId,
      tx,
    );
    if (isCase) await this.governance.assertCaseWritable(tx, id, { actorId });
    await tx.document.updateMany({
      where: {
        petitionId: petition.id,
        ...(isCase ? { caseId: id } : { incidentId: id }),
      },
      data: isCase ? { caseId: null } : { incidentId: null },
    });
    const deletedAt = new Date();
    if (isCase)
      await tx.case.update({
        where: { id },
        data: {
          deletedAt,
          caseProvenance: CaseProvenance.OTHER_LEGAL_SOURCE,
          linkedPetitionId: null,
          sourceDocumentNote: TEXT.SOURCE_NOTE(maHoSoNgan(petition.stt)),
        },
      });
    else
      await tx.incident.update({
        where: { id },
        data: { deletedAt, sourcePetitionId: null },
      });
    await this.audit.log(
      {
        userId: actorId,
        action: isCase ? 'CASE_DELETED' : 'INCIDENT_DELETED',
        subject: isCase ? 'Case' : 'Incident',
        subjectId: id,
        metadata: {
          code: record.code,
          name: record.name,
          reason,
          softDelete: true,
          undoneConversionOf: petition.id,
        },
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      },
      tx,
    );
  }
}
