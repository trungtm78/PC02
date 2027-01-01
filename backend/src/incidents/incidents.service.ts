import { maHoSoNgan } from '../common/utils/ho-so-code.util';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';
import { OcrBinder } from '../ocr-import/binding/ocr-binder';
import { ProcessingOutboxService } from '../processing-flow/records/processing-outbox.service';
import { RecordStepAccessService } from '../processing-flow/records/record-step-access.service';
import { RecordListAlertService } from '../processing-flow/tracking/record-list-alert.service';
import {
  STEP_ONLY_WITHHELD,
  withoutKeys,
} from '../processing-flow/records/step-projection';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import {
  assertDeadlineNotManaged,
  assertExtensionNotManaged,
} from '../processing-flow/records/deadline-managed.guard';
import {
  Injectable,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { machMocGiaiQuyet } from '../common/trang-thai/trang-thai-ket-thuc';
import { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { KHOA_TAT_CA, noiVaoWhere } from '../common/tim-kiem/dieu-kien';
import { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { KHAI_TIM_KIEM_VU_VIEC } from '../common/tim-kiem/khai/vu-viec.khai';
import {
  buildListOrderBy,
  type ListSortOrder,
} from '../common/utils/list-sort.util';
import { AuditService } from '../audit/audit.service';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { UpdateIncidentResultDto } from './dto/update-incident-result.dto';
import { QueryIncidentsDto } from './dto/query-incidents.dto';
import { QueryIncidentsStatsDto } from './dto/query-incidents-stats.dto';
import { AssignInvestigatorDto } from './dto/assign-investigator.dto';
import { ProsecuteIncidentDto } from './dto/prosecute-incident.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { MergeIncidentDto } from './dto/merge-incident.dto';
import { TransferIncidentDto } from './dto/transfer-incident.dto';
import {
  Prisma,
  IncidentStatus,
  Incident,
  StayRecordKind,
  StayEntryStatus,
  StayRegisterKind,
} from '@prisma/client';
import {
  previousRecordLimitation,
  StayLimitationService,
  writesSharedValue,
} from '../stay-register/stay-limitation.service';
import { StayRegisterService } from '../stay-register/stay-register.service';
import { StayAlertDispatchService } from '../stay-register/stay-alerts/stay-alert.dispatch';
import { assertNoActiveStayEntry } from '../stay-register/stay-record-delete-guard';
import { recordRestoreBlock } from '../stay-register/stay-record-restore-block';
import {
  assertCustodyInReach,
  unitChoosable,
} from '../stay-register/stay-entry-command.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  buildScopeFilter,
  recordInActionScope,
  recordInScope,
  recordReadable,
  scopeConditions,
} from '../common/utils/scope-filter.util';
import {
  apDungKyVaoWhere,
  phuDeKyXuat,
} from '../common/utils/thong-ke-ky.util';
import { dieuKienToPhuong } from '../common/utils/to-phuong.util';
import { tinhThoiHan, tinhHanSauGiaHan } from './tinh-thoi-han';
import { laNgayThat } from '../common/validators/is-ngay-that.validator';
import {
  assertOccurredNotAfterDetected,
  assertOccurredNotFuture,
  assertSanity,
} from '../stay-register/stay-entry.rules';
import { overdueBefore } from '../common/utils/qua-han.util';
import { homNayVN, ngayVN } from '../common/utils/thoi-gian-vn.util';
import {
  canProsecuteIncidentStatus,
  incidentSourceToCase,
  incidentSourceSnapshot,
} from './incident-prosecution-contract';
import {
  TERMINAL_STATUSES,
  VALID_TRANSITIONS,
  PHASE_STATUSES,
  BUSINESS_RESULT_STATUSES,
  MANAGEMENT_VIEW,
  assignmentMovesToVerification,
} from './incidents.constants';
import { resolveGroup, countByGroup } from '../common/status-groups.util';
import { SettingsService } from '../settings/settings.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  IncidentAssignedEvent,
  CaseCreatedEvent,
} from '../notifications/events/notification.events';
import { CHON_CAN_BO_IN } from '../document-templates/chon-can-bo-in';
import { userEnteredLegacyMetadata } from '../common/legacy-metadata';
import {
  chonCotXuat,
  xuatDanhSachExcel,
} from '../common/xuat-danh-sach/xuat-danh-sach';
import {
  tachCotXuat,
  type CotXuatDto,
} from '../common/xuat-danh-sach/cot-xuat.dto';
import {
  KHAI_COT_XUAT_VU_VIEC,
  KHAI_COT_XUAT_VU_VIEC_PHUONG,
} from './xuat-danh-sach-vu-viec';
import { createHash } from 'node:crypto';
import { boDauTimKiem, thoatLike } from '../common/tim-kiem/bo-dau';
import { assertReviewedCandidates } from '../common/duplicate-review/acknowledge';
import {
  COT_CAN_CHO_XUAT_DAY_DU_VU_VIEC,
  COT_TAI_LIEU_VU_VIEC,
  KHAI_COT_XUAT_VU_VIEC_DAY_DU,
} from './xuat-day-du-vu-viec';
import type { DongXuatDayDuModel } from '../common/xuat-danh-sach/xuat-day-du-model';

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function createRequestHash(dto: CreateIncidentDto): string {
  const businessPayload: Partial<CreateIncidentDto> = { ...dto };
  delete businessPayload.acknowledgedDuplicateIds;
  return createHash('sha256')
    .update(canonicalJson(businessPayload))
    .digest('hex');
}

type IncidentWithInvestigator = Prisma.IncidentGetPayload<{
  include: {
    investigator: {
      select: { id: true; firstName: true; lastName: true; username: true };
    };
  };
}>;

/** The investigator a status change answers with. */
const WITH_INVESTIGATOR = {
  investigator: {
    select: { id: true, firstName: true, lastName: true, username: true },
  },
} as const;

/**
 * The decision number and date a status change requires, by the legacy rules the baseline pins: the request's, else
 * the ones stored on the record; refused when either is missing, blank, or not a real day.
 */
function legacyDecision(
  dto: UpdateStatusDto,
  storedNumber: string | null,
  storedDate: Date | null,
): { number: string; date: Date } {
  const number = dto.decisionNumber ?? storedNumber;
  const date =
    dto.decisionDate !== undefined ? new Date(dto.decisionDate) : storedDate;
  if (
    !number?.trim() ||
    !date ||
    !Number.isFinite(date.getTime()) ||
    (dto.decisionDate !== undefined &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(dto.decisionDate) ||
        !laNgayThat(dto.decisionDate)))
  ) {
    throw new BadRequestException(
      'Bắt buộc số và ngày quyết định có thật cho nghiệp vụ này',
    );
  }
  return { number: number.trim(), date };
}

/**
 * Tham số lọc chữ cũ của Vụ việc → khoá thẻ (đường dẫn cũ, GlobalSearchBar, ô chọn liên kết…).
 *
 * Từ 21/09/2026 thẻ `*` tự phủ mọi trường kiểu `nguoi` (cán bộ nhập VÀ điều tra viên) bằng tiền
 * giải id, nên `search` quy về MỘT khoá. Trước đây phải ghép thêm thẻ `dieuTraVien` vì `*` chỉ gồm
 * cột trên bảng; nay để lại khoá ấy là hỏi điều tra viên HAI lần trong cùng một điều kiện, và lần
 * thứ hai đi qua quan hệ — đúng nhánh làm bộ lập kế hoạch bỏ chỉ mục GIN của cột ghép.
 *
 * `stt`/`sttCu` đi qua thẻ cùng luật biến thể — nhờ vậy thống kê cũng áp (trước đây getStats bỏ
 * qua hai tham số này dù giao diện gửi).
 */
const THAM_SO_CU_VU_VIEC = {
  search: KHOA_TAT_CA,
  donViGiaiQuyet: 'donViGiaiQuyet',
  stt: 'stt',
  sttCu: 'sttCu',
} as const;

/**
 * Cột một dòng danh sách Vụ việc — dùng CHUNG cho màn danh sách và tệp Excel xuất theo bộ lọc, để hai
 * nơi đọc đúng một bộ trường (18/09/2026).
 */
const CHON_DONG_DANH_SACH_VU_VIEC = {
  id: true,
  code: true,
  // STT cũ — hiện ghép trong ô STT ở danh sách để cán bộ tra chiếu lại hệ cũ.
  // Đơn thư và Vụ án đã trả sẵn; thiếu ở đây thì giao diện đúng mà 3.323 hồ sơ
  // có số cũ vẫn trống, không gì báo.
  sttCu: true,
  name: true,
  incidentType: true,
  description: true,
  fromDate: true,
  toDate: true,
  deadline: true,
  unitId: true,
  investigatorId: true,
  assignedTeamId: true,
  status: true,
  intakeStage: true,
  sourcePetitionId: true,
  doiTuongCaNhan: true,
  doiTuongToChuc: true,
  loaiDonVu: true,
  benVu: true,
  donViGiaiQuyet: true,
  // Cột "Nguồn đơn/Đơn vị giao" của danh sách hệ cũ. Không khai ở đây thì cột trên
  // màn hình luôn rỗng dù dữ liệu có đủ — truy vấn dùng `select` tường minh.
  chuyenTuDonVi: true,
  ngayDeXuat: true,
  // Khoá sắp thứ hai của danh sách (cùng ngày đề xuất thì STT số giảm dần). Màn Chuyển đội / Trả hồ sơ
  // gộp ba nguồn phải sắp lại theo ĐÚNG khoá này, nếu không trang 2 lặp/mất dòng (workflow.service.ts).
  sttSort: true,
  ketQuaXuLy: true,
  tinhTrangHoSo: true,
  tinhTrangThoiHieu: true,
  nguoiQuyetDinh: true,
  soQuyetDinh: true,
  ngayQuyetDinh: true,
  lyDoKhongKhoiTo: true,
  lyDoTamDinhChiText: true,
  lyDoTamDinhChiVuViec: true,
  diaChiXayRa: true,
  sdtNguoiToGiac: true,
  diaChiNguoiToGiac: true,
  cmndNguoiToGiac: true,
  createdAt: true,
  updatedAt: true,
  investigator: {
    select: { id: true, firstName: true, lastName: true, username: true },
  },
  canBoNhap: {
    select: { id: true, firstName: true, lastName: true, username: true },
  },
  // Màn Vụ việc phường/xã: cột Phường = phường của TỔ thụ lý (cùng trường `wardTeamId` lọc; `unitId`
  // rỗng ở mọi vụ việc), cột Tội danh = tội danh chính (cùng thẻ `toiDanhChinh`).
  assignedTeam: {
    select: { id: true, name: true, ward: { select: { name: true } } },
  },
  crimeChinh: { select: { name: true } },
  /*
    Cột ngày mở cho tìm kiếm 21/09/2026 (đo riêng từng màn). Cột hiển thị ẩn sẵn trên bảng,
    nhưng PHẢI trả về ở đây — cột hiện ra rỗng vì API không trả là lớp hỏng im lặng dự án đã
    vấp nhiều lần.
  */
  ngayTiepNhanNguonTin: true,
  ngayQDPhanCongNguonTin: true,
  ngayGiaoDonViGiaiQuyet: true,
  ngayVietDon: true,
  // Thiếu hai cột này thì hồ sơ chỉ có ngày THIẾU thành phần hoặc chỉ có chữ nguyên văn
  // sẽ hiện trống ở cột "Ngày viết đơn" — mất im lặng ngay trên màn danh sách.
  ngayVietDonEdtf: true,
  ngayVietDonChu: true,
  ngayPhieuChuyen: true,
  ngayCapCccd: true,
  // Gravity class and offence date (AC-26): hidden columns of the list, and what the gravity filter is read against.
  capDoToiPham: true,
  ngayXayRa: true,
} satisfies Prisma.IncidentSelect;

/** Một dòng danh sách Vụ việc như `getList` trả. */
export type DongDanhSachVuViec = Prisma.IncidentGetPayload<{
  select: typeof CHON_DONG_DANH_SACH_VU_VIEC;
}>;

/**
 * Whether a date the form sends differs from the stored one. `undefined` is not sent, so not changed; an empty cell is
 * `null`. Two values on the same calendar day in Việt Nam are the same day (a stored time of day does not count).
 */
/**
 * The custody the dialog S-10 chose for the entry, against the person's reach of changing an entry of the suspension
 * register, by the rule of the register's own commands (AC-106): a unit other than the incident's must be reached by
 * TEAM, and the entry as it will be must stay within reach. The defaults (the incident's team and investigator) are
 * not a choice: they are checked by nobody, as for the legacy body.
 */
function assertSuspensionCustodyInReach(
  existing: Incident,
  dto: UpdateStatusDto,
  dataScope: DataScope | null | undefined,
): void {
  const team = dto.assignedTeamId?.trim() || null;
  const officer = dto.custodyOfficerId?.trim() || null;
  const unitChosen = team !== null && team !== existing.assignedTeamId;
  const officerChosen = officer !== null && officer !== existing.investigatorId;
  if (!unitChosen && !officerChosen) return;
  assertCustodyInReach(
    {
      assignedTeamId: team ?? existing.assignedTeamId,
      custodyOfficerId: officer ?? existing.investigatorId,
    },
    dataScope,
    StayRegisterKind.SUSPENSION,
    unitChosen,
    'custodyOfficerId',
  );
}

function offenceDayChanged(
  incoming: string | null | undefined,
  stored: Date | null | undefined,
): boolean {
  if (incoming === undefined) return false;
  if (!incoming) return Boolean(stored);
  return !stored || ngayVN(new Date(incoming)) !== ngayVN(stored);
}

