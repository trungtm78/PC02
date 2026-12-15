import { Injectable, Logger } from '@nestjs/common';
import { statfs } from 'node:fs/promises';
import { NotificationType, type PrismaClient } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationEventService } from '../notifications/notification-event.service';
import { userHoldingPermission } from '../authz/enforcement';
import {
  decideNotice,
  evaluateBackupHealth,
  type BackupAlertCode,
  type BackupHealthInput,
} from './backup-alerts';
import { readBackupConfig } from './backup-config';

const STATE_ID = 'main';
export const BACKUP_SCREEN_LINK = '/admin/sao-luu';

/** Words of the bell notice. The screen words the same codes from locales/backups.vi.ts. */
const CODE_TEXT: Record<BackupAlertCode, string> = {
  NO_RECENT_BACKUP: 'hơn 26 giờ chưa có bản sao lưu thành công',
  LAST_BACKUP_FAILED: 'lượt sao lưu gần nhất bị lỗi',
  DRILL_FAILED: 'lần thử khôi phục gần nhất không đạt',
  DRILL_STALE: 'hơn 8 ngày chưa thử khôi phục',
  DISK_LOW: 'ổ đĩa máy chủ còn dưới 15%',
};

export interface DiskSpace {
  freeBytes: number;
  totalBytes: number;
}

/**
 * The health of the backup system: the facts (`facts`), the problems they mean (`backup-alerts.ts`) and the bell of
 * every active administrator when a problem appears, persists for a missing backup, or clears.
 */
@Injectable()
export class BackupHealthService {
  private readonly logger = new Logger(BackupHealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationEventService,
  ) {}

  private get db(): PrismaClient {
    return this.prisma as unknown as PrismaClient;
  }

  async disk(): Promise<DiskSpace | null> {
    try {
      const s = await statfs(readBackupConfig().dir);
      return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
    } catch {
      return null;
    }
  }

  async facts(now: Date = new Date()): Promise<BackupHealthInput> {
    const [first, last, lastFinished, lastDrill, lastPassed, disk] =
      await Promise.all([
        this.db.backupRun.findFirst({
          where: { status: 'SUCCEEDED' },
          orderBy: { startedAt: 'asc' },
          select: { startedAt: true },
        }),
        this.db.backupRun.findFirst({
          where: { status: 'SUCCEEDED' },
          orderBy: { startedAt: 'desc' },
          select: { startedAt: true },
        }),
        this.db.backupRun.findFirst({
          where: { status: { not: 'RUNNING' } },
          orderBy: { startedAt: 'desc' },
          select: { status: true },
        }),
        this.db.backupDrill.findFirst({
          where: { status: { not: 'RUNNING' } },
          orderBy: { startedAt: 'desc' },
          select: { status: true, finishedAt: true },
        }),
        this.db.backupDrill.findFirst({
          where: { status: 'PASSED' },
          orderBy: { startedAt: 'desc' },
          select: { finishedAt: true },
        }),
        this.disk(),
      ]);
    return {
      now,
      firstSucceededAt: first?.startedAt ?? null,
      lastSucceededAt: last?.startedAt ?? null,
      lastFinishedRunStatus:
        (lastFinished?.status as BackupHealthInput['lastFinishedRunStatus']) ??
        null,
      lastDrill: lastDrill
        ? { status: lastDrill.status, finishedAt: lastDrill.finishedAt }
        : null,
      lastPassedDrillAt: lastPassed?.finishedAt ?? null,
      diskFreeRatio:
        disk && disk.totalBytes > 0 ? disk.freeBytes / disk.totalBytes : null,
    };
  }

  async codes(now: Date = new Date()): Promise<BackupAlertCode[]> {
    return evaluateBackupHealth(await this.facts(now));
  }

  /** Evaluates and, when `decideNotice` says so, rings the administrators. Never throws: a check must not kill a run. */
  async check(now: Date = new Date()): Promise<BackupAlertCode[]> {
    try {
      const codes = await this.codes(now);
      const state = await this.db.backupAlertState.findUnique({
        where: { id: STATE_ID },
      });
      const notice = decideNotice(
        state?.codes ?? [],
        codes,
        state?.lastNotifiedAt ?? null,
        now,
      );
      // A notice nobody received is not told: the state stays as it was, and the next check tries again.
      const told = notice
        ? await this.tell(notice.kind === 'RECOVERED' ? null : codes)
        : false;
      if (!notice || told) {
        await this.db.backupAlertState.upsert({
          where: { id: STATE_ID },
          create: { id: STATE_ID, codes, lastNotifiedAt: notice ? now : null },
          update: { codes, ...(notice ? { lastNotifiedAt: now } : {}) },
        });
      }
      return codes;
    } catch (error) {
      this.logger.error('Backup health check failed', error);
      return [];
    }
  }

  /** Rings everybody active who holds `manage:Backup`; answers whether at least one of them received it. */
  private async tell(codes: BackupAlertCode[] | null): Promise<boolean> {
    // Whoever may act on backups (`manage:Backup`, administrators), as permissions by team say when enforced.
    const admins = await this.db.user.findMany({
      where: { isActive: true, ...userHoldingPermission('manage', 'Backup') },
      select: { id: true },
    });
    const title = codes
      ? 'Sao lưu dữ liệu cần kiểm tra'
      : 'Sao lưu dữ liệu đã bình thường lại';
    const message = codes
      ? `Hệ thống sao lưu: ${codes.map((c) => CODE_TEXT[c]).join('; ')}.`
      : 'Các cảnh báo sao lưu trước đó đã hết.';
    let delivered = 0;
    for (const admin of admins) {
      try {
        const written = await this.notifications.deliverInApp({
          toUserId: admin.id,
          type: NotificationType.SYSTEM,
          title,
          message,
          link: BACKUP_SCREEN_LINK,
          metadata: { codes: codes ?? [] },
        });
        if (written) {
          delivered += 1;
          this.notifications.ringBell(admin.id);
        }
      } catch (error) {
        this.logger.error(`Backup alert to ${admin.id} failed`, error);
      }
    }
    if (delivered === 0)
      this.logger.error(
        `Backup alert reached nobody (${admins.length} administrators)`,
      );
    return delivered > 0;
  }
}
