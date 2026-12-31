import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { apDungKyVaoWhere, type KyDaGiai } from '../common/utils/thong-ke-ky.util';
import { overdueWhere } from '../common/utils/qua-han.util';
import { awaitingReport } from '../petitions/awaiting-report';
import { MANAGEMENT_VIEW } from '../incidents/incidents.constants';
import { CaseGraphAccessService } from '../reports/graph-access/case-graph-access.service';
import { ReportsService } from '../reports/reports.service';
import { CaseStatus, CaseType, SubjectType } from '@prisma/client';
import {
  buildScopeFilter,
  buildPetitionScopeFilter,
} from '../common/utils/scope-filter.util';
import type { DataScope } from '../auth/services/unit-scope.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly reports: ReportsService,
    private readonly graph: CaseGraphAccessService,
  ) {}

  /** The rows of the overdue screen for this person: the same count, reach and actor as `GET /reports/overdue`. */
  private overdueRecords(scope: DataScope | null, actorId: string): Promise<number> {
    return this.graph.run(actorId, () => this.reports.countOverdue(scope));
  }

  /**
   * Điều kiện ngày của kỳ thống kê — CÙNG hàm và CÙNG cột (`ngayDeXuat`) với ba danh sách. Bản riêng cũ lọc đơn thư theo
   * `receivedDate` và cắt mất ngày cuối kỳ, nên số trên menu lệch số của danh sách.
   */
  private dieuKienKy(ky: KyDaGiai): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    apDungKyVaoWhere(where, ky, undefined, undefined, 'ngayDeXuat');
    return where;
  }

  /**
   * The totals and charts of the dashboard have always counted the whole organisation, whoever asks (a person with
   * a role's reach was shown the unit's figures). Under permissions by team a person may be limited to their own
   * records, or hold no permission on a subject at all: the figures then count only what that person can open, or
   * a count would tell them what the lists will not show. Nothing enforced (no precise scope): as before.
   */
  private withinEnforcedReach(scope: DataScope | null): Record<'cases' | 'incidents' | 'petitions', Record<string, unknown>> {
    if (!scope?.precise) return { cases: {}, incidents: {}, petitions: {} };
    const and = (filter: Record<string, unknown> | null) => (filter ? { AND: [filter] } : {});
    return {
      cases: and(buildScopeFilter(scope, 'read', 'Case')),
      incidents: and(buildScopeFilter(scope, 'read', 'Incident')),
      petitions: and(buildPetitionScopeFilter(scope)),
    };
  }

  /** What waits for a report of the person's units (QR-16), the rows of the list's filter; `null` = the question does not apply. */
  private async awaitingReportCount(scope: DataScope | null): Promise<number | null> {
    if (!scope?.precise) return null;
    const waiting = await awaitingReport(this.prisma, scope);
    return this.prisma.petition.count({ where: { deletedAt: null, ...waiting, ...this.withinEnforcedReach(scope).petitions } });
  }

  // GET /api/v1/dashboard/stats
  async getStats(scope: DataScope | null, actorId: string) {
    const now = new Date();
    const within = this.withinEnforcedReach(scope);

    const [
      totalCases,
      newCasesThisMonth,
      overdueCases,
      processedCases,
      totalIncidents,
      totalPetitions,
      overdueRecords,
      awaitingReportCount,
    ] = await Promise.all([
      // Tổng vụ án active (REGULAR only — v0.44: exclude UTDT)
      this.prisma.case.count({ where: { deletedAt: null, ...within.cases, caseType: CaseType.REGULAR } }),
      // Vụ án mới trong tháng này
      this.prisma.case.count({
        where: {
          deletedAt: null, ...within.cases,
          caseType: CaseType.REGULAR,
          createdAt: {
            gte: new Date(now.getFullYear(), now.getMonth(), 1),
          },
        },
      }),
      // Vụ án quá hạn
      this.prisma.case.count({ where: { ...overdueWhere('case', now), ...within.cases } }),
      // Vụ án đã xử lý (kết luận, lưu trữ, hoặc đình chỉ)
      this.prisma.case.count({
        where: {
          deletedAt: null, ...within.cases,
          caseType: CaseType.REGULAR,
          status: {
            in: [CaseStatus.DA_KET_LUAN, CaseStatus.DA_LUU_TRU, CaseStatus.DINH_CHI],
          },
        },
      }),
      // Tổng vụ việc
      this.prisma.incident.count({ where: { deletedAt: null, ...within.incidents } }),
      // Tổng đơn thư
      this.prisma.petition.count({ where: { deletedAt: null, ...within.petitions } }),
      this.overdueRecords(scope, actorId),
      this.awaitingReportCount(scope),
    ]);

    return {
      success: true,
      data: {
        totalCases,
        newCases: newCasesThisMonth,
        // Cases only (the mobile application shows it); `overdueRecords` is the three kinds, as the overdue screen lists.
        overdueCases,
        overdueRecords,
        processedCases,
        totalIncidents,
        totalPetitions,
        awaitingReport: awaitingReportCount,
      },
    };
  }

  // GET /api/v1/dashboard/charts
  async getCharts(scope: DataScope | null = null) {
    const now = new Date();
    const within = this.withinEnforcedReach(scope);
    const year = now.getFullYear();

    // Monthly trend: 12 months of the current year
    const monthlyTrend = await Promise.all(
      Array.from({ length: 12 }, async (_, i) => {
        const monthStart = new Date(year, i, 1);
        const monthEnd = new Date(year, i + 1, 0, 23, 59, 59, 999);
        const [cases, incidents, petitions] = await Promise.all([
          this.prisma.case.count({
            where: {
              deletedAt: null, ...within.cases,
              createdAt: { gte: monthStart, lte: monthEnd },
            },
          }),
          this.prisma.incident.count({
            where: {
              deletedAt: null, ...within.incidents,
              createdAt: { gte: monthStart, lte: monthEnd },
            },
          }),
          this.prisma.petition.count({
            where: {
              deletedAt: null, ...within.petitions,
              createdAt: { gte: monthStart, lte: monthEnd },
            },
          }),
        ]);
        return {
          month: `T${i + 1}`,
          cases,
          incidents,
          petitions,
        };
      }),
    );

    // Case status breakdown
    const caseStatusCounts = await this.prisma.case.groupBy({
      by: ['status'],
      where: { deletedAt: null, ...within.cases },
      _count: { id: true },
    });

    const STATUS_LABELS: Record<string, string> = {
      TIEP_NHAN: 'Tiếp nhận',
      DANG_XAC_MINH: 'Đang xác minh',
      DA_XAC_MINH: 'Đã xác minh',
      DANG_DIEU_TRA: 'Đang điều tra',
      TAM_DINH_CHI: 'Tạm đình chỉ',
      DINH_CHI: 'Đình chỉ',
      DA_KET_LUAN: 'Đã kết luận',
      DANG_TRUY_TO: 'Đang truy tố',
      DANG_XET_XU: 'Đang xét xử',
      DA_LUU_TRU: 'Đã lưu trữ',
    };

    const structure = caseStatusCounts.map((item) => ({
      name: STATUS_LABELS[item.status] ?? item.status,
      value: item._count.id,
    }));

    return {
      success: true,
      data: {
        trends: monthlyTrend,
        structure,
      },
    };
  }

  /**
   * Gộp điều kiện phạm vi vào một `where` đã dựng. `null` = quản trị → trả nguyên.
   *
   * Dùng `AND` chứ không trải phẳng: bộ lọc phạm vi là một khối `OR` (tổ mình HOẶC hồ sơ
   * mình nhập HOẶC chưa phân công); trải phẳng vào cùng cấp với `status.notIn` là `OR` ấy
   * nuốt luôn điều kiện trạng thái và huy hiệu đếm sai theo chiều NGƯỢC lại.
   */
  private gopPhamVi(
    where: Record<string, unknown>,
    loc: Record<string, unknown> | null,
  ): Record<string, unknown> {
    if (!loc) return where;
    // NỐI vào `AND` sẵn có thay vì gán đè: người sau thêm một `AND` vào `where` gốc
    // mà gán đè thì điều kiện phạm vi im lặng thay chỗ điều kiện của họ.
    const daCo = Array.isArray(where.AND) ? (where.AND as unknown[]) : [];
    return { ...where, AND: [...daCo, loc] };
  }

  // GET /api/v1/dashboard/badge-counts
  /**
   * A number beside a menu entry is the total of the list the entry opens, for this person. The petitions and the
   * incidents used to leave out one or two of their finished statuses, so the menu and the list disagreed for everybody
   * and the number led to no list.
   */
  async getBadgeCounts(scope: DataScope | null, actorId: string) {
    // Kỳ thống kê áp cho CẢ badge menu, đúng như thẻ số và danh sách — nếu không thì menu
    // nói 46.660 trong khi trang danh sách nói vài trăm, hai con số cho cùng một thứ.
    const ky = await this.settings.getKyThongKe();
    const kyTiepNhan = this.dieuKienKy(ky);

    // Phạm vi dữ liệu: vụ án/vụ việc theo điều tra viên, đơn thư theo người nhập.
    const locVuAn = buildScopeFilter(scope, 'read', 'Case');
    const locVuViec = buildScopeFilter(scope, 'read', 'Incident');
    const locDonThu = buildPetitionScopeFilter(scope);

    const [
      totalCases,
      suspectCount,
      petitionCount,
      incidentCount,
      overdueRecords,
    ] = await Promise.all([
      // Danh sách vụ án: tổng vụ án đang active (REGULAR only — v0.44: exclude UTDT)
      this.prisma.case.count({
        where: this.gopPhamVi(
          { deletedAt: null, caseType: CaseType.REGULAR, ...kyTiepNhan },
          locVuAn,
        ),
      }),
      // Bị can / Bị cáo: đang điều tra
      this.prisma.subject.count({
        // Bị can không mang tổ/điều tra viên của riêng nó — lọc qua VỤ ÁN cha,
        // đúng cách `SubjectsService.getList` đang làm.
        where: this.gopPhamVi(
          { deletedAt: null, type: SubjectType.SUSPECT },
          locVuAn ? { case: locVuAn } : null,
        ),
      }),
      // Danh sách đơn thư
      this.prisma.petition.count({
        where: this.gopPhamVi({ deletedAt: null, ...kyTiepNhan }, locDonThu),
      }),
      // Danh sách vụ việc (mặt danh sách mặc định: không gồm hàng chờ tiếp nhận)
      this.prisma.incident.count({
        where: this.gopPhamVi(
          { deletedAt: null, ...MANAGEMENT_VIEW, ...kyTiepNhan },
          locVuViec,
        ),
      }),
      // Hồ sơ quá hạn
      this.overdueRecords(scope, actorId),
    ]);

    return {
      success: true,
      data: {
        cases: totalCases,
        suspects: suspectCount,
        petitions: petitionCount,
        incidents: incidentCount,
        overdueRecords,
      },
    };
  }

}