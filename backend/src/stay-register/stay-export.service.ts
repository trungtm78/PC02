import { homNayVN } from '../common/utils/thoi-gian-vn.util';
import { BadRequestException, Injectable } from '@nestjs/common';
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
  buildRegisterLayoutFile,
  LAYOUT_ENTRY_SELECT,
  layoutRowCount,
  limitationRanOut,
  type LayoutEntry,
} from './stay-import/register-layout-export';
import { STAY_IMPORT_MAX_ROWS } from './stay-import/stay-import.codes';
import {
  STAY_IMPORT_SHEETS,
  withoutLimitationClaim,
} from './stay-import/sheet-layout';
import { XLSX_CONTENT_TYPE } from './stay-import/template';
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
import { divergentIds, stayRowReader } from './stay-list-rows';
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
export type StayExportKind = 'list' | 'full' | 'layout';

const REGISTER_TITLE: Record<StayRegisterKind, string> = {
  [StayRegisterKind.SUSPENSION]: 'SỔ TẠM ĐÌNH CHỈ',
  [StayRegisterKind.DISCONTINUATION]: 'SỔ ĐÌNH CHỈ',
};
const REGISTER_FILE: Record<StayRegisterKind, string> = {
  [StayRegisterKind.SUSPENSION]: 'so-tam-dinh-chi',
  [StayRegisterKind.DISCONTINUATION]: 'so-dinh-chi',
};
/** Entries read per query when the layout file is gathered. */
const LAYOUT_LOT = 500;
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
        // "Lệch với hồ sơ gốc" is judged on the record now, as the list does: the stored column is never written.
        const diverged = await divergentIds(
          found,
          stayRowReader(this.prisma, () => Promise.resolve(false)),
        );
        return found.map((row) => ({
          ...mask.apply({ ...row, divergesFromRecord: diverged.has(row.id) }),
          maskedCells: mask.hiddenCells(row.caseId),
        }));
      },
    });
    return written;
  }

  /**
   * "Theo mẫu sổ": the rows of the list laid out as the import sheet of the register and kind (SPEC AC-08), so the file
   * can be imported again. The same rows as the list (the policy, the filters, the order), the hidden cells blank. The
   * file is built in memory and holds at most {@link STAY_IMPORT_MAX_ROWS} data rows, the most one import takes: a larger
   * one is refused (400) before a byte is sent, asking for a narrower filter.
   */
  async exportLayout(
    actor: StayActor,
    query: StayListQuery,
    res: Response,
    now: Date = new Date(),
  ): Promise<number> {
    const sheet = STAY_IMPORT_SHEETS.find(
      (s) => s.register === query.register && s.recordKind === query.recordKind,
    );
    if (sheet === undefined)
      throw new BadRequestException(
        'Sổ này không có mẫu theo loại hồ sơ đã chọn.',
      );
    const plan = await this.queries.exportPlan({ id: actor.id }, query, now);
    const total = await plan.count();
    if (total === 0)
      throw new BadRequestException(
        'Không có dữ liệu nào khớp bộ lọc để xuất.',
      );
    const tooMany = () =>
      new BadRequestException(
        `Kết quả vượt ${STAY_IMPORT_MAX_ROWS.toLocaleString('vi-VN')} dòng, tệp theo mẫu sổ không nhập lại được — thu hẹp bộ lọc rồi xuất lại.`,
      );
    if (total > STAY_IMPORT_MAX_ROWS) throw tooMany();
    const ids = await plan.orderedIds(STAY_IMPORT_MAX_ROWS + 1);
    const entries: LayoutEntry[] = [];
    // The title says "còn thời hiệu": only of a file whose every row the reader can see is within it.
    let allWithinLimitation = true;
    const today = todayInVietnam(now);
    for (let from = 0; from < ids.length; from += LAYOUT_LOT) {
      const lot = ids.slice(from, from + LAYOUT_LOT);
      const found = await this.prisma.stayEntry.findMany({
        where: { AND: [plan.where, { id: { in: lot } }] },
        select: LAYOUT_ENTRY_SELECT,
      });
      const mask = await plan.maskOf(found.map((row) => row.caseId));
      allWithinLimitation &&= found.every(
        (row) =>
          !mask.hides(row.caseId, 'limitationEndsOn') &&
          !limitationRanOut(row, today),
      );
      const byId = new Map(found.map((row) => [row.id, mask.apply(row)]));
      for (const id of lot) {
        const row = byId.get(id);
        if (row !== undefined) entries.push(row);
      }
    }
    if (layoutRowCount(sheet, entries) > STAY_IMPORT_MAX_ROWS) throw tooMany();
    // BR-24: the line first, and only for a file that will leave.
    await this.record(actor, query, 'layout', entries.length);
    const file = await buildRegisterLayoutFile(
      allWithinLimitation ? sheet : withoutLimitationClaim(sheet),
      entries,
    );
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(this.fileOf(query, 'theo-mau-so', now).tenTep)}`,
    );
    res.end(file);
    return entries.length;
  }

  private fileOf(query: StayListQuery, kind: string, now: Date) {
    const title = `${REGISTER_TITLE[query.register]} - ${RECORD_KIND_TITLE[query.recordKind]}`;
    return {
      tenTep: `${REGISTER_FILE[query.register]}-${query.recordKind === 'CASE' ? 'vu-an' : 'vu-viec'}-${kind}-${homNayVN(now)}.xlsx`,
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