@Injectable()
export class IncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly deadlineRules: DeadlineRulesService,
    private readonly docNums: DocumentNumbersService,
    private readonly eventEmitter: EventEmitter2,
    private readonly caseCreation: CaseSourceCreationService,
    private readonly caseBoundary: CaseChildAccessService,
    @Optional() private readonly ocrBinder?: OcrBinder,
    @Optional() private readonly processingOutbox?: ProcessingOutboxService,
    @Optional() private readonly deadlineWriter?: RecordDeadlineWriter,
    @Optional() private readonly stepAccess?: RecordStepAccessService,
    @Optional() private readonly listAlerts?: RecordListAlertService,
    // Not `@Optional()`: the container must provide the door (BR-26). Optional for TypeScript only, because it follows
    // the optional collaborators; a service built by hand without it refuses Tạm đình chỉ (`door`).
    private readonly stayRegister?: StayRegisterService,
    @Optional() private readonly stayLimitation?: StayLimitationService,
    @Optional() private readonly stayAlerts?: StayAlertDispatchService,
  ) {}

  /**
   * The limitation of the registers, which keeps an ACTIVE entry and its incident one value (BR-34). The module provides
   * it; a service built by hand makes its own (it holds no state).
   */
  private get limitation(): StayLimitationService {
    return this.stayLimitation ?? new StayLimitationService(this.audit);
  }

  private boTimKiem?: BoTimKiem;

  /**
   * Tìm kiếm dạng thẻ của Vụ việc — lớp dùng chung với Đơn thư/Vụ án. Tạo LƯỜI: khởi tạo ở khai báo
   * field thì `this.prisma` có thể chưa gán.
   */
  private get timKiem(): BoTimKiem {
    return (this.boTimKiem ??= new BoTimKiem(
      this.prisma,
      KHAI_TIM_KIEM_VU_VIEC,
      THAM_SO_CU_VU_VIEC,
    ));
  }

  async findReporterSuggestions(query: string, dataScope?: DataScope | null) {
    const normalized = boDauTimKiem(query).trim();
    if (normalized.length < 2) return [];
    const where: Prisma.IncidentWhereInput = {
      deletedAt: null,
      benVuBd: { contains: thoatLike(normalized) },
    };
    const scope = buildScopeFilter(dataScope, 'read', 'Incident');
    if (scope) noiVaoWhere(where as Record<string, unknown>, [scope]);
    const groups = await this.prisma.incident.groupBy({
      by: ['benVu'],
      where,
      _count: { _all: true },
      orderBy: { _count: { benVu: 'desc' } },
      take: 10,
    });
    return groups
      .filter((group) => !!group.benVu?.trim())
      .map((group) => ({
        name: group.benVu as string,
        count: group._count._all,
      }));
  }

  async findDuplicateCandidates(
    input: {
      name?: unknown;
      reporter?: unknown;
      idNumber?: unknown;
      phone?: unknown;
      content?: unknown;
      date?: unknown;
      location?: unknown;
    },
    excludeId?: string,
    dataScope?: DataScope | null,
  ) {
    type DuplicateInputKey = keyof typeof input;
    const text = (key: DuplicateInputKey) =>
      typeof input[key] === 'string' ? String(input[key]).trim() : '';
    const normalized = (key: DuplicateInputKey) =>
      boDauTimKiem(text(key)).trim();
    const phone = text('phone').replace(/\D/g, '');
    const idNumber = text('idNumber').replace(/[^0-9A-Za-z]/g, '');
    const name = normalized('name');
    const reporter = normalized('reporter');
    const content = normalized('content');
    const location = normalized('location');
    const dateText = text('date');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateText)
      ? new Date(`${dateText}T00:00:00.000Z`)
      : null;
    const exactOr: Prisma.IncidentWhereInput[] = [];
    const fuzzyOr: Prisma.IncidentWhereInput[] = [];
    if (name.length >= 2)
      fuzzyOr.push({ nameBd: { contains: thoatLike(name) } });
    if (reporter.length >= 2)
      fuzzyOr.push({ benVuBd: { contains: thoatLike(reporter) } });
    if (idNumber.length >= 4)
      exactOr.push({ cmndNguoiToGiacNorm: { contains: idNumber.slice(-4) } });
    if (phone.length >= 8)
      exactOr.push({ sdtNguoiToGiacNorm: { endsWith: phone.slice(-8) } });
    if (content.length >= 8)
      fuzzyOr.push({
        descriptionBd: { contains: thoatLike(content.slice(0, 80)) },
      });
    if (location.length >= 3)
      fuzzyOr.push({
        diaChiXayRa: { contains: text('location'), mode: 'insensitive' },
      });
    if (date)
      fuzzyOr.push({
        OR: [
          { ngayDeXuat: date },
          { ngayXayRa: date },
          { fromDate: date },
          { toDate: date },
        ],
      });
    if (exactOr.length === 0 && fuzzyOr.length === 0) return [];

    const baseWhere: Prisma.IncidentWhereInput = {
      deletedAt: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    };
    const scope = buildScopeFilter(dataScope, 'read', 'Incident');
    const scopedWhere = (
      signals: Prisma.IncidentWhereInput[],
    ): Prisma.IncidentWhereInput => {
      const where: Prisma.IncidentWhereInput = { ...baseWhere, OR: signals };
      if (scope) noiVaoWhere(where as Record<string, unknown>, [scope]);
      return where;
    };
    const select = {
      id: true,
      code: true,
      name: true,
      benVu: true,
      cmndNguoiToGiac: true,
      sdtNguoiToGiac: true,
      description: true,
      ngayDeXuat: true,
      ngayXayRa: true,
      fromDate: true,
      toDate: true,
      diaChiXayRa: true,
    } satisfies Prisma.IncidentSelect;
    const [exactCandidates, fuzzyCandidates] = await Promise.all([
      exactOr.length
        ? this.prisma.incident.findMany({
            where: scopedWhere(exactOr),
            select,
            take: 200,
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
      fuzzyOr.length
        ? this.prisma.incident.findMany({
            where: scopedWhere(fuzzyOr),
            select,
            take: 50,
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);
    const candidates = [
      ...new Map(
        [...exactCandidates, ...fuzzyCandidates].map((candidate) => [
          candidate.id,
          candidate,
        ]),
      ).values(),
    ];

    return candidates
      .map((candidate) => {
        const reasons: string[] = [];
        let score = 0;
        const candidatePhone =
          candidate.sdtNguoiToGiac?.replace(/\D/g, '') ?? '';
        if (
          idNumber &&
          candidate.cmndNguoiToGiac?.replace(/[^0-9A-Za-z]/g, '') === idNumber
        ) {
          reasons.push('ID_NUMBER_MATCH');
          score += 70;
        }
        if (
          phone.length >= 8 &&
          candidatePhone.length >= 8 &&
          candidatePhone.endsWith(phone.slice(-8))
        ) {
          reasons.push('PHONE_MATCH');
          score += 60;
        }
        if (reporter && boDauTimKiem(candidate.benVu) === reporter) {
          reasons.push('NAME_MATCH');
          score += 40;
        } else if (name && boDauTimKiem(candidate.name) === name) {
          reasons.push('NAME_MATCH');
          score += 35;
        }
        const candidateContent = boDauTimKiem(candidate.description);
        if (
          content.length >= 8 &&
          candidateContent.length >= 8 &&
          (candidateContent.includes(content) ||
            content.includes(candidateContent))
        ) {
          reasons.push('CONTENT_MATCH');
          score += 20;
        }
        const candidateLocation = boDauTimKiem(candidate.diaChiXayRa);
        if (
          location.length >= 3 &&
          candidateLocation.length >= 3 &&
          (candidateLocation.includes(location) ||
            location.includes(candidateLocation))
        ) {
          reasons.push('LOCATION_MATCH');
          score += 15;
        }
        if (
          date &&
          [
            candidate.ngayDeXuat,
            candidate.ngayXayRa,
            candidate.fromDate,
            candidate.toDate,
          ].some((value) => value?.toISOString().slice(0, 10) === dateText)
        ) {
          reasons.push('DATE_MATCH');
          score += 15;
        }
        return {
          id: candidate.id,
          code: candidate.code,
          name: candidate.name,
          confidence: score >= 50 ? ('HIGH' as const) : ('MEDIUM' as const),
          reasons,
          score,
        };
      })
      .sort((left, right) => right.score - left.score)
      .slice(0, 20)
      .map((candidate) => ({
        id: candidate.id,
        code: candidate.code,
        name: candidate.name,
        confidence: candidate.confidence,
        reasons: candidate.reasons,
      }));
  }

  // ─────────────────────────────────────────────
  // GET LIST
  // ─────────────────────────────────────────────
  /**
   * MỘT nguồn điều kiện lọc cho danh sách, thẻ số và xuất Excel (18/09/2026).
   *
   * Trước đây `getStats` chép tay lại toàn bộ khối dựng `where` của `getList` — hai bản đang khớp nhau
   * nhưng chỉ cần một bên thêm bộ lọc mà bên kia quên là thẻ số đứng yên khi bảng đổi (đúng lỗi đã xảy
   * ra ở Đơn thư). Gộp một chỗ thì ba đường không thể lệch nhau nữa.
   *
   * `boTrangThai`: thẻ số bỏ điều kiện trạng thái/giai đoạn đang chọn, để các chip vẫn đếm MỌI trạng
   * thái (drill-down). Mọi điều kiện khác giữ nguyên.
   */
  async dungWhereDanhSach(
    query: QueryIncidentsDto | QueryIncidentsStatsDto,
    dataScope?: DataScope | null,
    {
      boTrangThai = false,
      alertAt,
    }: { boTrangThai?: boolean; alertAt?: Date | null } = {},
  ) {
    const q = query as QueryIncidentsDto;
    const {
      investigatorId,
      unitId,
      overdue,
      districtId,
      wardId,
      wardTeamId,
      loaiDonVu,
      benVu,
      reporter,
      capDoToiPham,
      tinhTrangHoSo,
      tinhTrangThoiHieu,
      canBoNhapId,
      fromDateRange,
      toDateRange,
    } = q;

    const where: Prisma.IncidentWhereInput = {
      deletedAt: null,
    };

    const addViewCondition = (condition: Prisma.IncidentWhereInput) => {
      noiVaoWhere(where as Record<string, unknown>, [
        condition as Parameters<typeof noiVaoWhere>[1][number],
      ]);
    };

    if (q.view === 'intake') {
      addViewCondition({
        OR: [
          { intakeStage: { not: null } },
          { legacyCollection: 'ho_so_doi_1' },
        ],
      });
    } else if (q.view === 'management') {
      addViewCondition(MANAGEMENT_VIEW);
    }
    if (q.intakeStage) where.intakeStage = q.intakeStage;
    if (q.historyStatus)
      where.statusHistory = { some: { toStatus: q.historyStatus } };
    if (q.emptyField) {
      const dateFields = ['ngayTiepNhanNguonTin'];
      const textFields = [
        'soQDPhanCongNguonTin',
        'soQuyetDinhTamDinhChiVV',
        'soQuyetDinhPhucHoiVV',
        'benVu',
        'donViGiaiQuyet',
        'crimeChinhId',
      ];
      if (![...dateFields, ...textFields].includes(q.emptyField))
        throw new BadRequestException('Trường tìm bỏ trống không hợp lệ');
      addViewCondition(
        dateFields.includes(q.emptyField)
          ? { [q.emptyField]: null }
          : { OR: [{ [q.emptyField]: null }, { [q.emptyField]: '' }] },
      );
    }

    // Thẻ tìm kiếm + tham số lọc chữ cũ (search/donViGiaiQuyet/stt/sttCu) — CÙNG helper cho danh
    // sách lẫn thống kê. Đọc TRƯỚC mọi truy vấn: khoá lạ là 400.
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.timKiem.dieuKien(query),
    );

    // Thẻ số KHÔNG lọc theo `phase`/`status`: phải đếm TOÀN BỘ dataset, nếu không thì chọn 1 giai
    // đoạn sẽ khiến 3 thẻ kia về 0 — người dùng hết chỗ bấm sang giai đoạn khác.
    if (!boTrangThai) {
      // Phase takes precedence over status (phase is a group of statuses)
      // If both provided, phase wins — status is ignored.
      // `resolveGroup` dùng hasOwnProperty: viết `PHASE_STATUSES[phase]` trần thì
      // `?phase=constructor` trả về hàm Object — truthy nhưng không phải mảng — rồi lọt
      // xuống Prisma thành `{ in: [Function] }` và ném lỗi 500.
      const phaseStatuses = resolveGroup(PHASE_STATUSES, q.phase);
      if (phaseStatuses) {
        where.status = { in: [...phaseStatuses] };
      } else if (q.status) {
        where.status = q.status;
      }
    }
    if (investigatorId) where.investigatorId = investigatorId;
    if (unitId) where.unitId = unitId;
    if (loaiDonVu) where.loaiDonVu = loaiDonVu;
    if (benVu) where.benVu = benVu;
    if (capDoToiPham) where.capDoToiPham = capDoToiPham;
    // Người tố giác: schema KHÔNG có cột TÊN, chỉ CCCD/SĐT → tra theo hai cột đó.
    if (reporter) {
      // AND lồng OR, KHÔNG gộp vào `where.OR` sẵn có: `search` cũng dùng OR, gộp chung sẽ
      // biến "khớp tìm kiếm VÀ khớp người tố giác" thành "HOẶC" — nới lỏng bộ lọc.
      noiVaoWhere(where as Record<string, unknown>, [
        {
          OR: [
            { cmndNguoiToGiac: { contains: reporter, mode: 'insensitive' } },
            { sdtNguoiToGiac: { contains: reporter, mode: 'insensitive' } },
          ],
        },
      ]);
    }
    if (tinhTrangHoSo) where.tinhTrangHoSo = tinhTrangHoSo;
    if (tinhTrangThoiHieu) where.tinhTrangThoiHieu = tinhTrangThoiHieu;
    if (canBoNhapId) where.canBoNhapId = canBoNhapId;

    // `stt` (mã hồ sơ, khớp đúng biến thể `26-9706`/`2026-9706`) và `sttCu` (nhận `208` lẫn
    // `2016-208`) đã đi qua thẻ ở trên — cùng luật `hoSoCodeVariants`/`dieuKienSttCu`.

    // Date range filter on ngayDeXuat
    // Kỳ thống kê: nếu người dùng không tự đặt ngày thì áp mặc định admin cấu hình. Cùng
    // một hàm với thẻ số và badge menu, nên ba chỗ không thể lệch nhau.
    // Có thẻ ngày thì bỏ kỳ MẶC ĐỊNH (giao với thẻ ra 0 dòng) và báo "tất cả" cho nhãn kỳ.
    const kyThongKe = this.timKiem.kyApDung(
      await this.settings.getKyThongKe({ truong: query.thongKeTruongNgay }),
      query.tk,
    );
    apDungKyVaoWhere(
      where as Record<string, unknown>,
      kyThongKe,
      fromDateRange,
      toDateRange,
      'ngayDeXuat',
    );

    // Filter quá hạn — use TERMINAL_STATUSES constant
    if (overdue) {
      where.deadline = { lt: overdueBefore(new Date()) };
      // KHÔNG gán đè: sẽ xoá sổ điều kiện `phase` đã đặt ở trên → bấm thẻ giai đoạn khi
      // đang lọc quá hạn sẽ trả về mọi hồ sơ quá hạn. Gộp in + notIn trong cùng filter.
      where.status =
        typeof where.status === 'string'
          ? { equals: where.status, notIn: TERMINAL_STATUSES }
          : { ...(where.status ?? {}), notIn: TERMINAL_STATUSES };
    }

    if (districtId) where.unitId = districtId;

    // v0.36.0.0: filter theo phường công tác (Team.wardId) — cross-ward view PC02/ADMIN
    const toPhuong = dieuKienToPhuong(wardTeamId, query.chiToPhuong);
    if (toPhuong) where.assignedTeam = toPhuong;
    // (wardId chưa được dùng — kept cho future Subject-level filter)
    void wardId;

    // Apply data scope filter
    const scopeFilter = buildScopeFilter(dataScope, 'read', 'Incident');
    if (scopeFilter) {
      noiVaoWhere(where as Record<string, unknown>, [
        scopeFilter as Prisma.IncidentWhereInput,
      ]);
    }

    // The alert column: only while the switch is on (`clock` answers null otherwise) and a band is asked for.
    const judgedAt =
      alertAt === undefined
        ? (this.listAlerts?.clock(q.alertAsOf) ?? null)
        : alertAt;
    if (judgedAt && q.alertBand && this.listAlerts) {
      noiVaoWhere(where as Record<string, unknown>, [
        this.listAlerts.where('INCIDENT', q.alertBand, judgedAt),
      ]);
    }

    return { where, ky: kyThongKe };
  }

  /** Thứ tự danh sách Vụ việc — CHUNG cho màn và tệp xuất, để thứ tự trong tệp khớp màn hình. */
  private thuTuDanhSach(
    sortBy: string | undefined,
    sortOrder: ListSortOrder,
  ):
    | Prisma.IncidentOrderByWithRelationInput
    | Prisma.IncidentOrderByWithRelationInput[] {
    // By alert when asked to while the records switch is on: here, so the list and every export of it order alike.
    if (this.listAlerts?.sortsByAlert(sortBy)) {
      return this.listAlerts.orderBy(
        sortOrder,
      ) as Prisma.IncidentOrderByWithRelationInput[];
    }
    // Mặc định sắp theo NGÀY TIẾP NHẬN NGUỒN TIN. Ở bảng này cột đó tên là
    // `ngayDeXuat` (lược đồ chú thích "Ngày tiếp nhận nguồn tin — Đ.146 BLTTHS") —
    // KHÔNG phải `ngayTiepNhanNguonTin`, dù tên gọi gợi ý ngược lại. Đo trên dữ liệu
    // thật: `ngayDeXuat` phủ 97,5% và có chỉ mục; `ngayTiepNhanNguonTin` chỉ 64,3% và
    // không có chỉ mục. `createdAt` thì cả 4.713 vụ việc đều cùng một ngày (ngày di trú).
    return buildListOrderBy({
      sortBy,
      sortOrder,
      allowed: [
        'createdAt',
        'updatedAt',
        'deadline',
        'status',
        'code',
        'name',
        'ngayDeXuat',
        'ngayTiepNhanNguonTin',
        'stt',
      ],
      // Anh yêu cầu 19/09/2026: "ngày đề xuất phải được order by theo giảm dần" — thay mặc định STT
      // của 27/08. Cùng một ngày (hệ cũ nhập theo ngày, không theo giờ) thì STT giảm dần làm khoá thứ
      // hai, rồi mới tới `id`. STT sắp trên cột SỐ `sttSort` do trigger giữ — sắp thẳng trên chuỗi
      // mã thì `2026-9395` đứng sau `2026-11171` dù số nhỏ hơn. Bấm tiêu đề cột STT vẫn đổi được.
      // Chỉ mục khớp đúng thứ tự này: migration `*_sap_ngay_de_xuat_stt`.
      defaultField: 'ngayDeXuat',
      thenBy: ['stt'],
      nullableFields: [
        'ngayDeXuat',
        'ngayTiepNhanNguonTin',
        'deadline',
        'sttSort',
      ],
      fieldAliases: { stt: 'sttSort' },
    });
  }

  async getList(query: QueryIncidentsDto, dataScope?: DataScope | null) {
    const {
      limit = 20,
      offset = 0,
      sortBy, // mac dinh do buildListOrderBy quyet dinh, KHONG dat o day
      sortOrder = 'desc',
    } = query;

    // One instant for the filter, the order and the colour of every row; `null` while the switch is off.
    const alertAt = this.listAlerts?.clock(query.alertAsOf) ?? null;
    const { where } = await this.dungWhereDanhSach(query, dataScope, {
      alertAt,
    });

    const orderBy = this.thuTuDanhSach(sortBy, sortOrder as ListSortOrder);

    const [rows, total] = await Promise.all([
      this.prisma.incident.findMany({
        where,
        select: CHON_DONG_DANH_SACH_VU_VIEC,
        orderBy,
        take: limit,
        skip: offset,
      }),
      this.prisma.incident.count({ where }),
    ]);
    const data =
      alertAt && this.listAlerts
        ? await this.listAlerts.decorate('INCIDENT', rows, alertAt)
        : rows;

    return {
      success: true,
      data: data.map((row) => ({
        ...row,
        quyenGhi: this.coQuyenGhi(row, dataScope),
      })),
      total,
      ...(alertAt && { alertAsOf: alertAt.toISOString() }),
      ...(query.historyStatus && { historyNotice: this.historyNotice() }),
      page: Math.floor(offset / limit) + 1,
      pageSize: limit,
    };
  }

  private historyNotice() {
    return 'Kết quả chỉ gồm nghiệp vụ có lịch sử được ghi nhận trong phạm vi được xem. Lịch sử hồ sơ cũ chưa xác minh hoặc thiếu sự kiện không chứng minh nghiệp vụ chưa từng xảy ra.';
  }

  // ─────────────────────────────────────────────
  // GET DETAIL
  // ─────────────────────────────────────────────
  private checkRecordInScope(
    record: { investigatorId?: string | null; assignedTeamId?: string | null },
    dataScope?: DataScope | null,
  ) {
    // Admin and a dispatcher read everything; a ward officer does not see records no team holds yet.
    const inScope = recordReadable('Incident', record, dataScope);
    if (!inScope) {
      throw new ForbiddenException('Bạn không có quyền truy cập bản ghi này');
    }
  }

  /**
   * The detail route's check: the record's own scope, or a step being worked on it that names a unit of the reader
   * (read-only: every write check still looks at the reader's own scope). `stepReaderId` is passed by the plain GET
   * only, never by exports or prints.
   */
  private async checkRecordOrStepAccess(
    record: {
      id: string;
      investigatorId?: string | null;
      assignedTeamId?: string | null;
    },
    dataScope: DataScope | null | undefined,
    stepReaderId?: string,
  ): Promise<boolean> {
    try {
      this.checkRecordInScope(record, dataScope);
      return false;
    } catch (error) {
      if (
        error instanceof ForbiddenException &&
        stepReaderId &&
        (await this.stepAccess?.mayOpen('INCIDENT', record.id, stepReaderId))
      )
        return true;
      throw error;
    }
  }

  // v0.37.1.1 PROV-004 — list Incidents eligible for linking from a new Case.
  // Returns only: not soft-deleted + not yet linked to any Case + in user's DataScope.
  // Used by CaseFormPage Incident picker (CaseProvenancePicker → /incidents/linkable).
  // Mirror of petitions.service.listLinkable.
  async listLinkable(
    query: { search?: string; limit?: number },
    dataScope?: DataScope | null,
  ) {
    const limit = Math.min(query.limit ?? 50, 100);
    const search = (query.search ?? '').trim();

    const baseWhere: Prisma.IncidentWhereInput = {
      deletedAt: null,
      linkedCaseId: null,
      mergedIntoId: null,
      status: { notIn: TERMINAL_STATUSES },
    };

    // Liên kết hồ sơ là thao tác GHI: điều phối viên cũng chỉ trong phạm vi ghi (quyết định 19/09/2026).
    const orConditions = scopeConditions(dataScope, 'write', 'Incident');
    if (orConditions !== null) {
      if (orConditions.length === 0) {
        return { data: [] };
      }
      /*
        Phạm vi đặt THẲNG vào AND, không qua OR.

        Bản cũ đặt vào `baseWhere.OR` rồi lát sau lại chuyển sang AND trước khi nối điều kiện
        tìm — hai bước cho một việc, và bước một là phép GÁN ĐÈ chỉ đúng vì `baseWhere` vừa
        dựng. `{ OR: [...] }` nằm trong AND mang đúng nghĩa cũ (và ... hoặc ...), nên đặt thẳng
        vừa ngắn hơn vừa không còn chỗ nào đè được lên phạm vi.
      */
      noiVaoWhere(baseWhere as Record<string, unknown>, [{ OR: orConditions }]);
    }

    // Tìm qua thẻ "tất cả các cột" — cùng luật bỏ dấu với danh sách. Phạm vi (OR) chuyển vào AND
    // TRƯỚC khi nối, để điều kiện tìm không bao giờ nới lỏng phạm vi. Cắt 200: ô chọn nhận chữ đang gõ.
    if (search.length > 0) {
      const dieuKienTim = await this.timKiem.dieuKienTatCa(search);
      noiVaoWhere(
        baseWhere as Record<string, unknown>,
        dieuKienTim as Prisma.IncidentWhereInput[],
      );
    }

    const rows = await this.prisma.incident.findMany({
      where: baseWhere,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        code: true,
        name: true,
        ngayDeXuat: true,
        updatedAt: true,
      },
    });

    return { data: rows };
  }

  /**
   * Người xem có GHI được vụ việc này không — luật DUY NHẤT cho cả chặn ghi (checkWriteScope) lẫn cờ `quyenGhi` trả về
   * cho trang chi tiết (ẩn nút ghi khi chỉ xem được; cùng cách với Vụ án #439, 20/09/2026).
   */
  private coQuyenGhi(
    record: {
      investigatorId?: string | null;
      assignedTeamId?: string | null;
      intakeStage?: string | null;
    },
    dataScope?: DataScope | null,
  ): boolean {
    if (record.intakeStage === 'CHO_NHAN') return false;
    // The write scope: people and teams the viewer may change (not the read-only grants); a ward officer does
    // not change records no team holds yet; a dispatcher changes only within reach.
    return recordInScope(
      {
        assignedTeamId: record.assignedTeamId,
        ownerId: record.investigatorId,
      },
      dataScope,
      'write',
      'Incident',
    );
  }

  private checkWriteScope(
    record: {
      investigatorId?: string | null;
      assignedTeamId?: string | null;
      intakeStage?: string | null;
    },
    dataScope?: DataScope | null,
  ) {
    if (!this.coQuyenGhi(record, dataScope)) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bản ghi này');
    }
  }

  private checkReceivedForBusiness(record: { intakeStage?: string | null }) {
    if (record.intakeStage && record.intakeStage !== 'DA_NHAN') {
      throw new BadRequestException(
        'Cần xác nhận nhận hồ sơ trước khi thực hiện nghiệp vụ giải quyết',
      );
    }
  }

  private guardedWrite(
    record: Incident,
    expectedUpdatedAt?: string,
  ): Prisma.IncidentWhereUniqueInput {
    return {
      id: record.id,
      deletedAt: null,
      updatedAt: expectedUpdatedAt
        ? new Date(expectedUpdatedAt)
        : record.updatedAt,
      intakeStage: record.intakeStage,
      status: record.status,
      assignedTeamId: record.assignedTeamId,
      investigatorId: record.investigatorId,
    };
  }

  /** Why this incident offers no restoration (BR-32), asked before the cells of one are typed. */
  async stayRestoreBlock(
    id: string,
    dataScope: DataScope | null | undefined,
    actorId: string,
  ) {
    await this.getById(id, dataScope, actorId);
    const restoreBlock = await recordRestoreBlock(this.prisma, actorId, {
      incidentId: id,
    });
    return { success: true, data: { restoreBlock } };
  }

  async getById(
    id: string,
    dataScope?: DataScope | null,
    stepReaderId?: string,
  ) {
    const record = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
      include: {
        // Tội danh chính: mẫu in "Quyết định khởi tố vụ án hình sự (từ nguồn tin)" điền
        // `toiDanh`/`dieuLuat` từ quan hệ này. Thiếu nó thì hai ô ấy in ra TRỐNG dù vụ việc
        // đã gắn tội danh — cán bộ nhìn bản in tưởng hồ sơ chưa nhập.
        crimeChinh: {
          select: { id: true, code: true, name: true, articleNo: true },
        },
        investigator: { select: CHON_CAN_BO_IN },
        canBoNhap: { select: CHON_CAN_BO_IN },
        createdBy: { select: CHON_CAN_BO_IN },
        linkedCase: {
          select: { id: true, name: true, status: true },
        },
        mergedInto: {
          select: { id: true, code: true, name: true },
        },
        petitions: {
          where: { deletedAt: null },
          select: {
            id: true,
            stt: true,
            senderName: true,
            status: true,
            receivedDate: true,
          },
        },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            changedBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                username: true,
              },
            },
          },
        },
      },
    });

    if (!record) {
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    }

    const viaStep = await this.checkRecordOrStepAccess(
      record,
      dataScope,
      stepReaderId,
    );
    // Opened only because a step names the reader's unit: the record, without its petitions, history and links.
    const shown = viaStep
      ? withoutKeys(record, STEP_ONLY_WITHHELD.INCIDENT)
      : record;

    return {
      success: true,
      // Giao diện ẩn nút ghi khi false — cùng luật với checkWriteScope (máy chủ vẫn chặn ghi như cũ).
      data: { ...shown, quyenGhi: this.coQuyenGhi(record, dataScope) },
    };
  }

  // ─────────────────────────────────────────────
  // CREATE FROM A REGISTER ENTRY (BR-17)
  // ─────────────────────────────────────────────
  /**
   * "Tạo hồ sơ mới" of the suspension register (BR-17): the incident an entry that has none is restored through, created
   * in Tạm đình chỉ in the caller's transaction, with the next code of the incident counter and the entry's data
   * filled in. The register attaches the entry and restores it before the transaction ends, so the incident is never
   * left in the phase without its entry. It never passes through a request body.
   */
  async createForStayEntry(
    tx: Prisma.TransactionClient,
    seed: {
      name: string;
      description: string | null;
      severity: Prisma.IncidentUncheckedCreateInput['capDoToiPham'];
      occurredOn: Date | null;
      receivedOn: Date | null;
      crimeId: string | null;
      assignedTeamId: string | null;
      investigatorId: string | null;
      decisionNumber: string | null;
      decisionDate: Date | null;
    },
    actorId: string,
  ): Promise<{ id: string; code: string }> {
    const committed = await this.docNums.commitWithTx(
      'INCIDENT',
      { userId: actorId },
      tx,
    );
    const created = await tx.incident.create({
      data: {
        code: committed.number,
        name: seed.name,
        description: seed.description,
        status: IncidentStatus.TAM_DINH_CHI,
        capDoToiPham: seed.severity,
        ngayXayRa: seed.occurredOn,
        ngayTiepNhanNguonTin: seed.receivedOn,
        // The day the list and the reports of incidents read.
        ngayDeXuat: seed.receivedOn,
        crimeChinhId: seed.crimeId,
        assignedTeamId: seed.assignedTeamId,
        investigatorId: seed.investigatorId,
        createdById: actorId,
        canBoNhapId: actorId,
        soQuyetDinhTamDinhChiVV: seed.decisionNumber,
        ngayTamDinhChiVV: seed.decisionDate,
      },
      select: { id: true, code: true },
    });
    await tx.documentNumberLog.update({
      where: { id: committed.logId },
      data: { documentId: created.id },
    });
    await this.processingOutbox?.enqueue(tx, 'INCIDENT', created.id, 'CREATED');
    return created;
  }

  // ─────────────────────────────────────────────
  // CREATE (auto-generate code VV-YYYY-XXX)
  // ─────────────────────────────────────────────
  async create(
    dto: CreateIncidentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
    idempotencyKey?: string,
    options?: { intake: boolean },
  ) {
    const normalizedKey = idempotencyKey?.trim();
    if (
      normalizedKey &&
      (normalizedKey.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(normalizedKey))
    ) {
      throw new BadRequestException('Idempotency-Key không hợp lệ');
    }
    const requestHash = normalizedKey
      ? createRequestHash(
          options?.intake
            ? ({ ...dto, __incidentIntake: true } as CreateIncidentDto)
            : dto,
        )
      : undefined;
    const findPreviousRequest = () =>
      this.prisma.incident.findFirst({
        where: {
          createdById: actorId,
          createRequestKey: normalizedKey,
          deletedAt: null,
        },
        include: {
          investigator: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
      });
    if (normalizedKey) {
      const previous = await findPreviousRequest();
      if (previous) {
        this.checkRecordInScope(previous, dataScope);
        if (previous.createRequestHash !== requestHash) {
          throw new ConflictException(
            'Idempotency-Key đã được dùng với dữ liệu khác',
          );
        }
        return {
          success: true,
          data: previous,
          message: 'Tạo vụ việc thành công',
        };
      }
    }
    const duplicateCandidates = await this.findDuplicateCandidates(
      {
        name: dto.name,
        reporter: dto.benVu,
        idNumber: dto.cmndNguoiToGiac,
        phone: dto.sdtNguoiToGiac,
        content: dto.description,
        date: dto.ngayDeXuat ?? dto.fromDate ?? dto.ngayXayRa,
        location: dto.diaChiXayRa,
      },
      undefined,
      dataScope,
    );
    // Một request cùng khóa có thể đã commit trong lúc request hiện tại đang rà trùng.
    // Kiểm tra lại trước khi yêu cầu xác nhận để bản ghi vừa tạo không bị xem là
    // ứng viên trùng của chính lần thử lại.
    if (normalizedKey) {
      const previous = await findPreviousRequest();
      if (previous) {
        this.checkRecordInScope(previous, dataScope);
        if (previous.createRequestHash !== requestHash) {
          throw new ConflictException(
            'Idempotency-Key đã được dùng với dữ liệu khác',
          );
        }
        return {
          success: true,
          data: previous,
          message: 'Tạo vụ việc thành công',
        };
      }
    }
    const reviewedDuplicateIds = assertReviewedCandidates(
      duplicateCandidates,
      dto.acknowledgedDuplicateIds,
    );
    // v0.33.0.0: ward officer auto-set assignedTeamId
    const effectiveAssignedTeamId =
      (dataScope?.isWardOfficer ? dataScope.wardTeamId : null) ??
      dto.assignedTeamId;
    if (dto.fromDate && dto.toDate) {
      if (new Date(dto.fromDate) > new Date(dto.toDate)) {
        throw new BadRequestException('Từ ngày không được lớn hơn Đến ngày');
      }
    }

    const occurredOn = dto.ngayXayRa ? new Date(dto.ngayXayRa) : null;
    this.assertOffenceDateSane(
      occurredOn,
      dto.ngayTiepNhanNguonTin ? new Date(dto.ngayTiepNhanNguonTin) : null,
    );
    this.assertOccurredNotAfterDetected(
      occurredOn,
      dto.toDate ? new Date(dto.toDate) : null,
    );

    if (dto.investigatorId) {
      const user = await this.prisma.user.findUnique({
        where: { id: dto.investigatorId },
      });
      if (!user) throw new BadRequestException('Điều tra viên không tồn tại');
    }

    // Auto-calculate deadline: ngayTiepNhan + THOI_HAN_XAC_MINH (via versioning workflow)
    // Snapshot the active rule version's id + max-extensions count so future
    // policy changes don't retroactively alter this incident's deadline math.
    let computedDeadline: Date | undefined;
    let deadlineRuleVersionId: string | null = null;
    let maxExtensionsSnapshot: number | null = null;
    if (dto.deadline) {
      computedDeadline = new Date(dto.deadline);
    } else if (dto.ngayDeXuat) {
      const xacMinhRule =
        await this.deadlineRules.getActive('THOI_HAN_XAC_MINH');
      if (!xacMinhRule) {
        throw new BadRequestException(
          'Không có quy tắc THOI_HAN_XAC_MINH đang hiệu lực. Liên hệ admin chạy seed/migration.',
        );
      }
      computedDeadline = tinhThoiHan(
        new Date(dto.ngayDeXuat),
        xacMinhRule.value,
      );
      deadlineRuleVersionId = xacMinhRule.id;
    }

    // Always snapshot max-extensions count at creation time (frozen even when admin lowers limit later)
    const maxExtRule = await this.deadlineRules.getActive(
      'SO_LAN_GIA_HAN_TOI_DA',
    );
    if (maxExtRule) maxExtensionsSnapshot = maxExtRule.value;

    let record: IncidentWithInvestigator;
    try {
      record = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const { number: code, logId } = await this.docNums.commitWithTx(
            'INCIDENT',
            { userId: actorId },
            tx,
          );
          const rec = await tx.incident.create({
            data: {
              code,
              name: dto.name,
              incidentType: dto.incidentType,
              description: dto.description,
              fromDate: dto.fromDate ? new Date(dto.fromDate) : undefined,
              toDate: dto.toDate ? new Date(dto.toDate) : undefined,
              deadline: computedDeadline,
              deadlineRuleVersionId: deadlineRuleVersionId ?? undefined,
              maxExtensionsSnapshot: maxExtensionsSnapshot ?? undefined,
              unitId: dto.unitId,
              investigatorId: dto.investigatorId,
              sourcePetitionId: dto.sourcePetitionId,
              doiTuongCaNhan: dto.doiTuongCaNhan,
              doiTuongToChuc: dto.doiTuongToChuc,
              loaiDonVu: dto.loaiDonVu,
              nguonPhatTin: dto.nguonPhatTin,
              phuongThucTiepNhan: dto.phuongThucTiepNhan,
              benVu: dto.benVu,
              donViGiaiQuyet: dto.donViGiaiQuyet,
              ngayDeXuat: dto.ngayDeXuat ? new Date(dto.ngayDeXuat) : undefined,
              // Không chọn thì người tạo là người nhập — cột/bộ lọc/thẻ tìm "Người nhập" đọc ô này.
              canBoNhapId: dto.canBoNhapId || actorId,
              assignedTeamId: effectiveAssignedTeamId, // v0.33: ward officer override
              createdById: actorId,
              createRequestKey: normalizedKey,
              createRequestHash: requestHash,
              soQuyetDinh: dto.soQuyetDinh,
              ngayQuyetDinh: dto.ngayQuyetDinh
                ? new Date(dto.ngayQuyetDinh)
                : undefined,
              soQDPhanCongNguonTin: dto.soQDPhanCongNguonTin,
              ngayQDPhanCongNguonTin: dto.ngayQDPhanCongNguonTin
                ? new Date(dto.ngayQDPhanCongNguonTin)
                : undefined,
              canCuKhongKhoiTo: dto.canCuKhongKhoiTo,
              canCuTamDinhChi: dto.canCuTamDinhChi,
              phanLoaiDanSuText: dto.phanLoaiDanSuText,
              lyDoKhongKhoiTo: dto.lyDoKhongKhoiTo,
              lyDoTamDinhChiVuViec: dto.lyDoTamDinhChiVuViec, // PR-8 multi
              lyDoTamDinhChiText: dto.lyDoTamDinhChiText ?? dto.lyDoTamDinhChi,
              diaChiXayRa: dto.diaChiXayRa,
              capDoToiPham: dto.capDoToiPham,
              ngayXayRa: dto.ngayXayRa ? new Date(dto.ngayXayRa) : undefined,
              sdtNguoiToGiac: dto.sdtNguoiToGiac,
              diaChiNguoiToGiac: dto.diaChiNguoiToGiac,
              cmndNguoiToGiac: dto.cmndNguoiToGiac,
              ketQuaXuLy: dto.ketQuaXuLy,
              // PR 5 hotfix #111: codex post-merge phát hiện 2 fields bị silently dropped.
              // Regression tested: incidents.service.spec.ts "hotfix #111 regression".
              loaiKetQua: dto.loaiKetQua,
              canCuKhoiToCode: dto.canCuKhoiToCode,
              tinhTrangHoSo: dto.tinhTrangHoSo,
              tinhTrangThoiHieu: dto.tinhTrangThoiHieu,
              nguoiQuyetDinh: dto.nguoiQuyetDinh,
              tienDoKhacPhucTDC: dto.tienDoKhacPhucTDC,
              tdcKhacPhucLyDoBienPhap: dto.tdcKhacPhucLyDoBienPhap,
              tdcKhacPhucBienBan: dto.tdcKhacPhucBienBan,
              soQuyetDinhTamDinhChiVV: dto.soQuyetDinhTamDinhChiVV,
              ngayTamDinhChiVV: dto.ngayTamDinhChiVV
                ? new Date(dto.ngayTamDinhChiVV)
                : undefined,
              soQuyetDinhPhucHoiVV: dto.soQuyetDinhPhucHoiVV,
              ngayPhucHoiVV: dto.ngayPhucHoiVV
                ? new Date(dto.ngayPhucHoiVV)
                : undefined,
              ngayHetThoiHieuVV: dto.ngayHetThoiHieuVV
                ? new Date(dto.ngayHetThoiHieuVV)
                : undefined,
              soQDKhongKhoiTo: dto.soQDKhongKhoiTo,
              ngayQDKhongKhoiTo: dto.ngayQDKhongKhoiTo
                ? new Date(dto.ngayQDKhongKhoiTo)
                : undefined,
              xacDinhVuViecTamDung: dto.xacDinhVuViecTamDung,
              laCongNgheCaoVV: dto.laCongNgheCaoVV,
              // ── Field-parity ĐẦY ĐỦ (feat/legacy-field-parity) — field intake hệ cũ ──
              nhanXet: dto.nhanXet,
              ngayTiepNhanNguonTin: dto.ngayTiepNhanNguonTin
                ? new Date(dto.ngayTiepNhanNguonTin)
                : undefined,
              loaiThongTin: dto.loaiThongTin,
              ngayVietDon: dto.ngayVietDon
                ? new Date(dto.ngayVietDon)
                : undefined,
              // Hai cột chữ đi CÙNG cột ngày — xem chú thích ở nhánh update.
              ngayVietDonEdtf: dto.ngayVietDonEdtf || undefined,
              ngayVietDonChu: dto.ngayVietDonChu?.trim() || undefined,
              ghiChuTrungDon: dto.ghiChuTrungDon,
              baoCaoBanGiamDoc: dto.baoCaoBanGiamDoc,
              ngayGiaoDonViGiaiQuyet: dto.ngayGiaoDonViGiaiQuyet
                ? new Date(dto.ngayGiaoDonViGiaiQuyet)
                : undefined,
              toiDanhBanDau: dto.toiDanhBanDau,
              soPhieuChuyen: dto.soPhieuChuyen,
              ngayPhieuChuyen: dto.ngayPhieuChuyen
                ? new Date(dto.ngayPhieuChuyen)
                : undefined,
              doVatTaiLieuKemTheo: dto.doVatTaiLieuKemTheo,
              phanLoaiToiPhamLinhVuc: dto.phanLoaiToiPhamLinhVuc,
              phanLoaiHoSoNoiBo: dto.phanLoaiHoSoNoiBo,
              lanhDaoToTung: dto.lanhDaoToTung,
              dieuTraVien: dto.dieuTraVien,
              dieuTraVienPhuongXa: dto.dieuTraVienPhuongXa,
              noiCapCccd: dto.noiCapCccd,
              ngayCapCccd: dto.ngayCapCccd
                ? new Date(dto.ngayCapCccd)
                : undefined,
              deXuat: dto.deXuat,
              yeuCauBoSung: dto.yeuCauBoSung,
              ghiChuKhac: dto.ghiChuKhac,
              crimeChinhId: dto.crimeChinhId,
              phanLoaiNguonTinBanDau: dto.phanLoaiNguonTinBanDau,
              baoCaoBanGiamDocText: dto.baoCaoBanGiamDocText,
              chuyenTuDonVi: dto.chuyenTuDonVi,
              chuyenDenDonVi: dto.chuyenDenDonVi,
              sinhNamNguoiToGiac: dto.sinhNamNguoiToGiac,
              // Ô hệ cũ chưa có cột riêng — form 10 tab gửi ngay ở màn TẠO MỚI. Bỏ ở đây thì DTO
              // nhận rồi vứt: cán bộ gõ vào lúc tạo, bấm Lưu, và mất trắng.
              ...(dto.metadata !== undefined
                ? {
                    metadata: userEnteredLegacyMetadata(
                      dto.metadata,
                    ) as Prisma.InputJsonValue,
                  }
                : {}),
              status: IncidentStatus.TIEP_NHAN,
              intakeStage: options?.intake ? 'PHAN_LOAI' : undefined,
            },
            include: {
              investigator: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  username: true,
                },
              },
            },
          });
          await tx.documentNumberLog.update({
            where: { id: logId },
            data: { documentId: rec.id },
          });
          // One outbox row in the same transaction: the flow is applied after the record is saved, never inside it.
          await this.processingOutbox?.enqueue(
            tx,
            'INCIDENT',
            rec.id,
            'CREATED',
          );
          // Same transaction as the record: saved together with its link to the scans it was filled from, or not at all.
          await this.ocrBinder?.bindIfRequested(tx, dto, {
            entity: 'INCIDENT',
            recordId: rec.id,
            userId: actorId,
          });
          await this.audit.log(
            {
              userId: actorId,
              action: 'INCIDENT_CREATED',
              subject: 'Incident',
              subjectId: rec.id,
              metadata: {
                code: rec.code,
                name: rec.name,
                status: rec.status,
                reviewedDuplicateIds,
              },
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
            tx,
          );
          return rec;
        },
      );
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002' && normalizedKey) {
        const previous = await findPreviousRequest();
        if (previous) {
          this.checkRecordInScope(previous, dataScope);
          if (previous.createRequestHash === requestHash) {
            return {
              success: true,
              data: previous,
              message: 'Tạo vụ việc thành công',
            };
          }
          throw new ConflictException(
            'Idempotency-Key đã được dùng với dữ liệu khác',
          );
        }
      }
      throw error;
    }

    return { success: true, data: record, message: 'Tạo vụ việc thành công' };
  }

  // ─────────────────────────────────────────────
  // UPDATE (status removed — use updateStatus)
  // ─────────────────────────────────────────────
  async update(
    id: string,
    dto: UpdateIncidentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    if (dto.investigatorId !== undefined || dto.assignedTeamId !== undefined) {
      throw new BadRequestException(
        'Phân công vụ việc phải thực hiện qua chức năng phân công chuyên biệt',
      );
    }
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing)
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    this.checkWriteScope(existing, dataScope);
    if (
      existing.intakeStage &&
      existing.intakeStage !== 'DA_NHAN' &&
      ((dto.assignedTeamId !== undefined &&
        dto.assignedTeamId !== existing.assignedTeamId) ||
        (dto.investigatorId !== undefined &&
          dto.investigatorId !== existing.investigatorId))
    ) {
      throw new BadRequestException(
        'Cần xác nhận nhận hồ sơ trước khi phân công',
      );
    }

    const currentValue = <T>(incoming: T | undefined, stored: T): T =>
      incoming === undefined ? stored : incoming;
    const duplicateCandidates = await this.findDuplicateCandidates(
      {
        name: currentValue(dto.name, existing.name),
        reporter: currentValue(dto.benVu, existing.benVu),
        idNumber: currentValue(dto.cmndNguoiToGiac, existing.cmndNguoiToGiac),
        phone: currentValue(dto.sdtNguoiToGiac, existing.sdtNguoiToGiac),
        content: currentValue(dto.description, existing.description),
        date:
          dto.ngayDeXuat === undefined
            ? existing.ngayDeXuat?.toISOString().slice(0, 10)
            : dto.ngayDeXuat,
        location: currentValue(dto.diaChiXayRa, existing.diaChiXayRa),
      },
      id,
      dataScope,
    );
    const reviewedDuplicateIds = assertReviewedCandidates(
      duplicateCandidates,
      dto.acknowledgedDuplicateIds,
    );

    // The form no longer sends `fromDate` (the offence date is `ngayXayRa`); a client that still does is judged as before.
    if (dto.fromDate !== undefined) {
      const fromDate = dto.fromDate ?? existing.fromDate?.toISOString();
      const toDate = dto.toDate ?? existing.toDate?.toISOString();
      if (fromDate && toDate) {
        if (new Date(fromDate) > new Date(toDate)) {
          throw new BadRequestException('Từ ngày không được lớn hơn Đến ngày');
        }
      }
    }

    // The offence date against the receipt date and the detection date is judged only when THIS save changes one of
    // the dates. The form sends every date on every save, so "sent" is not "changed": a row saved with an old, already
    // inconsistent pair is not refused for what the person did not touch.
    const occurredChanged = offenceDayChanged(
      dto.ngayXayRa,
      existing.ngayXayRa,
    );
    const receiptChanged = offenceDayChanged(
      dto.ngayTiepNhanNguonTin,
      existing.ngayTiepNhanNguonTin,
    );
    const detectedChanged = offenceDayChanged(dto.toDate, existing.toDate);
    const dayAfterSave = (
      incoming: string | null | undefined,
      stored: Date | null,
    ) =>
      incoming === undefined ? stored : incoming ? new Date(incoming) : null;
    const occurredAfterSave = dayAfterSave(dto.ngayXayRa, existing.ngayXayRa);
    if (occurredChanged || receiptChanged) {
      this.assertOffenceDateSane(
        occurredAfterSave,
        dayAfterSave(dto.ngayTiepNhanNguonTin, existing.ngayTiepNhanNguonTin),
      );
    }
    if (occurredChanged || detectedChanged) {
      this.assertOccurredNotAfterDetected(
        occurredAfterSave,
        dayAfterSave(dto.toDate, existing.toDate),
      );
    }

    // The columns the register writes (decision, reasons, basis, restoration, limitation, review: K-02, BR-21) are not
    // on these lists: a body that still carries them is accepted and they are left as the register keeps them
    // (AC-115, BR-40). The limitation date follows the ACTIVE entry through `syncFromParent` below when a shared value
    // changes (BR-34); it is never taken from the form, with or without an entry (AC-R06: the cell is read-only).
    const updateData: Record<string, unknown> = {};
    const fields = [
      'name',
      'incidentType',
      'description',
      'unitId',
      'doiTuongCaNhan',
      'doiTuongToChuc',
      'loaiDonVu',
      'nguonPhatTin',
      'phuongThucTiepNhan',
      'benVu',
      'donViGiaiQuyet',
      'ketQuaXuLy',
      'tinhTrangHoSo',
      'tinhTrangThoiHieu',
      'nguoiQuyetDinh',
      'canBoNhapId',
      // PR 5 hotfix #111: codex post-merge phát hiện whitelist thiếu — PUT silently dropped.
      // Regression tested: incidents.service.spec.ts "update whitelist persists" test.
      'loaiKetQua',
      'canCuKhoiToCode',
      'soQuyetDinh',
      'lyDoKhongKhoiTo',
      'diaChiXayRa',
      'capDoToiPham',
      'sdtNguoiToGiac',
      'diaChiNguoiToGiac',
      'cmndNguoiToGiac',
      'laCongNgheCaoVV',
      // ── Field-parity hệ thống cũ (giai đoạn nguồn tin) ──
      'soQDPhanCongNguonTin',
      'canCuKhongKhoiTo',
      'phanLoaiDanSuText',
      // ── Field-parity TĐC tracking + tiến độ khắc phục ──
      'tienDoKhacPhucTDC',
      'tdcKhacPhucLyDoBienPhap',
      'tdcKhacPhucBienBan',
      // PR-6 — QĐ không khởi tố riêng + cờ tạm dừng
      'soQDKhongKhoiTo',
      'xacDinhVuViecTamDung',
      // ── Field-parity ĐẦY ĐỦ (feat/legacy-field-parity) — field intake hệ cũ ──
      'nhanXet',
      'loaiThongTin',
      'ghiChuTrungDon',
      'baoCaoBanGiamDoc',
      'toiDanhBanDau',
      'soPhieuChuyen',
      'doVatTaiLieuKemTheo',
      'phanLoaiToiPhamLinhVuc',
      'phanLoaiHoSoNoiBo',
      'lanhDaoToTung',
      'dieuTraVien',
      'dieuTraVienPhuongXa',
      'noiCapCccd',
      'deXuat',
      'yeuCauBoSung',
      'ghiChuKhac',
      // Ba cột hệ cũ thêm 27/08/2026 — thiếu ở đây thì DTO nhận nhưng service bỏ THẦM.
      'crimeChinhId',
      'phanLoaiNguonTinBanDau',
      'baoCaoBanGiamDocText',
      // Ba ô hệ cũ mà form 10 tab bắt đầu gửi lên — cột đã có sẵn, chỉ form chưa từng hiện.
      'chuyenTuDonVi',
      'chuyenDenDonVi',
      'sinhNamNguoiToGiac',
    ];
    for (const f of fields) {
      if ((dto as Record<string, unknown>)[f] !== undefined) {
        updateData[f] = (dto as Record<string, unknown>)[f];
      }
    }

    const dateFields = [
      'fromDate',
      'toDate',
      'deadline',
      'ngayDeXuat',
      'ngayQuyetDinh',
      'ngayQDPhanCongNguonTin',
      'ngayQDKhongKhoiTo',
      'ngayXayRa',
      // Field-parity đầy đủ — mốc ngày intake hệ cũ
      'ngayTiepNhanNguonTin',
      'ngayVietDon',
      'ngayGiaoDonViGiaiQuyet',
      'ngayPhieuChuyen',
      'ngayCapCccd',
    ];
    for (const f of dateFields) {
      if ((dto as Record<string, unknown>)[f] !== undefined) {
        const val = (dto as Record<string, unknown>)[f] as string | null;
        updateData[f] = val ? new Date(val) : null;
      }
    }

    /*
      Ngày viết đơn kiểu CHỮ — hai cột này KHÔNG đi qua `dateFields` được (chúng là chuỗi, và
      vòng lặp ấy gọi `new Date`). Bỏ sót chúng là lỗi lượt soát bắt 21/09/2026: ô nhập ghi
      `ngayVietDon = ""` khi chữ không đọc ra ngày, nên cán bộ mở hồ sơ CÓ ngày, gõ "Không ghi
      ngày" rồi Lưu là ngày cũ bị xoá NULL còn chữ thay thế không được ghi. DTO đã khai hai cột
      nên `forbidNonWhitelisted` cho qua — không 400, không log, chỉ mất.
    */
    if (dto.ngayVietDonEdtf !== undefined) {
      updateData.ngayVietDonEdtf = dto.ngayVietDonEdtf || null;
    }
    if (dto.ngayVietDonChu !== undefined) {
      updateData.ngayVietDonChu = dto.ngayVietDonChu?.trim() || null;
    }

    // MERGE metadata (dynamic legacy fields): giữ field cũ + ghi đè field sửa (an toàn data).
    if (dto.metadata !== undefined) {
      updateData.metadata = {
        ...((existing.metadata as Record<string, unknown> | null) ?? {}),
        ...userEnteredLegacyMetadata(dto.metadata),
      };
    }

    // A record whose flow keeps the deadline takes it from a step, not from this form.
    // The value the screen showed is left out of the update; a different day is refused.
    if (
      (await assertDeadlineNotManaged(
        this.deadlineWriter,
        this.prisma,
        'INCIDENT',
        id,
        updateData.deadline as Date | null | undefined,
      )) === 'SKIP'
    )
      delete updateData.deadline;

    // v0.30: INCIDENT_UPDATED via wrapUpdate — full before/after snapshot for inline diff.
    // One transaction with the register: an ACTIVE entry shares the classification, the days and the limitation date
    // with the incident, and follows this edit (BR-34).
    let record: IncidentWithInvestigator;
    try {
      record = await this.prisma.$transaction(async (tx) => {
        const saved = (await this.audit.wrapUpdate({
          fetchFn: () =>
            tx.incident.findUnique({
              where: { id },
              include: WITH_INVESTIGATOR,
            }),
          updateFn: () =>
            tx.incident.update({
              where: this.guardedWrite(existing, dto.expectedUpdatedAt),
              data: updateData,
              include: WITH_INVESTIGATOR,
            }),
          action: 'INCIDENT_UPDATED',
          subject: 'Incident',
          subjectId: id,
          userId: actorId,
          meta: { ipAddress: meta?.ipAddress, userAgent: meta?.userAgent },
          tx,
        })) as IncidentWithInvestigator;
        const limitationWritten =
          writesSharedValue(StayRecordKind.INCIDENT, updateData, existing) &&
          (await this.limitation.syncFromParent(
            tx,
            { kind: StayRecordKind.INCIDENT, id },
            {
              id: actorId,
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
          ));
        return limitationWritten
          ? ((await tx.incident.findUniqueOrThrow({
              where: { id },
              include: WITH_INVESTIGATOR,
            })) as IncidentWithInvestigator)
          : saved;
      });
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2025') {
        throw new ConflictException(
          'Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }
    // The entry in force may have followed this edit: its bell rings at once (L9.1).
    await this.stayAlerts?.runAfterRecordCommand({ incidentId: id });

    if (reviewedDuplicateIds.length > 0) {
      await this.audit.log({
        userId: actorId,
        action: 'INCIDENT_DUPLICATE_REVIEWED',
        subject: 'Incident',
        subjectId: id,
        metadata: { reviewedDuplicateIds },
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      });
    }

    return {
      success: true,
      data: record,
      message: 'Cập nhật vụ việc thành công',
    };
  }

  /**
   * The offence did not happen after the incident was received (AC-79: the register's own rule, one function for the
   * same pair) and not after today. The rules compare days as "YYYY-MM-DD" text, which orders right only from year 1000
   * (the text is not zero-padded): a legacy date older than that is left out, not misjudged.
   */
  private assertOffenceDateSane(
    occurredOn: Date | null,
    receivedOn: Date | null,
  ): void {
    if (!occurredOn || occurredOn.getUTCFullYear() < 1000) return;
    const today = new Date();
    const receipt =
      receivedOn && receivedOn.getUTCFullYear() >= 1000 ? receivedOn : null;
    assertSanity({ occurredOn, receivedOn: receipt }, { today });
    assertOccurredNotFuture(occurredOn, today);
  }

  /**
   * The offence date is not after the detection date ("Ngày phát hiện"): the check the form's "Từ ngày ≤ Đến ngày" was.
   * Compared as calendar days in Việt Nam by the rule, and (as above) not for a legacy year under 1000.
   */
  private assertOccurredNotAfterDetected(
    occurredOn: Date | null,
    detectedOn: Date | null,
  ): void {
    if (
      !occurredOn ||
      !detectedOn ||
      occurredOn.getUTCFullYear() < 1000 ||
      detectedOn.getUTCFullYear() < 1000
    )
      return;
    assertOccurredNotAfterDetected(occurredOn, detectedOn);
  }

  async updateResult(
    id: string,
    dto: UpdateIncidentResultDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    }
    this.checkWriteScope(existing, dataScope);

    const value = dto.ketQuaXuLy?.trim() || null;
    let record: { id: string; ketQuaXuLy: string | null; updatedAt: Date };
    try {
      record = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.incident.update({
          where: this.guardedWrite(existing, dto.expectedUpdatedAt),
          data: { ketQuaXuLy: value },
          select: { id: true, ketQuaXuLy: true, updatedAt: true },
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'INCIDENT_RESULT_UPDATED',
            subject: 'Incident',
            subjectId: id,
            metadata: { from: existing.ketQuaXuLy ?? null, to: value },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
        return updated;
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2025') {
        throw new ConflictException(
          'Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại danh sách và thử lại.',
        );
      }
      throw error;
    }

    return {
      success: true,
      data: record,
      message: 'Cập nhật kết quả xử lý thành công',
    };
  }

  // ─────────────────────────────────────────────
  // DELETE (soft delete)
  // ─────────────────────────────────────────────
  async delete(
    id: string,
    reason: string,
    actorId: string,
    actorRole: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    // 1. Fetch record with linked entities
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
      include: {
        petitions: { where: { deletedAt: null }, select: { id: true } },
        documents: { where: { deletedAt: null }, select: { id: true } },
        linkedCase: { select: { id: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    }

    // 1b. A record with an entry in force in a stay register is not deleted (BR-36, AC-103): the answer leads to the entry,
    // where the status rule below would only say that the record has moved on.
    await assertNoActiveStayEntry(
      this.prisma,
      StayRecordKind.INCIDENT,
      id,
      actorId,
    );

    // 2. Status check — only TIEP_NHAN can be deleted
    if (existing.status !== IncidentStatus.TIEP_NHAN) {
      throw new BadRequestException(
        'Chỉ xóa được vụ việc ở trạng thái Tiếp nhận. ' +
          'Vụ việc đã chuyển trạng thái không thể xóa.',
      );
    }

    // 3. Linked records check (petitions + documents remain blockers; linkedCaseId → SetNull v0.43)
    if (existing.petitions.length > 0) {
      throw new BadRequestException(
        `Không thể xóa: vụ việc đang liên kết ${existing.petitions.length} đơn thư. Nếu chuyển nhầm, mở đơn thư gốc rồi bấm Hoàn tác chuyển đổi.`,
      );
    }
    if (existing.documents.length > 0) {
      throw new BadRequestException(
        `Không thể xóa: vụ việc có ${existing.documents.length} tài liệu đính kèm`,
      );
    }
    // linkedCaseId: SetNull on delete (not a blocker — v0.43)

    // 4. Creator-or-admin check
    const isCreator = existing.createdById === actorId;
    const isAdmin = actorRole === ROLE_NAMES.ADMIN;
    if (!isCreator && !isAdmin) {
      throw new ForbiddenException(
        'Chỉ người tạo vụ việc hoặc quản trị viên mới được xóa',
      );
    }

    // 5. Time window check (default 72h, configurable via SystemSetting)
    const maxHours = await this.settings.getNumericValue(
      SETTINGS_KEY.THOI_HAN_XOA_VU_VIEC,
      72,
    );
    const hoursElapsed =
      (Date.now() - existing.createdAt.getTime()) / 3_600_000;
    if (hoursElapsed > maxHours && !isAdmin) {
      throw new BadRequestException(
        `Đã quá ${maxHours} giờ kể từ khi tạo. Chỉ quản trị viên mới xóa được.`,
      );
    }

    // 6. Reach of the permission to delete (outside enforcement: the write scope); a pending hand-off protects it.
    if (
      existing.intakeStage === 'CHO_NHAN' ||
      !recordInActionScope(
        {
          assignedTeamId: existing.assignedTeamId,
          ownerId: existing.investigatorId,
        },
        dataScope,
        'Incident',
        'delete',
      )
    )
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bản ghi này');

    // 7+8. Atomic transaction: SetNull + soft delete
    // v0.43: multi-write must be atomic — wrap in $transaction
    try {
      await this.caseBoundary.sourceDeletion(
        'Incident',
        id,
        actorId,
        async (tx) => {
          // Clear Case.linkedIncidentId for Cases sourced from this Incident (Branch-2 direction).
          // Run unconditionally — no-op if no Case has linkedIncidentId = id.
          // Two FK directions are independent: don't guard on existing.linkedCaseId.
          await tx.case.updateMany({
            where: { linkedIncidentId: id },
            data: { linkedIncidentId: null },
          });

          // Soft delete Incident; also clear linkedCaseId on the tombstone for data hygiene
          await tx.incident.update({
            where: this.guardedWrite(existing),
            data: { deletedAt: new Date(), linkedCaseId: null },
          });
          await this.audit.log(
            {
              userId: actorId,
              action: 'INCIDENT_DELETED',
              subject: 'Incident',
              subjectId: id,
              metadata: {
                code: existing.code,
                name: existing.name,
                reason,
                softDelete: true,
                hoursAfterCreation: Math.round(hoursElapsed),
                unlinkedCaseId: existing.linkedCaseId ?? null,
              },
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
            tx,
          );
        },
      );
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === 'P2025') {
        throw new BadRequestException(
          'Vụ việc đã được chỉnh sửa hoặc xóa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }

    // Audit log outside transaction (audit failure should not rollback delete)

    return {
      success: true,
      message: `Đã xóa vụ việc ${maHoSoNgan(existing.code)}`,
    };
  }

  // ─────────────────────────────────────────────
  // DELETE PREFLIGHT (v0.43) — kiểm tra điều kiện xóa Vụ việc
  // ─────────────────────────────────────────────
  async previewDelete(id: string, dataScope?: DataScope | null) {
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
      include: {
        linkedCase: { select: { id: true, name: true, caseCode: true } },
        petitions: { where: { deletedAt: null }, select: { id: true } },
        documents: { where: { deletedAt: null }, select: { id: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    }
    this.checkRecordInScope(existing, dataScope);

    const reasonsIfBlocked: string[] = [];
    if (existing.status !== IncidentStatus.TIEP_NHAN) {
      reasonsIfBlocked.push(
        `Trạng thái ${existing.status} không cho phép xóa.`,
      );
    }
    if (existing.petitions.length > 0) {
      reasonsIfBlocked.push(
        `${existing.petitions.length} đơn thư đang liên kết. Nếu chuyển nhầm, mở đơn thư gốc rồi bấm Hoàn tác chuyển đổi.`,
      );
    }
    if (existing.documents.length > 0) {
      reasonsIfBlocked.push(`${existing.documents.length} tài liệu đính kèm.`);
    }

    return {
      canDelete: reasonsIfBlocked.length === 0,
      status: existing.status,
      blockers: {
        petitions: existing.petitions.length,
        documents: existing.documents.length,
      },
      willUnlink: {
        case: existing.linkedCase ?? null,
      },
      reasonsIfBlocked,
    };
  }

  // ─────────────────────────────────────────────
  // UPDATE STATUS (with transition validation)
  // ─────────────────────────────────────────────
  async updateStatus(
    id: string,
    dto: UpdateStatusDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing)
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    this.checkWriteScope(existing, dataScope);

    this.checkReceivedForBusiness(existing);
    // Validate transition
    if (BUSINESS_RESULT_STATUSES.has(dto.status)) {
      throw new BadRequestException({
        code: 'BUSINESS_ACTION_REQUIRED',
        message:
          'Trạng thái này phải được thực hiện qua chức năng nghiệp vụ chuyên biệt (khởi tố, nhập vụ việc hoặc chuyển đơn vị).',
      });
    }
    const allowed = VALID_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(dto.status)) {
      // A suspension racing another one: the register's door names what happened (the incident changed since the
      // person read it, or it already has its entry) before the transition table would refuse it generically (AC-25).
      if (
        dto.status === IncidentStatus.TAM_DINH_CHI &&
        (await this.suspensionRaced(existing, dto))
      )
        return this.suspendThroughRegister(
          existing,
          dto,
          actorId,
          meta,
          dataScope,
        );
      throw new BadRequestException(
        `Không thể chuyển từ trạng thái ${existing.status} sang ${dto.status}`,
      );
    }

    // GAP-6: lyDoKhongKhoiTo required when transitioning to KHONG_KHOI_TO (Điều 157)
    // UpdateStatusDto vẫn single (modal đổi trạng thái chọn 1 căn cứ) — cột là mảng nên wrap khi ghi.
    if (dto.status === IncidentStatus.KHONG_KHOI_TO && !dto.lyDoKhongKhoiTo) {
      throw new BadRequestException(
        'Bắt buộc cung cấp lý do không khởi tố (lyDoKhongKhoiTo) theo Điều 157 BLTTHS 2015',
      );
    }

    // Into and out of Tạm đình chỉ only through the register's one door (BR-03, BR-31), whatever its switch (BR-26).
    if (dto.status === IncidentStatus.TAM_DINH_CHI)
      return this.suspendThroughRegister(
        existing,
        dto,
        actorId,
        meta,
        dataScope,
      );
    if (dto.status === IncidentStatus.PHUC_HOI_NGUON_TIN)
      return this.restoreThroughRegister(existing, dto, actorId, meta);
    // The two expiry statuses end the suspension entry EXPIRED in the same transaction (L6.3, BR-12).
    if (
      dto.status === IncidentStatus.TDC_HET_THOI_HIEU ||
      dto.status === IncidentStatus.TDC_HTH_KHONG_KT
    )
      return this.expireThroughRegister(existing, dto, actorId, meta);

    // The decision of an assignment or of "không khởi tố", written with the status.
    const assignment =
      dto.status === IncidentStatus.DA_PHAN_CONG
        ? legacyDecision(
            dto,
            existing.soQDPhanCongNguonTin,
            existing.ngayQDPhanCongNguonTin,
          )
        : null;
    const notProsecuted =
      dto.status === IncidentStatus.KHONG_KHOI_TO
        ? legacyDecision(
            dto,
            existing.soQDKhongKhoiTo,
            existing.ngayQDKhongKhoiTo,
          )
        : null;
    let record: IncidentWithInvestigator;
    try {
      record = await this.prisma.$transaction(async (tx) => {
        const changed = await tx.incident.update({
          where: this.guardedWrite(existing, dto.expectedUpdatedAt),
          data: {
            status: dto.status,
            ...(assignment && {
              soQDPhanCongNguonTin: assignment.number,
              ngayQDPhanCongNguonTin: assignment.date,
            }),
            ...(notProsecuted && {
              soQDKhongKhoiTo: notProsecuted.number,
              ngayQDKhongKhoiTo: notProsecuted.date,
              canCuKhongKhoiTo: dto.canCu ?? existing.canCuKhongKhoiTo,
            }),
            // Đóng mốc giải quyết ngay tại đây. Báo cáo "đã giải quyết" đọc cột này, không đọc
            // `updatedAt` — nếu không đóng mốc thì hồ sơ giải quyết xong vẫn không vào kỳ nào.
            ...machMocGiaiQuyet(
              'incident',
              existing.status,
              dto.status,
              existing.ngayGiaiQuyet,
            ),
            ...(dto.lyDoKhongKhoiTo !== undefined && {
              lyDoKhongKhoiTo: [dto.lyDoKhongKhoiTo],
            }),
          },
          include: WITH_INVESTIGATOR,
        });
        await tx.incidentStatusHistory.create({
          data: {
            incidentId: id,
            fromStatus: existing.status,
            toStatus: dto.status,
            changedById: actorId,
            note: dto.note,
          },
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'INCIDENT_STATUS_CHANGED',
            subject: 'Incident',
            subjectId: id,
            metadata: {
              from: existing.status,
              to: dto.status,
              note: dto.note,
              ...(assignment && {
                decision: {
                  number: assignment.number,
                  date: assignment.date.toISOString(),
                },
                beforeDecision: {
                  number: existing.soQDPhanCongNguonTin,
                  date: existing.ngayQDPhanCongNguonTin?.toISOString(),
                },
              }),
              ...(notProsecuted && {
                decision: {
                  number: notProsecuted.number,
                  date: notProsecuted.date.toISOString(),
                },
                beforeDecision: {
                  number: existing.soQDKhongKhoiTo,
                  date: existing.ngayQDKhongKhoiTo?.toISOString(),
                },
              }),
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
        return changed;
      });
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2025') {
        throw new ConflictException(
          'Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }

    return {
      success: true,
      data: record,
      message: 'Cập nhật trạng thái thành công',
    };
  }

  /**
   * What the dialog S-10 offers for the custody of the entry (L1 step 2): the units the person may choose (the team
   * holding the incident, the default, and every working team the person reaches by team for changing an entry of the
   * suspension register), and the officers of those units with the investigator. Whatever the register's switch
   * (BR-26); the person must be able to write the incident.
   */
  async suspensionChoices(id: string, dataScope?: DataScope | null) {
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, assignedTeamId: true, investigatorId: true },
    });
    if (!existing)
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    this.checkWriteScope(existing, dataScope);
    const teams = await this.prisma.team.findMany({
      where: {
        OR: [
          { status: 'ACTIVE', wardId: null },
          ...(existing.assignedTeamId ? [{ id: existing.assignedTeamId }] : []),
        ],
      },
      select: { id: true, name: true },
      orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }],
    });
    const units = teams.filter(
      (team) =>
        team.id === existing.assignedTeamId ||
        unitChoosable(team.id, dataScope, StayRegisterKind.SUSPENSION),
    );
    const officers = await this.prisma.user.findMany({
      where: {
        OR: [
          {
            isActive: true,
            userTeams: { some: { teamId: { in: units.map((u) => u.id) } } },
          },
          ...(existing.investigatorId ? [{ id: existing.investigatorId }] : []),
        ],
      },
      select: { id: true, firstName: true, lastName: true, username: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { username: 'asc' }],
    });
    return { units, officers };
  }

  /**
   * Whether a suspension refused by the transition table was raced by another one: the stamp the person read is no
   * longer the incident's, or the incident already has its ACTIVE entry. The door then names it (record changed,
   * already in the register).
   */
  private async suspensionRaced(
    existing: Incident,
    dto: UpdateStatusDto,
  ): Promise<boolean> {
    if (
      dto.expectedUpdatedAt !== undefined &&
      new Date(dto.expectedUpdatedAt).getTime() !== existing.updatedAt.getTime()
    )
      return true;
    const active = await this.prisma.stayEntry.count({
      where: {
        incidentId: existing.id,
        register: StayRegisterKind.SUSPENSION,
        status: StayEntryStatus.ACTIVE,
      },
    });
    return active > 0;
  }

  /** The register's one door; built by the container always (no `@Optional`), so that BR-26 cannot be skipped. */
  private get door(): StayRegisterService {
    if (!this.stayRegister) {
      throw new Error(
        'IncidentsService was built without StayRegisterService: Tạm đình chỉ cannot be written without the register (BR-03)',
      );
    }
    return this.stayRegister;
  }

  /**
   * `PATCH /incidents/:id/status` to Tạm đình chỉ (L1, AC-R03): the legacy body still checked as before (decision
   * number and date, reasons; the basis optional, F5), then the register's door opens the entry and writes the incident
   * in one transaction. The fallback to the decision stored on the record holds only where the door takes it too: a
   * record never suspended; after a suspension those columns hold the EARLIER decision, which is never inherited.
   */
  private async suspendThroughRegister(
    existing: Incident,
    dto: UpdateStatusDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    const actor = {
      id: actorId,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    };
    // Checked before anything is opened; the door checks again under its lock what it owns.
    const earlierEntries = await this.prisma.stayEntry.count({
      where: {
        incidentId: existing.id,
        register: StayRegisterKind.SUSPENSION,
      },
    });
    const stored =
      existing.soLanTamDinhChiVV === 0 && earlierEntries === 0
        ? existing
        : null;
    legacyDecision(
      dto,
      stored?.soQuyetDinhTamDinhChiVV ?? null,
      stored?.ngayTamDinhChiVV ?? null,
    );
    const reasons =
      dto.lyDoTamDinhChiVuViec ?? stored?.lyDoTamDinhChiVuViec ?? [];
    if (reasons.length === 0)
      throw new BadRequestException('Bắt buộc lý do tạm đình chỉ');
    // The cells of the dialog S-10. The offence day is judged as an edit of the incident judges it, when it changes.
    if (offenceDayChanged(dto.ngayXayRa, existing.ngayXayRa)) {
      const occurredOn = dto.ngayXayRa ? new Date(dto.ngayXayRa) : null;
      this.assertOffenceDateSane(occurredOn, existing.ngayTiepNhanNguonTin);
      this.assertOccurredNotAfterDetected(occurredOn, existing.toDate);
    }

    const { record, entry, previousManualLimitation, recordLimitationBefore } =
      await this.prisma.$transaction(async (tx) => {
        const opened = await this.door.suspendIncident(
          tx,
          {
            incidentId: existing.id,
            expectedUpdatedAt: dto.expectedUpdatedAt,
            decisionNumber: dto.decisionNumber,
            decisionDate:
              dto.decisionDate !== undefined
                ? new Date(dto.decisionDate)
                : undefined,
            reasonCodes: dto.lyDoTamDinhChiVuViec,
            legalBasisClause: dto.legalBasisClause ?? dto.canCu,
            legalBasisContent: dto.legalBasisContent,
            assignedTeamId: dto.assignedTeamId,
            custodyOfficerId: dto.custodyOfficerId,
            fileStatusId: dto.fileStatusId,
            // The custody chosen, judged on the incident read under the door's lock.
            assertCustody: (locked) =>
              assertSuspensionCustodyInReach(locked, dto, dataScope),
            severity: dto.capDoToiPham,
            occurredOn:
              dto.ngayXayRa === undefined
                ? undefined
                : dto.ngayXayRa
                  ? new Date(dto.ngayXayRa)
                  : null,
            note: dto.note,
          },
          actor,
        );
        return {
          entry: opened.entry,
          // The limitation of this entry is the rule's; a date set by hand the time before is only suggested (AC-123).
          previousManualLimitation:
            await this.limitation.previousManualLimitation(tx, opened.entry),
          recordLimitationBefore: opened.recordLimitationBefore,
          record: await tx.incident.findUniqueOrThrow({
            where: { id: existing.id },
            include: WITH_INVESTIGATOR,
          }),
        };
      });
    // A new entry whose limitation may already be near or past its end (L9.1).
    await this.stayAlerts?.runAfterCommand([entry.id]);
    return {
      success: true,
      data: record,
      stayEntry: {
        id: entry.id,
        code: entry.code,
        previousManualLimitation,
        // The date typed on the incident before this opening replaced it (AC-30): suggested, never filled in.
        previousRecordLimitation: previousRecordLimitation(
          recordLimitationBefore,
          entry,
        ),
      },
      message: 'Cập nhật trạng thái thành công',
    };
  }

  /**
   * `PATCH /incidents/:id/status` to Phục hồi nguồn tin, taken as a restoration (BR-31, AC-R03, AC-101): the decision
   * number and date checked as before: the request's, else the ones stored, but only on a record never restored before
   * (after a restoration those columns hold the EARLIER decision, which is never inherited, as for a suspension). The
   * door opens a legacy entry when the incident has none (after reading its rule and locking the incident), closes it
   * and sends the incident back to its status before, through the marker. The basis may be left out (it stays empty).
   * The status before unknown: the one chosen in the request, else the door's default for the legacy route.
   */
  private async restoreThroughRegister(
    existing: Incident,
    dto: UpdateStatusDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ) {
    const earlierRestorations = await this.prisma.stayEntry.count({
      where: {
        incidentId: existing.id,
        register: StayRegisterKind.SUSPENSION,
        status: StayEntryStatus.RESTORED,
      },
    });
    const stored =
      existing.soLanTamDinhChiVV <= 1 && earlierRestorations === 0
        ? existing
        : null;
    const decision = legacyDecision(
      dto,
      stored?.soQuyetDinhPhucHoiVV ?? null,
      stored?.ngayPhucHoiVV ?? null,
    );
    const actor = {
      id: actorId,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    };
    const { record, entry } = await this.prisma.$transaction(async (tx) => {
      const restored = await this.door.restoreIncident(
        tx,
        {
          incidentId: existing.id,
          expectedUpdatedAt: dto.expectedUpdatedAt,
          restoreDecisionNumber: decision.number,
          restoreDecisionDate: decision.date,
          restoreBasis: dto.restoreBasis ?? dto.canCu,
          restoreResult: dto.restoreResult,
          chosenStatus: dto.restoreTargetStatus,
          basisOptional: true,
          openLegacyWhenMissing: true,
          defaultTargetByInvestigator: true,
          note: dto.note,
        },
        actor,
      );
      return {
        entry: restored.entry,
        record: await tx.incident.findUniqueOrThrow({
          where: { id: existing.id },
          include: WITH_INVESTIGATOR,
        }),
      };
    });
    return {
      success: true,
      data: record,
      stayEntry: { id: entry.id, code: entry.code },
      message: 'Cập nhật trạng thái thành công',
    };
  }

  /**
   * `PATCH /incidents/:id/status` to `TDC_HET_THOI_HIEU` or `TDC_HTH_KHONG_KT`, taken as the recording of the expiry (L6.3,
   * BR-12, AC-41): only once the limitation has run out, or cannot be computed and a reason is given (`canCu`, else
   * `note`); the number and the date of the decision are required. The door opens a legacy entry when the incident has
   * none, ends the entry EXPIRED and moves the incident, in one transaction.
   */
  private async expireThroughRegister(
    existing: Incident,
    dto: UpdateStatusDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ) {
    const decision = legacyDecision(dto, null, null);
    const actor = {
      id: actorId,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    };
    const { record, entry } = await this.prisma.$transaction(async (tx) => {
      const recorded = await this.door.recordExpiryForIncident(
        tx,
        {
          incidentId: existing.id,
          expectedUpdatedAt: dto.expectedUpdatedAt,
          decisionNumber: decision.number,
          decisionDate: decision.date,
          result: dto.status,
          reason: dto.canCu ?? dto.note,
          openLegacyWhenMissing: true,
          note: dto.note,
        },
        actor,
      );
      return {
        entry: recorded.entry,
        record: await tx.incident.findUniqueOrThrow({
          where: { id: existing.id },
          include: WITH_INVESTIGATOR,
        }),
      };
    });
    return {
      success: true,
      data: record,
      stayEntry: { id: entry.id, code: entry.code },
      message: 'Cập nhật trạng thái thành công',
    };
  }

  // ─────────────────────────────────────────────
  // EXTEND DEADLINE (Điều 147 khoản 2-3 BLTTHS 2015)
  // ─────────────────────────────────────────────
  async extendDeadline(
    id: string,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    const incident = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
    });
    if (!incident)
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    this.checkWriteScope(incident, dataScope);
    this.checkReceivedForBusiness(incident);
    // The extension of a record whose flow keeps the deadline happens on the step, not here.
    await assertExtensionNotManaged(
      this.deadlineWriter,
      this.prisma,
      'INCIDENT',
      id,
    );

    // Max-extensions: use snapshot taken at incident creation (frozen). Falls
    // back to current active rule for incidents created before the migration
    // (will already be backfilled but defensive).
    let maxExtensions = incident.maxExtensionsSnapshot;
    if (maxExtensions == null) {
      maxExtensions = await this.deadlineRules.getActiveValue(
        'SO_LAN_GIA_HAN_TOI_DA',
        2,
      );
    }
    if (incident.soLanGiaHan >= maxExtensions) {
      throw new BadRequestException(
        `Đã gia hạn tối đa ${maxExtensions} lần theo Điều 147 BLTTHS 2015`,
      );
    }

    // Extension days: live-read active rule (admin policy for extensions follows current rule).
    // Snapshot the rule version id used into giaHan1/2RuleVersionId so the historical
    // chain is preserved for VKS audit reconstruction.
    const settingKey =
      incident.soLanGiaHan === 0 ? 'THOI_HAN_GIA_HAN_1' : 'THOI_HAN_GIA_HAN_2';
    const extensionRule = await this.deadlineRules.getActive(settingKey);
    if (!extensionRule) {
      throw new BadRequestException(
        `Không có quy tắc ${settingKey} đang hiệu lực`,
      );
    }
    const extensionDays = extensionRule.value;
    if (extensionDays <= 0) {
      throw new BadRequestException(
        `Cấu hình ${settingKey} không hợp lệ (giá trị phải > 0)`,
      );
    }

    if (!incident.deadline) {
      throw new BadRequestException(
        'Vụ việc chưa có thời hạn — không thể gia hạn',
      );
    }
    const newDeadline = tinhHanSauGiaHan(incident.deadline, extensionDays);

    // Atomic: only update if soLanGiaHan hasn't changed since we read it (prevents double-extension race)
    const snapshotField =
      incident.soLanGiaHan === 0
        ? 'giaHan1RuleVersionId'
        : 'giaHan2RuleVersionId';
    const atomicResult = await this.prisma.incident.updateMany({
      where: {
        ...this.guardedWrite(incident),
        soLanGiaHan: incident.soLanGiaHan,
      },
      data: {
        deadline: newDeadline,
        soLanGiaHan: { increment: 1 },
        ngayGiaHan: new Date(),
        [snapshotField]: extensionRule.id,
      } as Prisma.IncidentUncheckedUpdateManyInput,
    });
    if (atomicResult.count === 0) {
      throw new BadRequestException(
        'Gia hạn thất bại — vui lòng thử lại (concurrent request detected)',
      );
    }
    const updated = await this.prisma.incident.findFirst({
      where: { id },
      include: {
        investigator: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
    });
    if (!updated)
      throw new NotFoundException(
        `Vụ việc không tồn tại sau khi cập nhật (id: ${id})`,
      );

    await this.audit.log({
      userId: actorId,
      action: 'INCIDENT_DEADLINE_EXTENDED',
      subject: 'Incident',
      subjectId: id,
      metadata: {
        soLanGiaHan: updated.soLanGiaHan,
        extensionDays,
        extensionRuleVersionId: extensionRule.id,
        newDeadline: updated.deadline,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return {
      success: true,
      data: updated,
      message: `Gia hạn lần ${updated.soLanGiaHan} thành công`,
    };
  }

  // ─────────────────────────────────────────────
  // GET STATS (count by status)
  // ─────────────────────────────────────────────
  // PR2/T1 — refactored để match PR1 Cases stats pattern:
  // - Takes QueryIncidentsStatsDto (status/limit/offset/sortBy/sortOrder omitted via OmitType)
  // - Returns { total, byStatus } exhaustive (every IncidentStatus key present, 0 if missing)
  // - Total derived from groupResults (single statement, snapshot consistent
  //   — /codex review P2 fix pattern applied here too)
  // - Strips status filter từ where (counts BY status, not filtered by it)
  async getStats(query: QueryIncidentsStatsDto, dataScope?: DataScope | null) {
    // Thẻ thống kê phải đếm CÙNG tập hồ sơ mà danh sách hiện — CÙNG hàm với getList và xuất Excel,
    // chỉ bỏ điều kiện trạng thái/giai đoạn để các chip vẫn đếm mọi trạng thái (`phase` cũng đã bị
    // OmitType chặn ở DTO stats).
    const { where, ky: kyThongKe } = await this.dungWhereDanhSach(
      query,
      dataScope,
      { boTrangThai: true },
    );

    // Initialize all IncidentStatus keys to 0 → exhaustive response shape
    const byStatus: Record<IncidentStatus, number> = Object.values(
      IncidentStatus,
    ).reduce(
      (acc, status) => {
        acc[status] = 0;
        return acc;
      },
      {} as Record<IncidentStatus, number>,
    );

    const groupResults = await this.prisma.incident.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    });

    let total = 0;
    for (const row of groupResults) {
      byStatus[row.status] = row._count._all;
      total += row._count._all;
    }

    // byGroup dùng chính PHASE_STATUSES — 4 thẻ thống kê Vụ việc trùng khít 4 giai đoạn BCA,
    // nên không cần bộ nhóm riêng.
    return {
      total,
      byStatus,
      byGroup: countByGroup(PHASE_STATUSES, byStatus),
      ky: kyThongKe,
    };
  }

  // ─────────────────────────────────────────────
  // MERGE INTO (nhập vào vụ khác)
  // ─────────────────────────────────────────────
  async mergeInto(
    id: string,
    dto: MergeIncidentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    if (id === dto.targetId) {
      throw new BadRequestException('Không thể nhập vụ việc vào chính nó');
    }

    try {
      const result = await this.caseBoundary.sourceMerge(
        id,
        dto.targetId,
        actorId,
        async (tx: Prisma.TransactionClient) => {
          // Khóa theo thứ tự cố định để hai lệnh đồng thời A→B và B→A không tạo vòng.
          const lockIds = [id, dto.targetId].sort();
          await tx.$queryRaw`SELECT "id" FROM "incidents" WHERE "id" IN (${Prisma.join(lockIds)}) ORDER BY "id" FOR UPDATE`;
          const [source, target] = await Promise.all([
            tx.incident.findFirst({ where: { id, deletedAt: null } }),
            tx.incident.findFirst({
              where: { id: dto.targetId, deletedAt: null },
            }),
          ]);
          if (!source)
            throw new NotFoundException(
              `Vụ việc nguồn không tồn tại (id: ${id})`,
            );
          if (!target)
            throw new NotFoundException(
              `Vụ việc đích không tồn tại (id: ${dto.targetId})`,
            );
          this.checkWriteScope(source, dataScope);
          this.checkReceivedForBusiness(source);
          this.checkWriteScope(target, dataScope);
          this.checkReceivedForBusiness(target);
          if (
            !(VALID_TRANSITIONS[source.status] ?? []).includes(
              IncidentStatus.DA_NHAP_VU_KHAC,
            )
          ) {
            throw new BadRequestException(
              `Không thể nhập vụ việc nguồn ở trạng thái ${source.status}`,
            );
          }
          if (
            target.mergedIntoId ||
            TERMINAL_STATUSES.includes(target.status)
          ) {
            throw new BadRequestException(
              'Vụ việc đích đã kết thúc hoặc đã được nhập vào vụ khác',
            );
          }

          await tx.incident.update({
            where: {
              id,
              ...(dto.expectedUpdatedAt
                ? { updatedAt: new Date(dto.expectedUpdatedAt) }
                : {}),
            },
            data: {
              status: IncidentStatus.DA_NHAP_VU_KHAC,
              ...machMocGiaiQuyet(
                'incident',
                source.status,
                IncidentStatus.DA_NHAP_VU_KHAC,
                source.ngayGiaiQuyet,
              ),
              mergedIntoId: dto.targetId,
            },
          });
          // Re-link petitions from source to target
          await tx.petition.updateMany({
            where: { linkedIncidentId: id },
            data: { linkedIncidentId: dto.targetId },
          });
          // Re-link documents from source to target
          await tx.document.updateMany({
            where: { incidentId: id },
            data: { incidentId: dto.targetId },
          });
          // Status history
          await tx.incidentStatusHistory.create({
            data: {
              incidentId: id,
              fromStatus: source.status,
              toStatus: IncidentStatus.DA_NHAP_VU_KHAC,
              changedById: actorId,
              note: `Nhập vào vụ việc ${target.code}`,
            },
          });
          await this.audit.log(
            {
              userId: actorId,
              action: 'INCIDENT_MERGED',
              subject: 'Incident',
              subjectId: id,
              metadata: { targetId: dto.targetId, targetCode: target.code },
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
            tx,
          );
          return target;
        },
      );
      return { success: true, message: `Đã nhập vụ việc vào ${maHoSoNgan(result.code)}` };
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2025') {
        throw new ConflictException(
          'Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }
  }

  // ─────────────────────────────────────────────
  // TRANSFER UNIT (chuyển đơn vị)
  // ─────────────────────────────────────────────
  async transferUnit(
    id: string,
    dto: TransferIncidentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    const destination = dto.donViMoi?.trim();
    if (!destination)
      throw new BadRequestException('Tên đơn vị mới không được để trống');
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing)
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    this.checkWriteScope(existing, dataScope);
    this.checkReceivedForBusiness(existing);
    if (
      !(VALID_TRANSITIONS[existing.status] ?? []).includes(
        IncidentStatus.DA_CHUYEN_DON_VI,
      )
    ) {
      throw new BadRequestException(
        `Không thể chuyển đơn vị khi vụ việc đang ở trạng thái ${existing.status}`,
      );
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.incident.update({
          where: this.guardedWrite(existing, dto.expectedUpdatedAt),
          data: {
            status: IncidentStatus.DA_CHUYEN_DON_VI,
            ...machMocGiaiQuyet(
              'incident',
              existing.status,
              IncidentStatus.DA_CHUYEN_DON_VI,
              existing.ngayGiaiQuyet,
            ),
            chuyenDenDonVi: destination,
          },
        });
        await tx.incidentStatusHistory.create({
          data: {
            incidentId: id,
            fromStatus: existing.status,
            toStatus: IncidentStatus.DA_CHUYEN_DON_VI,
            changedById: actorId,
            note: `Chuyển đến đơn vị: ${destination}`,
          },
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'INCIDENT_TRANSFERRED',
            subject: 'Incident',
            subjectId: id,
            metadata: {
              donViMoi: destination,
              donViCu: existing.unitId ?? existing.donViGiaiQuyet,
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
      });
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2025') {
        throw new ConflictException(
          'Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }

    return { success: true, message: `Đã chuyển vụ việc đến ${destination}` };
  }

  // ─────────────────────────────────────────────
  // ASSIGN INVESTIGATOR
  // ─────────────────────────────────────────────
  async assignInvestigator(
    id: string,
    dto: AssignInvestigatorDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    // v0.36.0.0: include assignedTeam.wardId + ward để compute escalation FROM ward
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: null },
      include: {
        assignedTeam: {
          select: {
            wardId: true,
            ward: { select: { name: true } },
          },
        },
      },
    });
    if (!existing)
      throw new NotFoundException(`Vụ việc không tồn tại (id: ${id})`);
    if (existing.intakeStage && existing.intakeStage !== 'DA_NHAN') {
      throw new BadRequestException(
        'Vụ việc đang chờ nhận; không thể phân công trước xác nhận nhận',
      );
    }
    if (!dataScope?.canDispatch) {
      this.checkWriteScope(existing, dataScope);
    }

    if (TERMINAL_STATUSES.includes(existing.status)) {
      throw new BadRequestException(
        'Không thể phân công điều tra viên cho vụ việc đã kết thúc',
      );
    }

    let investigator: {
      firstName: string | null;
      lastName: string | null;
    } | null = null;
    if (dto.investigatorId) {
      investigator = await this.prisma.user.findUnique({
        where: { id: dto.investigatorId },
      });
      if (!investigator) {
        throw new BadRequestException(
          `Điều tra viên không tồn tại (id: ${dto.investigatorId})`,
        );
      }
    }

    if (dto.assignedTeamId) {
      const teamExists = await this.prisma.team.findFirst({
        where: { id: dto.assignedTeamId, isActive: true },
      });
      if (!teamExists)
        throw new BadRequestException(
          `Tổ điều tra không tồn tại hoặc đã ngừng hoạt động (id: ${dto.assignedTeamId})`,
        );
      if (dto.investigatorId) {
        const member = await this.prisma.userTeam.findFirst({
          where: { userId: dto.investigatorId, teamId: dto.assignedTeamId },
        });
        if (!member)
          throw new BadRequestException(
            'Điều tra viên không thuộc tổ được chỉ định',
          );
      }
    }

    // Only a deadline the assignment CHANGES is refused: assigning a managed record without one stays possible.
    // A managed deadline is never in the data of the update, and without a deadline in the request the update does not
    // write the column at all (it used to write back the value read earlier, which could undo a concurrent extension).
    const writeDeadline =
      (await assertDeadlineNotManaged(
        this.deadlineWriter,
        this.prisma,
        'INCIDENT',
        id,
        dto.deadline ? new Date(dto.deadline) : undefined,
      )) === 'WRITE' && !!dto.deadline;

    // A suspended incident keeps its status (AC-R12); the write is guarded on the status read, so a concurrent change
    // of status is a conflict, never undone.
    const toVerification =
      !!dto.investigatorId && assignmentMovesToVerification(existing.status);
    let record: IncidentWithInvestigator;
    try {
      record = await this.prisma.incident.update({
        where: this.guardedWrite(existing, dto.expectedUpdatedAt),
        data: {
          ...(dto.assignedTeamId ? { assignedTeamId: dto.assignedTeamId } : {}),
          ...(dto.investigatorId !== undefined
            ? { investigatorId: dto.investigatorId }
            : {}),
          ...(writeDeadline ? { deadline: new Date(dto.deadline!) } : {}),
          status: toVerification
            ? IncidentStatus.DANG_XAC_MINH
            : existing.status,
          // Phân công cho điều tra viên là MỞ LẠI hồ sơ. Vụ việc đã kết thúc mà được phân
          // công lại thì phải XOÁ mốc giải quyết — giữ mốc cũ là để nó vừa đang mở vừa đã
          // xong, và vẫn nằm trong báo cáo của kỳ nó không còn thuộc về.
          ...machMocGiaiQuyet(
            'incident',
            existing.status,
            toVerification ? IncidentStatus.DANG_XAC_MINH : existing.status,
            existing.ngayGiaiQuyet,
          ),
        },
        include: {
          investigator: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
      });
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2025') {
        throw new ConflictException(
          'Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }

    await this.audit.log({
      userId: actorId,
      action: 'INCIDENT_ASSIGNED',
      subject: 'Incident',
      subjectId: id,
      metadata: {
        fromTeamId: existing.assignedTeamId ?? null,
        toTeamId: dto.assignedTeamId ?? existing.assignedTeamId ?? null,
        fromInvestigatorId: existing.investigatorId ?? null,
        toInvestigatorId: dto.investigatorId,
        investigatorName: investigator
          ? `${investigator.firstName ?? ''} ${investigator.lastName ?? ''}`.trim()
          : null,
        dispatchedBy: actorId,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    if (dto.investigatorId && dto.investigatorId !== existing.investigatorId) {
      const actor = await this.prisma.user.findUnique({
        where: { id: actorId },
        select: { firstName: true, lastName: true },
      });
      const byUserName = actor
        ? `${actor.firstName ?? ''} ${actor.lastName ?? ''}`.trim()
        : '';
      this.eventEmitter.emit(
        'incident.assigned',
        new IncidentAssignedEvent(
          id,
          existing.name,
          dto.investigatorId,
          actorId,
          byUserName,
        ),
      );
    }

    // v0.36.0.0: emit INCIDENT_ESCALATED_FROM_WARD khi ward team → non-ward team
    const existingWithTeam = existing as typeof existing & {
      assignedTeam: {
        wardId: string | null;
        ward: { name: string } | null;
      } | null;
    };
    const wasInWardTeam = existingWithTeam.assignedTeam?.wardId != null;
    const isReassigning =
      dto.assignedTeamId && dto.assignedTeamId !== existing.assignedTeamId;
    if (wasInWardTeam && isReassigning) {
      const newTeam = await this.prisma.team.findUnique({
        where: { id: dto.assignedTeamId! },
        select: { wardId: true },
      });
      if (newTeam && newTeam.wardId == null) {
        await this.audit.log({
          userId: actorId,
          action: 'INCIDENT_ESCALATED_FROM_WARD',
          subject: 'Incident',
          subjectId: id,
          metadata: {
            oldTeamId: existing.assignedTeamId,
            newTeamId: dto.assignedTeamId!,
            oldWardId: existingWithTeam.assignedTeam!.wardId,
            oldWardName: existingWithTeam.assignedTeam!.ward?.name ?? null,
          },
          ipAddress: meta?.ipAddress,
          userAgent: meta?.userAgent,
        });
      }
    }

    return {
      success: true,
      data: record,
      message: 'Phân công điều tra viên thành công',
    };
  }

  // ─────────────────────────────────────────────
  // PROSECUTE — Khởi tố → tạo Case (FIXED: transactional)
  // ─────────────────────────────────────────────
  async prosecute(
    id: string,
    dto: ProsecuteIncidentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    void dataScope;
    if (!dto.caseName?.trim() || !dto.prosecutionDecision?.trim()) {
      throw new BadRequestException(
        'Tên vụ án và số quyết định khởi tố không được để trống',
      );
    }
    if (
      !dto.prosecutionDate ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dto.prosecutionDate) ||
      !laNgayThat(dto.prosecutionDate)
    ) {
      throw new BadRequestException(
        'Ngày quyết định khởi tố bắt buộc và phải là ngày có thật (YYYY-MM-DD)',
      );
    }
    const prosecutionDate = new Date(dto.prosecutionDate);
    // FIXED: wrap in transaction for atomicity
    let result: Prisma.CaseGetPayload<object>;
    let replayed = false;
    try {
      const creation = await this.caseCreation.execute(
        {
          kind: 'Incident',
          sourceId: id,
          expectedUpdatedAt: dto.expectedUpdatedAt,
          requestKey: dto.requestKey,
          payload: { ...dto },
        },
        actorId,
        async (tx, currentSource, context) => {
          const existing = currentSource as Incident;
          this.checkWriteScope(existing, context.scope);

          this.checkReceivedForBusiness(existing);

          if (!canProsecuteIncidentStatus(existing.status)) {
            throw new BadRequestException(
              'Chỉ có thể khởi tố vụ việc đang ở trạng thái ĐANG XÁC MINH, ĐÃ PHÂN CÔNG hoặc PHỤC HỒI NGUỒN TIN',
            );
          }

          // Mã vụ án cấp qua CHÍNH bộ đếm CASE của đường tạo vụ án thường, cùng giao dịch (BUG-010, 19/09/2026 —
          // trước đây vụ án khởi tố từ vụ việc không có mã: chìm cuối danh sách, rơi khỏi tìm theo mã, bản in trống số).
          const { number: caseCode, logId: caseCodeLogId } =
            await this.docNums.commitWithTx('CASE', { userId: actorId }, tx);
          let caseRecord: Prisma.CaseGetPayload<object>;
          try {
            caseRecord = await tx.case.create({
              data: await context.prepare({
                caseCode,
                name: dto.caseName,
                crime: dto.crime,
                soQuyetDinhKhoiTo: dto.prosecutionDecision.trim(),
                ngayKhoiTo: prosecutionDate,
                ...incidentSourceToCase(existing),
                createdById: actorId,
                metadata: {
                  incidentSourceSnapshot: incidentSourceSnapshot(existing),
                },
                status: 'TIEP_NHAN',
                investigatorId: existing.investigatorId,
                // v0.37.1 PR-INC — provenance gap fix per eng review HIGH finding:
                // Incident prosecution path was creating Case without caseProvenance,
                // which would fail the NOT NULL constraint in PR-PROV-2 (Contract).
                caseProvenance: 'FROM_INCIDENT' as const,
                linkedIncidentId: id,
              }),
            });
          } catch (err: unknown) {
            if (
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === 'P2002'
            ) {
              throw new ConflictException(
                'Mã vụ án bị trùng, vui lòng thử lại',
              );
            }
            throw err;
          }
          await tx.documentNumberLog.update({
            where: { id: caseCodeLogId },
            data: { documentId: caseRecord.id },
          });
          await this.processingOutbox?.enqueue(
            tx,
            'CASE',
            caseRecord.id,
            'CONVERTED',
          );

          await tx.incident.update({
            where: {
              id,
              status: existing.status,
              linkedCaseId: null,
              ...(dto.expectedUpdatedAt || existing.updatedAt
                ? {
                    updatedAt: dto.expectedUpdatedAt
                      ? new Date(dto.expectedUpdatedAt)
                      : existing.updatedAt,
                  }
                : {}),
            },
            data: {
              status: IncidentStatus.DA_CHUYEN_VU_AN,
              // Khởi tố là KẾT QUẢ của việc giải quyết nguồn tin, không phải bỏ dở — đóng mốc.
              ...machMocGiaiQuyet(
                'incident',
                existing.status,
                IncidentStatus.DA_CHUYEN_VU_AN,
                existing.ngayGiaiQuyet,
              ),
              linkedCaseId: caseRecord.id,
            },
          });

          await tx.incidentStatusHistory.create({
            data: {
              incidentId: id,
              fromStatus: existing.status,
              toStatus: IncidentStatus.DA_CHUYEN_VU_AN,
              changedById: actorId,
              note: `Khởi tố thành vụ án: ${caseRecord.name}`,
            },
          });

          await this.audit.log(
            {
              userId: actorId,
              action: 'INCIDENT_PROSECUTED',
              subject: 'Incident',
              subjectId: id,
              metadata: { caseId: caseRecord.id, caseName: caseRecord.name },
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
            tx,
          );

          return caseRecord;
        },
      );
      result = creation.caseRecord;
      replayed = creation.replayed;
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2025') {
        throw new ConflictException(
          'Vụ việc đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }

    // Như đường tạo vụ án thường: báo "vụ án vừa được tạo" cho thủ trưởng (rà mã 19/09/2026 — trước đây vụ án sinh
    // từ chuyển đơn thư / khởi tố vụ việc không có thông báo).
    if (!replayed)
      this.eventEmitter.emit(
        'case.created',
        new CaseCreatedEvent(result.id, result.caseCode ?? '', actorId),
      );

    return {
      success: true,
      data: {
        incident: { id, status: IncidentStatus.DA_CHUYEN_VU_AN },
        case: result,
      },
      message: 'Khởi tố vụ việc thành vụ án thành công',
    };
  }

  // ─────────────────────────────────────────────
  // GET INVESTIGATORS (for FK select dropdown)
  // ─────────────────────────────────────────────
  async getInvestigators(search?: string) {
    const where: Prisma.UserWhereInput = {
      isActive: true,
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { username: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const users = await this.prisma.user.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        username: true,
        email: true,
        workId: true,
      },
      take: 50,
      orderBy: { lastName: 'asc' },
    });

    return { success: true, data: users };
  }

  // ─────────────────────────────────────────────
  // EXPORT DANH SÁCH (theo bộ lọc của màn Vụ việc)
  // ─────────────────────────────────────────────
  /**
   * Xuất Excel danh sách Vụ việc theo ĐÚNG bộ lọc và thứ tự của bảng (nút Xuất Excel trong khung Bộ lọc,
   * 18/09/2026). Cùng `dungWhereDanhSach`, `thuTuDanhSach`, `CHON_DONG_DANH_SACH_VU_VIEC` với màn danh
   * sách — không có đường thứ hai để lệch. Ghi nhật ký kiểm toán mỗi lần xuất.
   */
  async xuatDanhSach(
    query: QueryIncidentsDto & CotXuatDto,
    dataScope: DataScope | null | undefined,
    res: Response,
    actor?: { userId: string; ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    const cot = chonCotXuat(KHAI_COT_XUAT_VU_VIEC, tachCotXuat(query.cot));
    const { where, ky } = await this.dungWhereDanhSach(query, dataScope);
    const orderBy = this.thuTuDanhSach(
      query.sortBy,
      (query.sortOrder ?? 'desc') as ListSortOrder,
    );
    const soDong = await xuatDanhSachExcel<DongDanhSachVuViec>({
      res,
      tenTep: `danh-sach-vu-viec-${homNayVN()}.xlsx`,
      tenSheet: 'Vụ việc',
      tieuDe: 'DANH SÁCH VỤ VIỆC',
      phuDe:
        phuDeKyXuat(
          ky,
          query.fromDateRange,
          query.toDateRange,
          'Ngày đề xuất',
        ) + (query.historyStatus ? ' · ' + this.historyNotice() : ''),
      cot,
      demTong: () => this.prisma.incident.count({ where }),
      layIdTheoThuTu: async (toiDa) =>
        (
          await this.prisma.incident.findMany({
            where,
            orderBy,
            select: { id: true },
            take: toiDa,
          })
        ).map((d) => d.id),
      layDong: (ids) =>
        this.prisma.incident.findMany({
          where: { AND: [where, { id: { in: ids }, deletedAt: null }] },
          select: CHON_DONG_DANH_SACH_VU_VIEC,
        }),
    });
    if (actor) {
      await this.audit.log({
        userId: actor.userId,
        action: 'INCIDENT_EXPORTED',
        subject: 'Incident',
        metadata: { format: 'xlsx', kind: 'danh-sach', filters: query, soDong },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }
  }

  async xuatDayDu(
    query: QueryIncidentsDto,
    dataScope: DataScope | null | undefined,
    res: Response,
    actor?: { userId: string; ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    const { where, ky } = await this.dungWhereDanhSach(query, dataScope);
    const orderBy = this.thuTuDanhSach(
      query.sortBy,
      (query.sortOrder ?? 'desc') as ListSortOrder,
    );
    const soDong = await xuatDanhSachExcel<DongXuatDayDuModel>({
      res,
      tenTep: `vu-viec-day-du-${homNayVN()}.xlsx`,
      tenSheet: 'Vụ việc (đầy đủ)',
      tieuDe: 'DANH SÁCH VỤ VIỆC',
      phuDe:
        phuDeKyXuat(
          ky,
          query.fromDateRange,
          query.toDateRange,
          'Ngày đề xuất',
        ) + (query.historyStatus ? ' · ' + this.historyNotice() : ''),
      cot: KHAI_COT_XUAT_VU_VIEC_DAY_DU,
      sheetLienQuan: [
        {
          ten: 'Tài liệu',
          cot: COT_TAI_LIEU_VU_VIEC,
          demDong: (ids) =>
            this.prisma.document.count({
              where: { incidentId: { in: ids }, deletedAt: null },
            }),
          layDong: (row) =>
            row.documents as Record<string, unknown>[] | undefined,
        },
      ],
      demTong: () => this.prisma.incident.count({ where }),
      layIdTheoThuTu: async (toiDa) =>
        (
          await this.prisma.incident.findMany({
            where,
            orderBy,
            select: { id: true },
            take: toiDa,
          })
        ).map((row) => row.id),
      layDong: (ids) =>
        this.prisma.incident.findMany({
          where: { AND: [where, { id: { in: ids }, deletedAt: null }] },
          select: COT_CAN_CHO_XUAT_DAY_DU_VU_VIEC,
        }) as unknown as Promise<DongXuatDayDuModel[]>,
    });
    if (actor) {
      await this.audit.log({
        userId: actor.userId,
        action: 'INCIDENT_EXPORTED',
        subject: 'Incident',
        metadata: { format: 'xlsx', kind: 'day-du', filters: query, soDong },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }
  }

  // ─────────────────────────────────────────────
  // EXPORT WARD INCIDENTS (Vụ việc theo phường/xã)
  // ─────────────────────────────────────────────
  /**
   * Xuất đúng những gì màn Vụ việc phường/xã đang lọc: CÙNG tham số (`tk`, `wardTeamId`, `status`, ngày…)
   * và CÙNG điều kiện, thứ tự với `getList` (qua `dungWhereDanhSach`/`thuTuDanhSach`). Bản cũ lọc `unitId` (rỗng ở mọi
   * vụ việc), lọc ngày theo `createdAt` (ngày di trú), cắt ở 500 dòng và in cột Loại/Đơn vị trống.
   */
  async exportWardIncidents(
    query: QueryIncidentsDto,
    dataScope: DataScope | null | undefined,
    res: Response,
    actor?: { userId: string; ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    // Sprint 2 / S2.1 — audit log data export
    if (actor) {
      await this.audit.log({
        userId: actor.userId,
        action: 'INCIDENT_EXPORTED',
        subject: 'Incident',
        metadata: { format: 'xlsx', kind: 'ward', filters: query },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }

    // Same exporter as "Xuất Excel theo bộ lọc" (18/09/2026): same conditions and order as the screen;
    // previously looped `getList` 200 rows at a time (re-counting each page) and built the whole file in
    // memory.
    const { where, ky } = await this.dungWhereDanhSach(query, dataScope);
    const orderBy = this.thuTuDanhSach(
      query.sortBy,
      (query.sortOrder ?? 'desc') as ListSortOrder,
    );
    await xuatDanhSachExcel<DongDanhSachVuViec>({
      res,
      tenTep: `VuViecPhuongXa_${homNayVN()}.xlsx`,
      tenSheet: 'Vụ việc theo phường xã',
      tieuDe: 'DANH SÁCH VỤ VIỆC THEO PHƯỜNG/XÃ',
      // Subtitle states EXACTLY the date range applied (empty date inputs → admin default period).
      phuDe:
        phuDeKyXuat(
          ky,
          query.fromDateRange,
          query.toDateRange,
          'Ngày đề xuất',
        ) + (query.historyStatus ? ' · ' + this.historyNotice() : ''),
      cot: KHAI_COT_XUAT_VU_VIEC_PHUONG,
      demTong: () => this.prisma.incident.count({ where }),
      layIdTheoThuTu: async (toiDa) =>
        (
          await this.prisma.incident.findMany({
            where,
            orderBy,
            select: { id: true },
            take: toiDa,
          })
        ).map((d) => d.id),
      layDong: (ids) =>
        this.prisma.incident.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select: CHON_DONG_DANH_SACH_VU_VIEC,
        }),
      // The pre-existing ward file still returns a header-only file when nothing matches — keep that.
      choPhepRong: true,
    });
  }

  // ─────────────────────────────────────────────
  // RESTORE (v0.32.0.0) — khôi phục soft-deleted Incident (ADMIN only)
  // ─────────────────────────────────────────────
  async restore(
    id: string,
    reason: string,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ) {
    const existing = await this.prisma.incident.findFirst({
      where: { id, deletedAt: { not: null } },
    });
    if (!existing) {
      throw new NotFoundException(
        `Vụ việc không tồn tại hoặc chưa bị xóa (id: ${id})`,
      );
    }

    const hoursAfterDeletion =
      (Date.now() - existing.deletedAt!.getTime()) / 3_600_000;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.incident.update({
          where: { id, deletedAt: { not: null } },
          data: { deletedAt: null },
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'INCIDENT_RESTORED',
            subject: 'Incident',
            subjectId: id,
            metadata: {
              code: existing.code,
              name: existing.name,
              reason,
              hoursAfterDeletion: Math.round(hoursAfterDeletion),
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2025'
      ) {
        throw new BadRequestException(
          'Vụ việc đã được khôi phục bởi quản trị viên khác. Tải lại danh sách.',
        );
      }
      throw err;
    }

    return { success: true, message: 'Khôi phục vụ việc thành công' };
  }

  // ─────────────────────────────────────────────
  // LIST DELETED — paginated với enriched delete audit
  // ─────────────────────────────────────────────
  async listDeleted(query: {
    limit?: number;
    offset?: number;
    search?: string;
    tk?: string[];
  }) {
    const limit = Math.min(query.limit ?? 20, 100);
    const offset = query.offset ?? 0;

    const where: Prisma.IncidentWhereInput = { deletedAt: { not: null } };
    // CÙNG helper với danh sách chính: `search` cũ → thẻ "*", `tk` → thẻ theo cột (màn Khôi phục), khoá
    // lạ 400. Hồ sơ đã xoá vẫn có cột bóng do trigger giữ.
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.timKiem.dieuKien({ search: query.search, tk: query.tk }),
    );

    const [data, total] = await Promise.all([
      this.prisma.incident.findMany({
        where,
        orderBy: { deletedAt: 'desc' },
        skip: offset,
        take: limit,
        include: {
          createdBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
      }),
      this.prisma.incident.count({ where }),
    ]);

    const ids = data.map((c) => c.id);
    const deleteAudits =
      ids.length > 0
        ? await this.prisma.$queryRaw<
            Array<{
              subjectId: string;
              userId: string | null;
              metadata: unknown;
              createdAt: Date;
            }>
          >`
          SELECT DISTINCT ON ("subjectId") "subjectId", "userId", metadata, "createdAt"
          FROM "audit_logs"
          WHERE action = 'INCIDENT_DELETED' AND "subjectId" = ANY(${ids})
          ORDER BY "subjectId", "createdAt" DESC
        `
        : [];
    const audMap = new Map(deleteAudits.map((a) => [a.subjectId, a]));

    return {
      success: true,
      data: data.map((c) => ({ ...c, deleteAudit: audMap.get(c.id) ?? null })),
      total,
      page: Math.floor(offset / limit) + 1,
      pageSize: limit,
    };
  }
}
