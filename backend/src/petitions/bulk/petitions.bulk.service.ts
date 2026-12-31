import { homNayVN } from '../../common/utils/thoi-gian-vn.util';
import { CaseChildAccessService } from '../../case-child-access/case-child-access.service';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { noiVaoWhere } from '../../common/tim-kiem/dieu-kien';
import type { Response } from 'express';
import * as ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import type { DataScope } from '../../auth/services/unit-scope.service';
import {
  buildPetitionScopeFilter,
  recordReadable,
} from '../../common/utils/scope-filter.util';
import { PETITION_SCOPE_SELECT } from '../../common/utils/precise-scope';
import {
  mayAssignPetition,
  mayDeletePetition,
  type PetitionInHand,
} from '../petition-rights';
import { orConflict, takeWriteLocks } from '../write-locks';
import { BcaExcelHelper } from '../../common/bca-excel.helper';
import { PETITION_STATUS_LABEL } from '../../common/constants/status-labels.constants';
import { runBulk } from '../../common/bulk/run-bulk';
import type { BulkResult, BulkSkippedItem } from '../../common/bulk/run-bulk';

export interface BulkAssignPetitionsInput {
  ids: string[];
  assignedToId: string;
  reason?: string;
  idempotencyKey?: string;
  actorId: string;
  dataScope: DataScope | null | undefined;
  meta?: { ipAddress?: string; userAgent?: string };
}

export interface BulkDeletePetitionsInput {
  ids: string[];
  reason: string;
  actorId: string;
  idempotencyKey?: string;
  dataScope: DataScope | null | undefined;
  meta?: { ipAddress?: string; userAgent?: string };
}

export interface BulkRestorePetitionsInput {
  ids: string[];
  reason: string;
  actorId: string;
  idempotencyKey?: string;
  meta?: { ipAddress?: string; userAgent?: string };
}

export interface BulkExportPetitionsInput {
  ids: string[];
  dataScope: DataScope | null | undefined;
  res: Response;
  actorId: string;
  meta?: { ipAddress?: string; userAgent?: string };
}

/** A batch with a petition the person may not delete: refused as a whole, `details` lists those (BR-06). WIRE FORMAT. */
export const BULK_DELETE_FORBIDDEN = 'PETITION_BULK_DELETE_FORBIDDEN';

const CONCURRENT_PREFIX = '__CONCURRENT_MODIFICATION__:';
class ConcurrentModificationError extends Error {
  constructor(id: string) {
    super(`${CONCURRENT_PREFIX}${id}`);
  }
}

/**
 * v0.48 PR1 B5 — Petitions bulk service (bulkAssign + bulkExport).
 * Note: Existing batch endpoint POST /petitions/export-document-batch (v0.47 PR3)
 * handles Word docs ZIP. This module adds xlsx export + assign.
 */
@Injectable()
export class PetitionsBulkService {
  private readonly logger = new Logger(PetitionsBulkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly caseBoundary: CaseChildAccessService,
  ) {}

  async bulkAssign(
    input: BulkAssignPetitionsInput,
  ): Promise<BulkResult<{ petitionId: string }>> {
    const user = await this.prisma.user.findFirst({
      where: { id: input.assignedToId, isActive: true },
    });
    if (!user) {
      throw new BadRequestException(
        'Người được phân công không tồn tại hoặc đã ngừng hoạt động',
      );
    }

    const { bulkOperationId } = await this.audit.logBulkHeader({
      actorId: input.actorId,
      resource: 'Petition',
      action: 'BULK_ASSIGN',
      idempotencyKey: input.idempotencyKey,
    });

    const result = await runBulk<
      { petitionId: string },
      Prisma.TransactionClient
    >({
      ids: input.ids,
      prisma: this.prisma as unknown as {
        $transaction: <R>(
          cb: (tx: Prisma.TransactionClient) => Promise<R>,
        ) => Promise<R>;
      },
      preflight: async (ids) => {
        // Petition-specific scope filter (enteredById/assignedTeamId/assignedToId).
        // `buildScopeFilter` chung dùng `investigatorId` predicate cho Case/Incident —
        // Petition KHÔNG có field này → Prisma reject. Codex post-deploy P2 fix.
        const inScope = await this.prisma.petition.findMany({
          where: {
            id: { in: ids },
            deletedAt: null,
            ...buildPetitionScopeFilter(input.dataScope, 'assign'),
          },
          select: { id: true },
        });
        const inScopeSet = new Set(inScope.map((p) => p.id));
        const skipped: BulkSkippedItem[] = ids
          .filter((id) => !inScopeSet.has(id))
          .map((id) => ({ id, reason: 'PERMISSION' as const }));
        return { validIds: ids.filter((id) => inScopeSet.has(id)), skipped };
      },
      executeOne: async (id, tx) => {
        await this.lockStill(tx, id, input.actorId, (row) =>
          mayAssignPetition(row, input.dataScope),
        );
        try {
          await tx.petition.update({
            where: { id },
            data: { assignedToId: input.assignedToId },
          });
        } catch (e) {
          if ((e as { code?: string })?.code === 'P2025') {
            throw new ConcurrentModificationError(id);
          }
          throw e;
        }
        await this.audit.logBulkItem(
          {
            bulkOperationId,
            userId: input.actorId,
            action: 'PETITION_ASSIGNED',
            subject: 'Petition',
            subjectId: id,
            metadata: { toUserId: input.assignedToId, reason: input.reason },
            ipAddress: input.meta?.ipAddress,
            userAgent: input.meta?.userAgent,
          },
          tx,
        );
        return { petitionId: id };
      },
    });

    const reclassified: BulkResult<{ petitionId: string }> = {
      succeeded: result.succeeded,
      skipped: [
        ...result.skipped,
        ...result.failed
          .filter((f) => f.error.startsWith(CONCURRENT_PREFIX))
          .map<BulkSkippedItem>((f) => ({
            id: f.id,
            reason: 'CONCURRENT_MODIFICATION',
            message: 'Đơn thư đã được chỉnh sửa bởi người khác',
          })),
      ],
      failed: result.failed.filter(
        (f) => !f.error.startsWith(CONCURRENT_PREFIX),
      ),
    };

    await this.audit.completeBulk(bulkOperationId, {
      succeeded: reclassified.succeeded.length,
      skipped: reclassified.skipped.length,
      failed: reclassified.failed.length,
    });

    return reclassified;
  }

