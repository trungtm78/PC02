import { mayBeToldAbout, readersOf } from '../authz/record-readers';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { maHoSoNgan } from '../common/utils/ho-so-code.util';
import { Optional } from '@nestjs/common';
import { CaseNotificationPolicyService } from './case-notification-policy.service';
import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { NotificationType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationSseService } from './notification-sse.service';
import { RecipientResolverService } from './recipient-resolver.service';
import { nextWorkHoursTime } from './work-hours.util';
import {
  CaseAssignedEvent,
  CaseCreatedEvent,
  CaseStatusChangedEvent,
  DynReportApprovedEvent,
  DynReportDeadlineReminderEvent,
  DynReportPeriodFinalizedEvent,
  DynReportReturnedEvent,
  DynReportUnlockGrantedEvent,
  DynReportUnlockRequestedEvent,
  IncidentAssignedEvent,
  IncidentCreatedEvent,
  PetitionAssignedEvent,
  PetitionReceivedEvent,
  PetitionResultReportedEvent,
  UydtAssignedEvent,
} from './events/notification.events';

export interface InAppNotice {
  toUserId: string;
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  metadata?: Record<string, unknown>;
}

export interface PreparedNotice {
  notice: InAppNotice;
  push: boolean;
}

/** What a notice about a petition and its processing unit needs: its code, and who may read it. */
const PETITION_TOLD = {
  id: true,
  stt: true,
  enteredById: true,
  assignedTeamId: true,
  processingTeamId: true,
  createdTeamId: true,
} satisfies Prisma.PetitionSelect;
type PetitionTold = Prisma.PetitionGetPayload<{ select: typeof PETITION_TOLD }>;

@Injectable()
export class NotificationEventService {
  private readonly logger = new Logger(NotificationEventService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sse: NotificationSseService,
    private readonly recipients: RecipientResolverService,
    @Optional() private readonly casePolicy?: CaseNotificationPolicyService,
  ) {}

  @OnEvent('case.assigned', { async: true })
  async onCaseAssigned(event: CaseAssignedEvent): Promise<void> {
    try {
      await this.sendInApp({
        toUserId: event.toUserId,
        type: NotificationType.CASE_ASSIGNED,
        title: 'Bạn được phân công vụ án mới',
        message: `Vụ án ${event.caseCode} vừa được giao cho bạn bởi ${event.byUserName}`,
        link: `/cases/${event.caseId}`,
        metadata: { caseId: event.caseId },
      });
    } catch (err) {
      this.logger.error('onCaseAssigned failed', err);
    }
  }

  @OnEvent('incident.assigned', { async: true })
  async onIncidentAssigned(event: IncidentAssignedEvent): Promise<void> {
    try {
      if (!mayBeToldAbout(event.toUserId, 'Incident')) return;
      await this.sendInApp({
        toUserId: event.toUserId,
        type: NotificationType.INCIDENT_ASSIGNED,
        title: 'Bạn được phân công vụ việc mới',
        message: `Vụ việc ${event.incidentName} vừa được giao cho bạn bởi ${event.byUserName}`,
        link: `/incidents/${event.incidentId}`,
        metadata: { incidentId: event.incidentId },
      });
    } catch (err) {
      this.logger.error('onIncidentAssigned failed', err);
    }
  }

  @OnEvent('petition.assigned', { async: true })
  async onPetitionAssigned(event: PetitionAssignedEvent): Promise<void> {
    try {
      if (!mayBeToldAbout(event.toUserId, 'Petition')) return;
      await this.sendInApp({
        toUserId: event.toUserId,
        type: NotificationType.PETITION_ASSIGNED,
        title: 'Bạn được phân công đơn thư mới',
        message: `Đơn thư "${event.petitionTitle}" vừa được giao cho bạn bởi ${event.byUserName}`,
        link: `/petitions/${event.petitionId}`,
        metadata: { petitionId: event.petitionId },
      });
    } catch (err) {
      this.logger.error('onPetitionAssigned failed', err);
    }
  }

