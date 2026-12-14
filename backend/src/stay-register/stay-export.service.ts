import { Injectable } from '@nestjs/common';
import {
  StayEntryStatus,
  StayLimitationMode,
  StayRegisterKind,
  type Prisma,
} from '@prisma/client';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  actionConditions,
  conditionsFilter,
} from '../common/utils/scope-filter.util';
import { ngayVN } from '../common/xuat-danh-sach/dinh-dang';
import {
  TRAN_XUAT_DANH_SACH,
  chonCotXuat,
  xuatDanhSachExcel,
  type SheetLienQuan,
} from '../common/xuat-danh-sach/xuat-danh-sach';
import { tachCotXuat } from '../common/xuat-danh-sach/cot-xuat.dto';
import { PrismaService } from '../prisma/prisma.service';
import {
  alertLevelOf,
  todayInVietnam,
  type AlertThresholds,
} from './alert-level';
import {
  LIST_ROW_SELECT,
  registerSubjectOf,
  StayEntryQueryService,
  type StayListQuery,
} from './stay-entry-query.service';
import { STAY_AUDIT } from './stay-register.codes';
import type { StayActor } from './stay-register.service';
import { readStaySettings } from './stay-settings';
import { exportColumnsOf, type StayExportRow } from './xuat-danh-sach-so';
import {
  accusedRowsOf,
  COT_BI_CAN,
  COT_RA_SOAT,
  FULL_ENTRY_SELECT,
  KHAI_COT_XUAT_SO_DAY_DU,
  reviewRowsOf,
  type StayFullRow,
} from './xuat-day-du-so';

/** The sort of file asked for, as the audit line names it. */
export type StayExportKind = 'list' | 'full';

const REGISTER_TITLE: Record<StayRegisterKind, string> = {
  [StayRegisterKind.SUSPENSION]: 'SỔ TẠM ĐÌNH CHỈ',
  [StayRegisterKind.DISCONTINUATION]: 'SỔ ĐÌNH CHỈ',
};
const REGISTER_FILE: Record<StayRegisterKind, string> = {
  [StayRegisterKind.SUSPENSION]: 'so-tam-dinh-chi',
  [StayRegisterKind.DISCONTINUATION]: 'so-dinh-chi',
};
const RECORD_KIND_TITLE = { INCIDENT: 'VỤ VIỆC', CASE: 'VỤ ÁN' } as const;
const RECORD_KIND_SHEET = { INCIDENT: 'Vụ việc', CASE: 'Vụ án' } as const;

/**
 * The Excel exports of the two stay registers (SPEC AC-08, AC-75, BR-18, BR-24). Both read the rows THE list reads:
 * `StayEntryQueryService.exportPlan` gives the condition and the order of the list as it is filtered now, the read policy
 * of the registers and the filters and search tags ANDed to it, so an entry the person may not see is not in the file
 * whatever the filters say (AC-75). The case's field policy blanks what the reader may not read, hidden cells being the
 * word the screen shows. Each export writes one audit line: who, when, which register, how many rows (metadata only).
 */