  /** Locks one petition of a batch; a petition that is gone, or changed hands since the batch was checked, is skipped. */
  private async lockStill(
    tx: Prisma.TransactionClient,
    id: string,
    actorId: string,
    allowed: (row: PetitionInHand) => boolean,
  ): Promise<void> {
    await takeWriteLocks(tx, { actorId, petitionIds: [id] });
    const row = await tx.petition.findFirst({
      where: { id, deletedAt: null },
      select: PETITION_SCOPE_SELECT,
    });
    if (!row || !allowed(row)) throw new ConcurrentModificationError(id);
  }

  async bulkExport(input: BulkExportPetitionsInput): Promise<void> {
    if (input.ids.length === 0) {
      throw new BadRequestException('Cần ít nhất 1 đơn thư để xuất Excel');
    }
    if (input.ids.length > 1000) {
      throw new BadRequestException('Tối đa 1000 đơn thư mỗi lần xuất');
    }

    await this.audit.log({
      userId: input.actorId,
      action: 'PETITION_BULK_EXPORTED',
      subject: 'Petition',
      metadata: { idsRequested: input.ids.length, format: 'xlsx' },
      ipAddress: input.meta?.ipAddress,
      userAgent: input.meta?.userAgent,
    });

    const where: Prisma.PetitionWhereInput = {
      id: { in: input.ids },
      deletedAt: null,
    };
    // Codex post-deploy P2: dùng petition-specific scope filter cho bulk-export
    // (buildScopeFilter chung sẽ inject investigatorId predicate không hợp lệ).
    const scopeFilter = buildPetitionScopeFilter(input.dataScope);
    if (scopeFilter) {
      noiVaoWhere(where as Record<string, unknown>, [
        scopeFilter as Prisma.PetitionWhereInput,
      ]);
    }

    const records = await this.prisma.petition.findMany({
      where,
      orderBy: { receivedDate: 'desc' },
      select: {
        id: true,
        stt: true,
        senderName: true,
        petitionType: true,
        status: true,
        receivedDate: true,
        unit: true,
        assignedTo: { select: { firstName: true, lastName: true } },
      },
    });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Đơn thư');
    const COL_COUNT = 8;
    const HEADERS = [
      'STT',
      'Số đơn',
      'Người gửi',
      'Loại đơn',
      'Đơn vị',
      'Người phụ trách',
      'Ngày nhận',
      'Trạng thái',
    ];
    const WIDTHS = [6, 18, 25, 20, 18, 22, 14, 20];

    BcaExcelHelper.addHeader(
      sheet,
      COL_COUNT,
      'DANH SÁCH ĐƠN THƯ ĐÃ CHỌN',
      `Xuất theo lựa chọn (${records.length} bản ghi)`,
    );
    BcaExcelHelper.addColumnHeaders(sheet.getRow(7), HEADERS, WIDTHS);

    records.forEach((rec, idx) => {
      const assignedToName = rec.assignedTo
        ? `${rec.assignedTo.firstName ?? ''} ${rec.assignedTo.lastName ?? ''}`.trim()
        : '';
      const dataRow = sheet.addRow([
        idx + 1,
        rec.stt ?? rec.id,
        rec.senderName ?? '',
        rec.petitionType ?? '',
        rec.unit ?? '',
        assignedToName,
        rec.receivedDate ? rec.receivedDate.toLocaleDateString('vi-VN') : '',
        PETITION_STATUS_LABEL[rec.status] ?? rec.status ?? '',
      ]);
      BcaExcelHelper.styleDataRow(dataRow, idx % 2 === 1, COL_COUNT);
    });

    const lastDataRow = sheet.lastRow?.number ?? 7;
    BcaExcelHelper.addFooter(sheet, lastDataRow + 2, COL_COUNT);
    BcaExcelHelper.setPrintSetup(sheet);

    const filename = `DonThu_DaChon_${homNayVN()}.xlsx`;
    input.res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    input.res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );

    try {
      await workbook.xlsx.write(input.res);
    } catch (err) {
      if (!input.res.headersSent) {
        input.res.status(500).json({ error: 'Bulk export failed' });
      } else {
        input.res.destroy();
      }
      throw err;
    }
    input.res.end();
  }

  async bulkDelete(
    input: BulkDeletePetitionsInput,
  ): Promise<BulkResult<{ petitionId: string }>> {
    if (input.ids.length === 0)
      throw new BadRequestException('Cần ít nhất 1 đơn thư để xóa');
    if (input.ids.length > 100)
      throw new BadRequestException('Tối đa 100 đơn thư mỗi đợt');

    // Refused before anything is on record; asked again below, on the locked petitions.
    await this.deletable(this.prisma, input);

    const { bulkOperationId } = await this.audit.logBulkHeader({
      actorId: input.actorId,
      resource: 'Petition',
      action: 'BULK_DELETE',
      idempotencyKey: input.idempotencyKey,
    });

    try {
      return await orConflict(
        'Có đơn thư vừa được người khác thay đổi. Chưa đơn nào bị xoá, vui lòng tải lại trang và thử lại.',
        () =>
          this.prisma.$transaction(
            (tx) => this.deleteBatch(tx, bulkOperationId, input),
            {
              isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
              // Up to 100 petitions in one go; the default of 5 s is meant for one.
              timeout: 60_000,
            },
          ),
      );
    } catch (error) {
      // Rolled back: the outcome of a batch that went through is written inside it.
      await this.recordFailure(bulkOperationId, input.ids.length);
      throw error;
    }
  }

  /** The whole batch and the record of its outcome, in one transaction: deleted and on record as such, or neither. */
  private async deleteBatch(
    tx: Prisma.TransactionClient,
    bulkOperationId: string,
    input: BulkDeletePetitionsInput,
  ): Promise<BulkResult<{ petitionId: string }>> {
    await takeWriteLocks(tx, {
      actorId: input.actorId,
      asBoundary: true,
      petitionIds: input.ids,
    });
    const rows = await this.deletable(tx, input);
    const kept: typeof rows = [];
    for (const row of rows)
      try {
        await this.deleteOne(tx, row.id, bulkOperationId, input);
      } catch (error) {
        // A rule keeps this petition (its case is governed, on hold...): look at the rest, then refuse them all.
        if (!(error instanceof HttpException)) throw error;
        kept.push(row);
      }
    if (kept.length > 0) throw this.refusal(kept, input.dataScope);

    const gone = new Set(rows.map((row) => row.id));
    const result: BulkResult<{ petitionId: string }> = {
      succeeded: rows.map(({ id }) => ({ id, data: { petitionId: id } })),
      skipped: input.ids
        .filter((id) => !gone.has(id))
        .map((id) => ({ id, reason: 'NOT_FOUND' as const })),
      failed: [],
    };
    await this.audit.completeBulk(
      bulkOperationId,
      {
        succeeded: result.succeeded.length,
        skipped: result.skipped.length,
        failed: 0,
      },
      tx,
    );
    return result;
  }

  /** What the person is told is why the batch failed, also when this record cannot be written: that goes to the log. */
  private async recordFailure(
    bulkOperationId: string,
    failed: number,
  ): Promise<void> {
    try {
      await this.audit.completeBulk(bulkOperationId, {
        succeeded: 0,
        skipped: 0,
        failed,
        status: 'FAILED',
      });
    } catch (error) {
      this.logger.error(
        `Bulk operation ${bulkOperationId} rolled back, and its record could not be closed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** The petitions of the batch that exist; throws when the person may not delete one of them (SPEC BR-06). */
  private async deletable(
    database: Prisma.TransactionClient,
    input: Pick<BulkDeletePetitionsInput, 'ids' | 'dataScope'>,
  ) {
    const rows = await database.petition.findMany({
      where: { id: { in: input.ids }, deletedAt: null },
      select: { id: true, stt: true, ...PETITION_SCOPE_SELECT },
    });
    const forbidden = rows.filter(
      (p) => !mayDeletePetition(p, input.dataScope),
    );
    if (forbidden.length > 0) throw this.refusal(forbidden, input.dataScope);
    return rows;
  }

  private refusal(
    petitions: (PetitionInHand & {
      id: string;
      stt: string;
    })[],
    scope: DataScope | null | undefined,
  ): ForbiddenException {
    return new ForbiddenException({
      code: BULK_DELETE_FORBIDDEN,
      message: BULK_DELETE_FORBIDDEN,
      // The number only of a petition the person may read: an id somebody guessed says nothing more.
      details: petitions.map((p) => ({
        id: p.id,
        stt: recordReadable('Petition', p, scope) ? p.stt : null,
      })),
    });
  }

  private deleteOne(
    tx: Prisma.TransactionClient,
    id: string,
    bulkOperationId: string,
    input: BulkDeletePetitionsInput,
  ): Promise<void> {
    return this.caseBoundary.sourceDeletion(
      'Petition',
      id,
      input.actorId,
      async (scoped) => {
        await scoped.petition.update({
          where: { id, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        await this.audit.logBulkItem(
          {
            bulkOperationId,
            userId: input.actorId,
            action: 'PETITION_DELETED',
            subject: 'Petition',
            subjectId: id,
            metadata: { reason: input.reason },
            ipAddress: input.meta?.ipAddress,
            userAgent: input.meta?.userAgent,
          },
          scoped,
        );
      },
      tx,
    );
  }

  async bulkRestore(
    input: BulkRestorePetitionsInput,
  ): Promise<BulkResult<{ petitionId: string }>> {
    if (input.ids.length === 0)
      throw new BadRequestException('Cần ít nhất 1 đơn thư để khôi phục');
    if (input.ids.length > 100)
      throw new BadRequestException('Tối đa 100 đơn thư mỗi đợt');

    const { bulkOperationId } = await this.audit.logBulkHeader({
      actorId: input.actorId,
      resource: 'Petition',
      action: 'BULK_RESTORE',
      idempotencyKey: input.idempotencyKey,
    });

    const result = await runBulk<
      { petitionId: string },
      Prisma.TransactionClient
    >({
      ids: input.ids,
      prisma: this.prisma as unknown as {
        $transaction: <R>(
          cb: (tx: Prisma.TransactionClient) => Promise<R>,
        ) => Promise<R>;
      },
      preflight: async (ids) => {
        const deleted = await this.prisma.petition.findMany({
          where: { id: { in: ids }, deletedAt: { not: null } },
          select: { id: true },
        });
        const deletedSet = new Set(deleted.map((p) => p.id));
        const skipped: BulkSkippedItem[] = ids
          .filter((id) => !deletedSet.has(id))
          .map((id) => ({
            id,
            reason: 'NOT_FOUND' as const,
            message: 'Đơn thư không tồn tại hoặc chưa bị xóa',
          }));
        return { validIds: ids.filter((id) => deletedSet.has(id)), skipped };
      },
      executeOne: async (id, tx) => {
        try {
          await tx.petition.update({
            where: { id, deletedAt: { not: null } },
            data: { deletedAt: null },
          });
        } catch (e) {
          if ((e as { code?: string })?.code === 'P2025')
            throw new ConcurrentModificationError(id);
          throw e;
        }
        await this.audit.logBulkItem(
          {
            bulkOperationId,
            userId: input.actorId,
            action: 'PETITION_RESTORED',
            subject: 'Petition',
            subjectId: id,
            metadata: { reason: input.reason },
            ipAddress: input.meta?.ipAddress,
            userAgent: input.meta?.userAgent,
          },
          tx,
        );
        return { petitionId: id };
      },
    });

    const reclassified: BulkResult<{ petitionId: string }> = {
      succeeded: result.succeeded,
      skipped: [
        ...result.skipped,
        ...result.failed
          .filter((f) => f.error.startsWith(CONCURRENT_PREFIX))
          .map<BulkSkippedItem>((f) => ({
            id: f.id,
            reason: 'CONCURRENT_MODIFICATION',
            message: 'Đơn thư đã được khôi phục bởi người khác',
          })),
      ],
      failed: result.failed.filter(
        (f) => !f.error.startsWith(CONCURRENT_PREFIX),
      ),
    };
    await this.audit.completeBulk(bulkOperationId, {
      succeeded: reclassified.succeeded.length,
      skipped: reclassified.skipped.length,
      failed: reclassified.failed.length,
    });
    return reclassified;
  }
}