  @OnEvent('petition.received', { async: true })
  async onPetitionReceived(event: PetitionReceivedEvent): Promise<void> {
    try {
      if (!(await this.unitNoticesOn())) return;
      const petition = await this.prisma.petition.findFirst({
        // Given to another unit meanwhile: that one has its own event.
        where: {
          id: event.petitionId,
          deletedAt: null,
          processingTeamId: event.unitId,
        },
        select: PETITION_TOLD,
      });
      if (!petition) return;
      await this.tellAboutPetition(
        petition,
        await this.recipients.getTeamRecipients(event.unitId, null),
        event.byUserId,
        {
          type: NotificationType.PETITION_RECEIVED,
          title: 'Đơn vị bạn được giao xử lý đơn thư',
          message: `Đơn thư ${maHoSoNgan(petition.stt)} vừa được giao cho đơn vị bạn`,
        },
      );
    } catch (err) {
      this.logger.error('onPetitionReceived failed', err);
    }
  }

  @OnEvent('petition.result_reported', { async: true })
  async onPetitionResultReported(
    event: PetitionResultReportedEvent,
  ): Promise<void> {
    try {
      if (!(await this.unitNoticesOn())) return;
      const entry = await this.prisma.petitionResultEntry.findUnique({
        where: { id: event.entryId },
        select: {
          enteredById: true,
          enteredTeamId: true,
          petition: { select: { ...PETITION_TOLD, deletedAt: true } },
        },
      });
      if (!entry || entry.petition.deletedAt) return;
      const { petition } = entry;
      // Only a report of the processing unit: a result the sender side writes itself is no news to it.
      if (
        !entry.enteredTeamId ||
        entry.enteredTeamId !== petition.processingTeamId
      )
        return;
      await this.tellAboutPetition(
        petition,
        await this.recipients.getTeamRecipients(
          petition.createdTeamId,
          petition.enteredById,
        ),
        entry.enteredById,
        {
          type: NotificationType.PETITION_RESULT_REPORTED,
          title: 'Đơn thư có báo cáo kết quả',
          message: `Đơn vị xử lý vừa báo cáo kết quả đơn thư ${maHoSoNgan(petition.stt)}`,
        },
      );
    } catch (err) {
      this.logger.error('onPetitionResultReported failed', err);
    }
  }

  /** The switch an administrator has over both notices above. A missing row reads as on. */
  private async unitNoticesOn(): Promise<boolean> {
    const row = await this.prisma.systemSetting.findUnique({
      where: { key: SETTINGS_KEY.THONG_BAO_DON_VI_XU_LY },
      select: { value: true },
    });
    return row?.value !== 'false';
  }

  /**
   * Tells people about a petition: never of their own act, and only those who may open it. The notice stays readable
   * after its reader has lost the petition, so it holds the code and nothing else of it.
   */
  private async tellAboutPetition(
    petition: PetitionTold,
    userIds: readonly string[],
    byUserId: string | null,
    notice: Pick<InAppNotice, 'type' | 'title' | 'message'>,
  ): Promise<void> {
    const told = readersOf(
      userIds.filter((id) => id !== byUserId),
      'Petition',
      {
        assignedTeamId: petition.assignedTeamId,
        processingTeamId: petition.processingTeamId,
        createdTeamId: petition.createdTeamId,
        ownerId: petition.enteredById,
      },
    );
    await Promise.all(
      told.map((toUserId) =>
        this.sendInApp({
          ...notice,
          toUserId,
          link: `/petitions/${petition.id}`,
          metadata: { petitionId: petition.id },
        }),
      ),
    );
  }