@Injectable()
export class StayExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queries: StayEntryQueryService,
    private readonly audit: AuditService,
  ) {}

  /**
   * "Danh sách": the columns the person has on the screen (`columns` are their keys, in their order; none: every column
   * of the register and kind), the rows of the list under its filters, its search and its order, every page.
   */
  async exportList(
    actor: StayActor,
    query: StayListQuery,
    columns: string | undefined,
    res: Response,
    now: Date = new Date(),
  ): Promise<number> {
    const chosen = chonCotXuat(
      exportColumnsOf(query.register, query.recordKind),
      tachCotXuat(columns),
    );
    const plan = await this.queries.exportPlan({ id: actor.id }, query, now);
    // BR-24: the line first. A file that left the server with no line behind it is an export nobody can account for.
    await this.recordBefore(actor, query, 'list', () => plan.count());
    let thresholds: Promise<AlertThresholds> | undefined;
    const today = todayInVietnam(now);
    const rows = async (ids: string[]): Promise<StayExportRow[]> => {
      const found = await this.prisma.stayEntry.findMany({
        where: { AND: [plan.where, { id: { in: ids } }] },
        select: LIST_ROW_SELECT,
      });
      const mask = await plan.maskOf(found.map((row) => row.caseId));
      return Promise.all(
        found.map(async (row) => {
          const runs =
            row.register === StayRegisterKind.SUSPENSION &&
            row.status === StayEntryStatus.ACTIVE &&
            row.limitationMode !== StayLimitationMode.NOT_APPLICABLE &&
            row.limitationEndsOn !== null;
          thresholds ??= readStaySettings(this.prisma).then(
            (read) => read.alertThresholds,
          );
          const alert = runs
            ? alertLevelOf(row.limitationEndsOn!, today, await thresholds)
            : null;
          return {
            ...mask.apply(row),
            maskedCells: mask.hiddenCells(row.caseId),
            alert: mask.hides(row.caseId, 'limitationEndsOn') ? null : alert,
          };
        }),
      );
    };
    const written = await xuatDanhSachExcel<StayExportRow>({
      res,
      ...this.fileOf(query, 'danh-sach', now),
      cot: chosen,
      demTong: () => plan.count(),
      layIdTheoThuTu: (max) => plan.orderedIds(max),
      layDong: rows,
    });
    return written;
  }

  /**
   * "Đầy đủ": every field of the entries, their accused and their review rows, for who holds `exportFull` of the
   * register and only the entries that permission reaches (its reach is its own, as far as it is granted).
   */
  async exportFull(
    actor: StayActor,
    scope: DataScope | null,
    query: StayListQuery,
    res: Response,
    now: Date = new Date(),
  ): Promise<number> {
    const reach = conditionsFilter(
      actionConditions(scope, registerSubjectOf(query.register), 'exportFull'),
    ) as Prisma.StayEntryWhereInput | null;
    const plan = await this.queries.exportPlan(
      { id: actor.id },
      query,
      now,
      reach ?? {},
    );
    await this.recordBefore(actor, query, 'full', () => plan.count());
    const sheets: SheetLienQuan<StayFullRow>[] = [
      {
        ten: 'Bị can',
        cot: COT_BI_CAN,
        demDong: (ids) =>
          this.prisma.stayEntryAccused.count({
            where: { entryId: { in: ids } },
          }),
        layDong: accusedRowsOf,
      },
      {
        ten: 'Rà soát',
        cot: COT_RA_SOAT,
        demDong: (ids) =>
          this.prisma.stayEntryReview.count({
            where: { entryId: { in: ids } },
          }),
        layDong: reviewRowsOf,
      },
    ];
    const written = await xuatDanhSachExcel<StayFullRow>({
      res,
      ...this.fileOf(query, 'day-du', now),
      cot: KHAI_COT_XUAT_SO_DAY_DU,
      sheetLienQuan: sheets,
      demTong: () => plan.count(),
      layIdTheoThuTu: (max) => plan.orderedIds(max),
      layDong: async (ids) => {
        const found = await this.prisma.stayEntry.findMany({
          where: { AND: [plan.where, { id: { in: ids } }] },
          select: FULL_ENTRY_SELECT,
        });
        const mask = await plan.maskOf(found.map((row) => row.caseId));
        return found.map((row) => ({
          ...mask.apply(row),
          maskedCells: mask.hiddenCells(row.caseId),
        }));
      },
    });
    return written;
  }

  private fileOf(query: StayListQuery, kind: string, now: Date) {
    const title = `${REGISTER_TITLE[query.register]} - ${RECORD_KIND_TITLE[query.recordKind]}`;
    return {
      tenTep: `${REGISTER_FILE[query.register]}-${query.recordKind === 'CASE' ? 'vu-an' : 'vu-viec'}-${kind}-${now.toISOString().slice(0, 10)}.xlsx`,
      tenSheet: RECORD_KIND_SHEET[query.recordKind],
      tieuDe: title,
      phuDe: `Xuất ngày ${ngayVN(now)}`,
    };
  }

  /**
   * The audit line, written BEFORE the file leaves the server. An export that will be refused (nothing to write, over
   * the cap) leaves no line: the line says what was delivered.
   */
  private async recordBefore(
    actor: StayActor,
    query: StayListQuery,
    kind: StayExportKind,
    count: () => Promise<number>,
  ): Promise<void> {
    const rows = await count();
    if (rows > 0 && rows <= TRAN_XUAT_DANH_SACH)
      await this.record(actor, query, kind, rows);
  }

  /** The audit line of an export (BR-24): metadata only, never the filters nor a value of the register. */
  private record(
    actor: StayActor,
    query: StayListQuery,
    kind: StayExportKind,
    rows: number,
  ) {
    return this.audit.log({
      userId: actor.id,
      action: STAY_AUDIT.ENTRIES_EXPORTED,
      subject: registerSubjectOf(query.register),
      metadata: {
        register: query.register,
        recordKind: query.recordKind,
        kind,
        format: 'xlsx',
        rows,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }
}