  @OnEvent('utdt.assigned', { async: true })
  async onUydtAssigned(event: UydtAssignedEvent): Promise<void> {
    try {
      const targets = [event.toUserId, ...event.toLeaderUserIds].filter(
        Boolean,
      );
      await Promise.all(
        targets.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.UTDT_ASSIGNED,
            title: 'Ủy thác điều tra mới',
            message: `UTDT "${event.delegationTitle}" đã được phân công bởi ${event.byUserName}`,
            link: `/delegations/${event.delegationId}`,
            metadata: { delegationId: event.delegationId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onUydtAssigned failed', err);
    }
  }

  @OnEvent('case.created', { async: true })
  async onCaseCreated(event: CaseCreatedEvent): Promise<void> {
    try {
      const leaderIds = await this.recipients.getAllHeadUnits();
      await Promise.all(
        leaderIds.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.CASE_ASSIGNED,
            title: 'Vụ án mới được tạo',
            message: `Vụ án ${event.caseCode} vừa được tạo trong hệ thống`,
            link: `/cases/${event.caseId}`,
            metadata: { caseId: event.caseId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onCaseCreated failed', err);
    }
  }

  // ── Dynamic Report Builder (Báo cáo động, PR9 slice 3) ──────────────────

  @OnEvent('dyn-report.returned', { async: true })
  async onDynReportReturned(event: DynReportReturnedEvent): Promise<void> {
    try {
      await Promise.all(
        event.toUserIds.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.DYN_REPORT_RETURNED,
            title: 'Bản nộp bị trả lại',
            message: `Báo cáo "${event.reportName}" kỳ ${event.periodKey} bị trả lại: ${event.reason}`,
            link: `/bao-cao-dong/nhap/${event.assignmentId}`,
            metadata: { assignmentId: event.assignmentId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onDynReportReturned failed', err);
    }
  }

  @OnEvent('dyn-report.approved', { async: true })
  async onDynReportApproved(event: DynReportApprovedEvent): Promise<void> {
    try {
      await Promise.all(
        event.toUserIds.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.DYN_REPORT_APPROVED,
            title: 'Bản nộp đã được duyệt',
            message: `Báo cáo "${event.reportName}" kỳ ${event.periodKey} đã được duyệt`,
            link: `/bao-cao-dong/nhap/${event.assignmentId}`,
            metadata: { assignmentId: event.assignmentId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onDynReportApproved failed', err);
    }
  }

  @OnEvent('dyn-report.unlock-granted', { async: true })
  async onDynReportUnlockGranted(
    event: DynReportUnlockGrantedEvent,
  ): Promise<void> {
    try {
      await Promise.all(
        event.toUserIds.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.DYN_REPORT_UNLOCK_GRANTED,
            title: 'Được mở lại để sửa',
            message: `Báo cáo "${event.reportName}" kỳ ${event.periodKey} được mở lại đến ${event.expiresAt}`,
            link: `/bao-cao-dong/nhap/${event.assignmentId}`,
            metadata: { assignmentId: event.assignmentId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onDynReportUnlockGranted failed', err);
    }
  }

  @OnEvent('dyn-report.unlock-requested', { async: true })
  async onDynReportUnlockRequested(
    event: DynReportUnlockRequestedEvent,
  ): Promise<void> {
    try {
      await Promise.all(
        event.toUserIds.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.DYN_REPORT_UNLOCK_REQUESTED,
            title: 'Yêu cầu mở lại báo cáo',
            message: `${event.byUserName} xin mở lại "${event.reportName}" kỳ ${event.periodKey}: ${event.reason}`,
            link: `/bao-cao-dong/duyet/mo-khoa`,
            metadata: { assignmentId: event.assignmentId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onDynReportUnlockRequested failed', err);
    }
  }

  @OnEvent('dyn-report.period-finalized', { async: true })
  async onDynReportPeriodFinalized(
    event: DynReportPeriodFinalizedEvent,
  ): Promise<void> {
    try {
      await Promise.all(
        event.toUserIds.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.DYN_REPORT_PERIOD_FINALIZED,
            title: 'Kỳ báo cáo đã chốt',
            message: `Báo cáo "${event.reportName}" kỳ ${event.periodKey} đã được chốt`,
            link: `/bao-cao-dong/duyet/tong-hop/${event.periodId}`,
            metadata: { periodId: event.periodId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onDynReportPeriodFinalized failed', err);
    }
  }

  @OnEvent('dyn-report.deadline-reminder', { async: true })
  async onDynReportDeadlineReminder(
    event: DynReportDeadlineReminderEvent,
  ): Promise<void> {
    try {
      await Promise.all(
        event.toUserIds.map((uid) =>
          this.sendInApp({
            toUserId: uid,
            type: NotificationType.DYN_REPORT_DEADLINE_REMINDER,
            title: 'Sắp đến hạn nộp báo cáo',
            message: `Báo cáo "${event.reportName}" kỳ ${event.periodKey} chưa nộp, hạn ${event.dueAt}`,
            link: `/bao-cao-dong/nhap/${event.assignmentId}`,
            metadata: { assignmentId: event.assignmentId },
          }),
        ),
      );
    } catch (err) {
      this.logger.error('onDynReportDeadlineReminder failed', err);
    }
  }

  // ── Stub handlers — implement in next sprint (D12) ─────────────────────

  @OnEvent('case.status_changed', { async: true })
  async onCaseStatusChanged(event: CaseStatusChangedEvent): Promise<void> {
    this.logger.debug(`case.status_changed stub: ${event.caseCode}`);
  }

  @OnEvent('incident.created', { async: true })
  async onIncidentCreated(event: IncidentCreatedEvent): Promise<void> {
    this.logger.debug(`incident.created stub: ${event.incidentId}`);
  }

  // ── Shared helper ──────────────────────────────────────────────────────

  private async sendInApp(payload: InAppNotice): Promise<void> {
    if (await this.deliverInApp(payload)) this.ringBell(payload.toUserId);
  }

  /** Tells the open screens of a person that their notifications changed. */
  ringBell(userId: string): void {
    this.sse.notifyUser(userId);
  }

  /**
   * The ONE way a notice reaches a person: the case policy (a notice about a case the person may not read is
   * dropped), the person's own preferences, the row of the bell, and the push queue (held back outside work hours).
   *
   * `db`: the client the row is written on. A caller that must write the notice together with something else (the
   * reminders of the processing flow mark their outbox row done in the same transaction) passes its transaction and
   * rings the bell itself AFTER the commit (`ringBell`). Answers whether a notice was written.
   */
  async deliverInApp(
    payload: InAppNotice,
    db: Pick<Prisma.TransactionClient, 'notification'> = this.prisma,
  ): Promise<boolean> {
    const prepared = await this.prepareInApp(payload);
    if (!prepared) return false;
    await this.writeInApp(prepared, db);
    return true;
  }

  /**
   * Everything of a delivery that only READS (the case policy, the preferences of the person), on the root client: a
   * caller that writes the notice inside a transaction does this BEFORE opening it, so the transaction never waits
   * for a second connection. `null`: no notice (the person may not read the case, or switched the notice off).
   */
  async prepareInApp(payload: InAppNotice): Promise<PreparedNotice | null> {
    const policy =
      this.casePolicy ?? new CaseNotificationPolicyService(this.prisma);
    const allowed = await policy.serialize(payload.toUserId, payload);
    if (!allowed) return null;
    const pref = await this.getPref(allowed.toUserId, allowed.type);
    if (!pref.inApp) return null;
    return { notice: allowed, push: pref.push };
  }

  /** The write of a prepared notice, and nothing else: one statement on the client given. */
  async writeInApp(
    prepared: PreparedNotice,
    db: Pick<Prisma.TransactionClient, 'notification'> = this.prisma,
  ): Promise<void> {
    const { notice } = prepared;
    await db.notification.create({
      data: {
        userId: notice.toUserId,
        type: notice.type,
        title: notice.title,
        message: notice.message,
        link: notice.link,
        metadata: (notice.metadata ?? Prisma.JsonNull) as any,
        pushNextRetryAt: prepared.push ? nextWorkHoursTime() : null,
        pushMaxRetries: 3,
      },
    });
  }

  private async getPref(userId: string, type: NotificationType) {
    return (
      (await this.prisma.notificationPreference.findUnique({
        where: { userId_eventType: { userId, eventType: type } },
      })) ?? { inApp: true, push: true, email: false }
    );
  }
}
