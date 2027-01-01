import { overdueBefore } from '../common/utils/qua-han.util';
import { homNayVN, laThoiDiemTuongLai } from '../common/utils/thoi-gian-vn.util';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import type { Petition } from '@prisma/client';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';
import { OcrBinder } from '../ocr-import/binding/ocr-binder';
import { ProcessingOutboxService } from '../processing-flow/records/processing-outbox.service';
import { RecordStepAccessService } from '../processing-flow/records/record-step-access.service';
import { RecordListAlertService } from '../processing-flow/tracking/record-list-alert.service';
import { STEP_ONLY_WITHHELD, withoutKeys } from '../processing-flow/records/step-projection';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { assertDeadlineNotManaged } from '../processing-flow/records/deadline-managed.guard';
import { CaseEvidenceGovernanceService } from '../cases/evidence-governance/evidence-governance.service';
import {
  Injectable,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import {
  machMocGiaiQuyet,
  TRANG_THAI_KET_THUC,
} from '../common/trang-thai/trang-thai-ket-thuc';
import { Response } from 'express';
import * as ExcelJS from 'exceljs';
import { Document, Paragraph, TextRun, Packer, HeadingLevel } from 'docx';
import { PrismaService } from '../prisma/prisma.service';
import { dieuKienToPhuong } from '../common/utils/to-phuong.util';
import { AuditService } from '../audit/audit.service';
import { CreatePetitionDto } from './dto/create-petition.dto';
import { UpdatePetitionDto } from './dto/update-petition.dto';
import {
  buildPetitionCreateData,
  ngayVietDonKhiSua,
} from './petition-data.builder';
import { assignableTeam, isRootTeam, unitOfPerson } from './author-unit';
import {
  holdsPetitionPermission,
  mayAssignPetition,
  mayDeletePetition,
  mayEditPetition,
  mayReportResult,
  type PetitionInHand,
} from './petition-rights';
import { awaitingReport, NOT_REPORTED } from './awaiting-report';
import { caseFromPetition, incidentFromPetition } from './petition-carry-over';
import { assertSenderIdentity } from './sender-identity.rule';
import {
  assignmentMovesProcessing,
  PROCESSING_UNIT_WHERE,
  resolveProcessingTeam,
  unitsAfterProcessingChange,
} from './processing-unit';
import {
  isBlankResult,
  PetitionResultService,
  sameResult,
} from './results/petition-result.service';
import {
  CHANGED_BY_ANOTHER,
  isWriteConflict,
  orConflict,
  takeWriteLocks,
} from './write-locks';
import {
  PETITION_RESULT_ERROR,
  PetitionResultError,
} from './results/petition-result.codes';
import { QueryPetitionsDto } from './dto/query-petitions.dto';
import { QueryPetitionsStatsDto } from './dto/query-petitions-stats.dto';
import { QueryDuplicatesDto } from './dto/query-duplicates.dto';
import {
  COT_TIEU_CHI_TRUNG,
  LOAI_KHOI_NHOM_TRUNG,
  type DonTrong,
  type NhomDonTrung,
  type TieuChiTrung,
  NHAN_TIEU_CHI_TRUNG,
  SO_DON_MOI_NHOM,
  type TuyChonNhomTrung,
} from './don-trung.types';
import { ConvertToIncidentDto } from './dto/convert-incident.dto';
import { ConvertToCaseDto } from './dto/convert-case.dto';
import { AssignPetitionDto } from './dto/assign-petition.dto';
import { ExportPetitionsQueryDto } from './dto/export-petitions-query.dto';
import { Prisma, LoaiDon, PetitionStatus, CaseStatus } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  buildPetitionScopeFilter,
  recordReadable,
  scopeConditions,
  teamInScope,
} from '../common/utils/scope-filter.util';
import { PETITION_SCOPE_SELECT } from '../common/utils/precise-scope';
import { boDauTimKiem } from '../common/tim-kiem/bo-dau';
import {
  KHAI_COT_XUAT_DON_THU_DAY_DU,
  COT_CAN_CHO_XUAT_DAY_DU,
  type DongXuatDayDu,
} from './xuat-day-du-don-thu';
import { dieuKienSttCu } from '../common/utils/stt-cu.util';
import {
  apDungKyVaoWhere,
  phuDeKyXuat,
  TRUONG_NGAY_THONG_KE,
  type KyDaGiai,
} from '../common/utils/thong-ke-ky.util';
import { SettingsService } from '../settings/settings.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { BcaExcelHelper } from '../common/bca-excel.helper';
import {
  chonCotXuat,
  xuatDanhSachExcel,
} from '../common/xuat-danh-sach/xuat-danh-sach';
import {
  tachCotXuat,
  type CotXuatDto,
} from '../common/xuat-danh-sach/cot-xuat.dto';
import {
  chuoiMetadata,
  KHAI_COT_XUAT_DON_THU,
  KHAI_COT_XUAT_DON_THU_PHUONG,
} from './xuat-danh-sach-don-thu';
import { PETITION_STATUS_LABEL } from '../common/constants/status-labels.constants';
import { resolveGroup, countByGroup } from '../common/status-groups.util';
import { hoTenCanBo } from '../common/xuat-danh-sach/dinh-dang';
import { PERIOD_OF_REPORT, PETITION_STATUS_GROUPS } from './petitions.constants';
import { hoSoCodeVariants, maHoSoNgan } from '../common/utils/ho-so-code.util';
import {
  buildListOrderBy,
  type ListSortOrder,
} from '../common/utils/list-sort.util';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CaseCreatedEvent } from '../notifications/events/notification.events';
import {
  PetitionAssignedEvent,
  PetitionReceivedEvent,
} from '../notifications/events/notification.events';
import { CHON_CAN_BO_IN } from '../document-templates/chon-can-bo-in';
import {
  suyThuocThamQuyen,
  trangThaiTheoHuong,
  canDoiTrangThai,
} from './huong-xu-ly.rule';
import {
  TRUY_VAN_DANH_MUC_LOAI_THONG_TIN,
  lapChiMucLoaiThongTin,
  traLoaiTheoKhoa,
  type ChiMucLoaiThongTin,
} from './loai-thong-tin.rule';
import { khoaLoaiThongTin } from '../common/utils/khoa-loai-thong-tin.util';
import { KHOA_TAT_CA, noiVaoWhere } from '../common/tim-kiem/dieu-kien';
import { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { KHAI_TIM_KIEM_DON_THU } from '../common/tim-kiem/khai/don-thu.khai';
import { thoatLike } from '../common/tim-kiem/bo-dau';
import { assertReviewedCandidates } from '../common/duplicate-review/acknowledge';

/**
 * Tham số lọc chữ cũ của Đơn thư → khoá thẻ. Đường dẫn cũ và các ô tìm cũ (GlobalSearchBar, trang
 * khôi phục…) vẫn chạy, qua CÙNG điều kiện với thẻ — danh sách và thẻ số không lọc lệch nhau.
 * `unit` là "Đơn vị giải quyết" (cột `donViGiaiQuyet`), không phải đơn vị tiếp nhận.
 */
const THAM_SO_CU_DON_THU = {
  search: KHOA_TAT_CA,
  senderName: 'nguoiGui',
  unit: 'donViGiaiQuyet',
} as const;

/**
 * Cột một dòng danh sách Đơn thư — dùng CHUNG cho màn danh sách và tệp Excel xuất theo bộ lọc, để hai
 * nơi đọc đúng một bộ trường (18/09/2026).
 */
/**
 * Số gợi ý tên người gửi trả về mỗi lượt gõ.
 *
 * 10 là ngưỡng đọc hết được mà không phải cuộn: gõ `tran` khớp 3.517 tên, trả nhiều hơn chỉ đẩy
 * cán bộ sang đọc lướt rồi bỏ qua cả danh sách.
 */
/**
 * Trần dòng của nút "Xuất đầy đủ" — THẤP hơn hẳn trần chung `TRAN_XUAT_DANH_SACH = 50.000`.
 *
 * ĐO THẬT trên bản sao prod 22/09/2026, cộng 39 cột riêng + khối `metadata`, 46.741 hồ sơ
 * chưa xoá:
 *
 *     trung bình mỗi hồ sơ   2.492 byte chữ      (hồ sơ nặng nhất: 28.725 byte)
 *     5.000 dòng             ~12 MB chữ
 *     trọn bảng              ~111 MB chữ
 *
 * `res.destroy()` (`xuat-danh-sach.ts:133`) đã bịt lớp "tệp cụt mà HTTP 200", nên rủi ro còn
 * lại là THỜI GIAN và BỘ NHỚ, không phải tệp hỏng âm thầm. 12 MB chữ qua bộ ghi luồng là chịu
 * được; 111 MB thì không, và cũng không ai cần xuất trọn bảng từ một khung bộ lọc.
 *
 * Nút nằm trong bảng bộ lọc, nên ca dùng thật là MỘT KỲ báo cáo (~1–2 nghìn dòng). Vượt trần
 * thì báo rõ "thu hẹp bộ lọc rồi xuất lại", đúng cách trần chung đang làm.
 */
/**
 * Tên văn bản in trên MỌI tệp Excel xuất từ màn Đơn thư.
 *
 * Một hằng cho cả hai đường xuất: hai chuỗi chép tay là hai chỗ để lệch nhau, và lệch ở đây là
 * hai văn bản cùng nội dung mang hai cái tên khác nhau khi gửi trong ngành.
 */
export const TIEU_DE_XUAT_DON_THU = 'DANH SÁCH ĐƠN THƯ';

export const TRAN_XUAT_DAY_DU = 5_000;

export const GOI_Y_TEN_TOI_DA = 10;

/** Số ký tự tối thiểu mới hỏi gợi ý — xem chú thích trong `goiYTenNguoiGui`. */
export const GOI_Y_TEN_TOI_THIEU = 2;

/**
 * Chuỗi gõ dài hơn số này thì không hỏi. Bằng độ dài TÊN HỢP LỆ (`CreatePetitionDto.senderName` nhận tới 255): đặt thấp
 * hơn thì dán nguyên một tên tổ chức/người đại diện dài sẽ không tra ra gì, mà lặng lẽ. Vẫn chặn chuỗi lớn dò quét.
 */
export const GOI_Y_DON_TOI_DA_KY_TU_GO = 255;
/** Mỗi tên lấy tối đa bấy nhiêu đơn MỚI NHẤT để cán bộ nhận ra đúng người/đúng việc. */
export const GOI_Y_DON_MOI_TEN = 3;
/** Tổng số hàng gợi ý (đơn) trả về. */
export const GOI_Y_DON_TOI_DA_HANG = 12;
/** Tóm tắt nội dung dài hơn số ký tự này bị cắt (kèm …) — một hàng gợi ý không kéo cả nghìn chữ. */
export const GOI_Y_DON_TOI_DA_TOM_TAT = 1500;


const CHON_DONG_DANH_SACH_DON_THU = {
  id: true,
  stt: true,
  receivedDate: true,
  // Giờ tiếp nhận (HH:mm) hiện nhỏ dưới ngày ở cột "Ngày tiếp nhận" và đi theo vào bản xuất Excel. Truy vấn dùng `select`
  // tường minh nên thiếu khai ở đây là ô giờ luôn rỗng mà không lỗi.
  gioTiepNhan: true,
  // Cột "Ngày đề xuất" của danh sách đọc trường này — KHÔNG phải `receivedDate`, vốn
  // là ngày TIẾP NHẬN nguồn tin. Hai ngày lệch nhau ở 29.026/46.499 hồ sơ di trú.
  ngayDeXuat: true,
  // Khoá sắp thứ hai của danh sách (cùng ngày đề xuất thì STT số giảm dần). Màn Chuyển đội / Trả hồ sơ
  // gộp ba nguồn phải sắp lại theo ĐÚNG khoá này, nếu không trang 2 lặp/mất dòng (workflow.service.ts).
  sttSort: true,
  // Cột "Tóm tắt nội dung" đọc trường này: nó là cột ô cùng nhãn trên form ghi vào và
  // khớp bản gốc hệ cũ 46.497/46.497, trong khi `summary` là bản rút gọn suy lại.
  detailContent: true,
  unit: true,
  // Cột "Đơn vị giải quyết" của danh sách đọc trường này. Truy vấn dùng `select`
  // tường minh nên thiếu khai là cột luôn rỗng, không lỗi, không cảnh báo.
  donViGiaiQuyet: true,
  senderName: true,
  suspectedPerson: true,
  status: true,
  deadline: true,
  summary: true,
  // Ba cột hệ cũ hiển thị trên danh sách mà hệ mới chưa trả về. `summary` phủ
  // 99,99% đơn thư — thiếu nó thì cán bộ phải mở từng hồ sơ mới biết nội dung.
  loaiThongTin: true,
  nguonDon: true,
  ketQuaXuLyKhac: true,
  ketQuaBaoCaoLuc: true,
  // What the rights of the row are measured on (`rightsOf`), in memory: no query per row.
  ...PETITION_SCOPE_SELECT,
  sttCu: true,
  priority: true,
  petitionType: true,
  linkedCaseId: true,
  linkedIncidentId: true,
  createdAt: true,
  updatedAt: true,
  enteredBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      username: true,
    },
  },
  assignedTo: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      username: true,
    },
  },
  assignedTeam: {
    // `name` cho cột "Đội hiện tại" của màn Chuyển đội / Trả hồ sơ (trước đọc ô chữ `unit`, rỗng
    // ở mọi đơn); `ward.name` cho cột Phường/Xã của màn Đơn thư phường.
    select: { id: true, name: true, ward: { select: { name: true } } },
  },
  /*
    Sáu cột ngày mở cho tìm kiếm ngày 21/09/2026 (đo 46.741 đơn thật: tất cả đều ĐẦY dữ liệu mà
    trước đó không tìm được). Cột hiển thị ẩn sẵn trên bảng, nhưng PHẢI trả về ở đây — cột hiện
    ra rỗng vì API không trả là lớp hỏng im lặng dự án đã vấp nhiều lần.
  */
  ngayTiepNhanNguonTin: true,
  petitionDate: true,
  // ~4.4k đơn chỉ có ngày THIẾU thành phần: `petitionDate` rỗng, chữ nằm ở cột này.
  ngayVietDonEdtf: true,
  // Thiếu cột này thì cột "Ngày viết đơn" ở danh sách và tệp Excel rỗng đúng với hồ sơ
  // gộp nhiều đơn — lỗi đã xảy ra ba lần với cột EDTF, không lặp lại lần thứ tư.
  ngayVietDonChu: true,
  ngayGiaoDonViGiaiQuyet: true,
  ngayPhieuChuyen: true,
  senderIdIssueDate: true,
  /*
    Every other form field that holds data (03/11/2026): searchable, so each has a hidden list column and an export
    column. The select is explicit, so a field missing here renders as an empty column without any error.
  */
  soPhieuChuyen: true,
  nhanThay: true,
  deXuat: true,
  huongXuLy: true,
  raSoatTrung: true,
  baoCaoBanGiamDocText: true,
  ghiChuKhac: true,
  phuongThucThuDoan: true,
  phanLoaiNguonTin: true,
  laCongNgheCao: true,
  dieuTraVien: true,
  senderPhone: true,
  senderBirthYear: true,
  senderIdNumber: true,
  senderIdIssuePlace: true,
  senderAddress: true,
  soQDPhanCongNguonTin: true,
  ngayQDPhanCongNguonTin: true,
  soQDTamDinhChiNguonTin: true,
  ngayQDTamDinhChiNguonTin: true,
  canCuTamDinhChiNguonTin: true,
  soPhucHoiNguonTin: true,
  ngayPhucHoiNguonTin: true,
  thoiHanUTDT: true,
  soTienBiThietHai: true,
  soLuongBiHai: true,
  crimeChinhId: true,
  crimeChinh: { select: { name: true } },
  // The prosecution decision fields (number, date, crime id) live in this JSON and Prisma cannot select a sub-key.
  // `gonTruongKhoiTo` flattens those three values onto the row and DROPS `metadata` before the row leaves the
  // service (measured on 47,169 real petitions: 1.6 KB per row, ~32 KB per 20-row page, mostly legacy text).
  metadata: true,
} satisfies Prisma.PetitionSelect;

/** The three prosecution-decision values a petition keeps in `metadata`, flattened onto the list row. */
export interface TruongKhoiToPhang {
  soQuyetDinhKhoiTo: string | null;
  /** ISO text as stored (`yyyy-mm-dd`), not a Date: it comes from JSON. */
  ngayKhoiTo: string | null;
  /** Name of the crime whose ID is in `metadata.toiDanhChinhKhoiToId`; resolved per page, never stored. */
  toiDanhChinhKhoiToTen: string | null;
}

/** Một dòng danh sách Đơn thư như `getList` trả (`metadata` đã được làm phẳng và bỏ đi). */
export type DongDanhSachDonThu = Omit<
  Prisma.PetitionGetPayload<{ select: typeof CHON_DONG_DANH_SACH_DON_THU }>,
  'metadata'
> &
  Partial<TruongKhoiToPhang>;

/** What the reader may do with one petition: the buttons a row or the form shows (the server checks again). */
const rightsOf = (
  petition: PetitionInHand,
  dataScope: DataScope | null | undefined,
  /** The permissions the routes ask of the reader; the scope alone says only how far they reach. */
  holds: { reporting: boolean; deleting: boolean },
) => ({
  quyenGhi: mayEditPetition(petition, dataScope),
  quyenNhapKetQua: holds.reporting && mayReportResult(petition, dataScope),
  quyenXoa: holds.deleting && mayDeletePetition(petition, dataScope),
});

/**
 * The text of a result never enters the audit log (SPEC BR-23); neither do the search columns built from it, nor the
 * record of the old system, which holds the old result under its own name.
 */
const AUDIT_WITHHELD = [
  'ketQuaXuLyKhac',
  'ket_qua_xu_ly_giai_quyet_khac',
  'ketQuaXuLyKhacBd',
  'timKiemBd',
  'legacyRaw',
];

/** The root team is no unit: a petition is not assigned to it (SPEC BR-04). WIRE FORMAT. */
export const ASSIGN_ROOT_TEAM = 'PETITION_ASSIGN_ROOT_TEAM';

/** What the period columns are called in the heading of an exported list. */
const nameOfPeriodDate = (field: string | undefined): string =>
  field === PERIOD_OF_REPORT ? 'Thời điểm báo cáo' : 'Ngày đề xuất';

const MSG_GIO_TUONG_LAI = 'Giờ tiếp nhận không được ở tương lai (ngày hôm nay, giờ Việt Nam)';

@Injectable()
export class PetitionsService {
  private readonly logger = new Logger(PetitionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly deadlineRules: DeadlineRulesService,
    private readonly docNums: DocumentNumbersService,
    private readonly eventEmitter: EventEmitter2,
    private readonly caseCreation: CaseSourceCreationService,
    private readonly caseBoundary: CaseChildAccessService,
    private readonly caseEvidence: CaseEvidenceGovernanceService,
    @Optional() private readonly ocrBinder?: OcrBinder,
    @Optional() private readonly processingOutbox?: ProcessingOutboxService,
    @Optional() private readonly deadlineWriter?: RecordDeadlineWriter,
    @Optional() private readonly stepAccess?: RecordStepAccessService,
    @Optional() private readonly listAlerts?: RecordListAlertService,
    @Optional() private readonly injectedResults?: PetitionResultService,
  ) {}

  /** The one writer of a petition's result. Built here when the service itself was built by hand. */
  private get results(): PetitionResultService {
    return (
      this.injectedResults ??
      new PetitionResultService(this.prisma, this.audit, this.eventEmitter)
    );
  }

  private boTimKiem?: BoTimKiem;

  /**
   * Tìm kiếm dạng thẻ của Đơn thư (quy tham số cũ, nhánh lùi cột gốc, kỳ khi có thẻ ngày) — lớp dùng
   * chung với Vụ việc/Vụ án. Tạo LƯỜI: khởi tạo ở khai báo field thì `this.prisma` có thể chưa gán.
   */
  private get timKiem(): BoTimKiem {
    return (this.boTimKiem ??= new BoTimKiem(
      this.prisma,
      KHAI_TIM_KIEM_DON_THU,
      THAM_SO_CU_DON_THU,
    ));
  }

  // ─────────────────────────────────────────────
  // GET LIST
  // ─────────────────────────────────────────────
  /**
   * MỘT nguồn điều kiện lọc cho danh sách, thẻ số và xuất Excel (18/09/2026).
   *
   * Trước đây `getStats` tự dựng `where` riêng và sót `enteredById`, `stt`, `sttCu`, lại dùng danh sách
   * trạng thái kết thúc khác `getList` — bấm "Áp dụng" với Cán bộ nhập thì bảng đổi mà thẻ số đứng yên,
   * cán bộ báo "bộ lọc không lọc được". Gộp một chỗ thì ba đường không thể lệch nhau nữa.
   *
   * `boTrangThai`: thẻ số bỏ điều kiện trạng thái/nhóm trạng thái đang chọn, để các chip vẫn đếm MỌI
   * trạng thái (drill-down). Mọi điều kiện khác giữ nguyên.
   */
  async dungWhereDanhSach(
    query: QueryPetitionsDto | QueryPetitionsStatsDto,
    dataScope?: DataScope | null,
    {
      boTrangThai = false,
      alertAt,
    }: { boTrangThai?: boolean; alertAt?: Date | null } = {},
  ) {
    const q = query as QueryPetitionsDto;
    const where: Prisma.PetitionWhereInput = {
      deletedAt: null,
    };

    // Thẻ tìm kiếm (và search/senderName/unit cũ) — đọc TRƯỚC mọi truy vấn: khoá lạ là 400.
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.timKiem.dieuKien(query),
    );

    if (!boTrangThai) {
      // Nhóm trạng thái (drill-down thẻ thống kê) THẮNG status đơn lẻ — giống semantic
      // `phase` đã ship ở Vụ việc. `resolveGroup` chặn prototype chain, KHÔNG viết
      // `PETITION_STATUS_GROUPS[statusGroup]` trần (sẽ trả hàm Object → Prisma ném 500).
      const groupStatuses = resolveGroup(PETITION_STATUS_GROUPS, q.statusGroup);
      if (groupStatuses) {
        where.status = { in: [...groupStatuses] };
      } else if (q.status) {
        where.status = q.status;
      }
    }

    // Mã hồ sơ tồn tại ở HAI dạng: hệ cũ hiện `26-11171`, hệ mới lưu `2026-11171`. Cán bộ
    // đọc quen dạng ngắn nên sẽ gõ dạng ngắn. Khớp CHÍNH XÁC theo danh sách biến thể, không
    // dùng `contains` — `contains: '26-1'` sẽ quét trúng hàng nghìn mã khác.
    const bienTheStt = hoSoCodeVariants(q.stt);
    if (bienTheStt.length) {
      where.stt = { in: bienTheStt };
    }

    // Nhận cả `208` lẫn `2016-208` như hệ cũ — xem `dieuKienSttCu`.
    const locSttCu = dieuKienSttCu(q.sttCu);
    if (locSttCu) {
      where.sttCu = locSttCu;
    }

    if (q.enteredById?.trim()) {
      where.enteredById = q.enteredById.trim();
    }

    // `unit` / `senderName` cũ đã quy về thẻ donViGiaiQuyet / nguoiGui qua THAM_SO_CU_DON_THU.
    // (`unit` lọc cột "Đơn vị giải quyết" chứ không phải đơn vị TIẾP NHẬN — cột ấy rỗng ở toàn
    // bộ 46.660 đơn thư.)

    // Kỳ thống kê: nếu người dùng không tự đặt ngày thì áp mặc định admin cấu hình. Cùng
    // một hàm với thẻ số và badge menu, nên ba chỗ không thể lệch nhau.
    // "Tính theo: Thời điểm báo cáo" (BH-23) belongs to petitions alone, so it never reaches the shared setting.
    const byReport = q.thongKeTruongNgay === PERIOD_OF_REPORT;
    const kyChung = this.timKiem.kyApDung(
      await this.settings.getKyThongKe({
        truong: byReport ? undefined : q.thongKeTruongNgay,
      }),
      q.tk,
    );
    const ky = byReport
      ? { ...kyChung, truong: TRUONG_NGAY_THONG_KE.NGAY_TIEP_NHAN }
      : kyChung;
    // Lọc theo ĐÚNG cột mà cột ngày trên danh sách đang hiện. Lọc `receivedDate` (ngày TIẾP
    // NHẬN) trong khi bảng hiện `ngayDeXuat` thì hồ sơ có ngày hiện nằm trong khoảng vẫn bị
    // loại — hai ngày lệch nhau ở 29.026 hồ sơ. Vụ việc và Vụ án vốn đã lọc `ngayDeXuat`.
    if (byReport) {
      // An instant, so its day is the Vietnam day, wherever the server runs (as the tag of the same column).
      const from = q.fromDate || ky.tuNgay;
      const to = q.toDate || ky.denNgay;
      noiVaoWhere(where as Record<string, unknown>, [
        {
          ketQuaBaoCaoLuc: {
            not: null,
            ...(from && { gte: new Date(`${from}T00:00:00+07:00`) }),
            ...(to && { lte: new Date(`${to}T23:59:59.999+07:00`) }),
          },
        },
      ]);
    } else if (q.reported !== 'WAITING' || q.fromDate || q.toDate)
      apDungKyVaoWhere(
        where as Record<string, unknown>,
        ky,
        q.fromDate,
        q.toDate,
        'ngayDeXuat',
      );

    // Reported or not yet (BH-23), or what the reader's own units still owe (BH-25).
    if (q.reported) {
      noiVaoWhere(where as Record<string, unknown>, [
        q.reported === 'WAITING'
          ? await awaitingReport(this.prisma, dataScope)
          : q.reported === 'NO'
            ? NOT_REPORTED
            : { NOT: NOT_REPORTED },
      ]);
    }

    if (q.overdue) {
      where.deadline = { lt: overdueBefore(new Date()) };
      // Guard `if (!status)` cũ KHÔNG chặn statusGroup → bấm thẻ khi đang lọc quá hạn sẽ
      // mất điều kiện nhóm. Gộp bằng notIn thay vì gán đè (Prisma cho phép in + notIn).
      const notTerminal = TRANG_THAI_KET_THUC.petition;
      where.status =
        typeof where.status === 'string'
          ? { equals: where.status, notIn: notTerminal }
          : { ...(where.status ?? {}), notIn: notTerminal };
    }

    // v0.36.0.0: filter theo phường công tác (Team.wardId) — cross-ward view PC02/ADMIN
    const toPhuong = dieuKienToPhuong(q.wardTeamId, q.chiToPhuong);
    if (toPhuong) where.assignedTeam = toPhuong;
    // Màn Đơn thư phường/xã lọc Loại đơn ở máy chủ (17/09/2026).
    if (q.petitionType) where.petitionType = q.petitionType;

    // Apply data scope filter
    const scopeFilter = buildPetitionScopeFilter(dataScope);
    if (scopeFilter) {
      noiVaoWhere(where as Record<string, unknown>, [
        scopeFilter as Prisma.PetitionWhereInput,
      ]);
    }

    // The alert column: only while the switch is on (`clock` answers null otherwise) and a band is asked for.
    const judgedAt =
      alertAt === undefined
        ? (this.listAlerts?.clock(q.alertAsOf) ?? null)
        : alertAt;
    if (judgedAt && q.alertBand && this.listAlerts) {
      noiVaoWhere(where as Record<string, unknown>, [
        this.listAlerts.where('PETITION', q.alertBand, judgedAt),
      ]);
    }

    return { where, ky };
  }

  /** Thứ tự danh sách Đơn thư — CHUNG cho màn và tệp xuất, để thứ tự trong tệp khớp màn hình. */
  private thuTuDanhSach(
    sortBy: string | undefined,
    sortOrder: ListSortOrder,
  ):
    | Prisma.PetitionOrderByWithRelationInput
    | Prisma.PetitionOrderByWithRelationInput[] {
    // By alert when asked to while the records switch is on: here, so the list and every export of it order alike.
    if (this.listAlerts?.sortsByAlert(sortBy)) {
      return this.listAlerts.orderBy(
        sortOrder,
      ) as Prisma.PetitionOrderByWithRelationInput[];
    }
    // Không sắp theo ngày tạo: toàn bộ 45.459 đơn thư di trú có CÙNG một `createdAt` (ngày di
    // trú), sắp theo nó cho ra thứ tự ngẫu nhiên. Đo prod 19/09/2026: `ngayDeXuat` 0 hồ sơ rỗng,
    // 0 ngày tương lai — nên không cần cột sinh chặn ngày phi lý như `sortReceivedDate`.
    return buildListOrderBy({
      sortBy,
      sortOrder,
      allowed: [
        'createdAt',
        'updatedAt',
        'receivedDate',
        // Cột "Ngày đề xuất" trên danh sách sắp theo trường này. Thiếu tên ở đây thì bấm tiêu
        // đề cột không có tác dụng gì — máy chủ lặng lẽ bỏ qua khoá sắp lạ.
        'ngayDeXuat',
        'deadline',
        'status',
        'senderName',
        'stt',
        'ketQuaBaoCaoLuc',
      ],
      // Anh yêu cầu 19/09/2026: "ngày đề xuất phải được order by theo giảm dần" — thay mặc định STT
      // của 27/08. Cùng một ngày (hệ cũ nhập theo ngày, không theo giờ) thì STT giảm dần làm khoá thứ
      // hai, rồi mới tới `id`. STT sắp trên cột SỐ `sttSort` do trigger giữ — sắp thẳng trên chuỗi
      // mã thì `2026-9395` đứng sau `2026-11171` dù số nhỏ hơn. Bấm tiêu đề cột STT vẫn đổi được.
      // Chỉ mục khớp đúng thứ tự này: migration `*_sap_ngay_de_xuat_stt`.
      defaultField: 'ngayDeXuat',
      thenBy: ['stt'],
      nullableFields: [
        'deadline',
        'sortReceivedDate',
        'ngayDeXuat',
        'sttSort',
        'ketQuaBaoCaoLuc',
      ],
      // Người dùng nói "ngày nhận", nhưng SẮP theo cột sinh `sortReceivedDate`: nó bằng
      // `receivedDate` với ngày hợp lý và NULL với ngày phi lý (9 hồ sơ năm 3023, 2925,
      // 0225...). Kèm NULLS LAST thì rác chìm xuống cuối thay vì chiếm màn hình đầu.
      // Cột HIỂN THỊ vẫn là `receivedDate` gốc — không giấu dữ liệu, chỉ đổi thứ tự.
      fieldAliases: { receivedDate: 'sortReceivedDate', stt: 'sttSort' },
    });
  }

  /**
   * Flatten the prosecution-decision values stored in `metadata` onto the row and drop `metadata`.
   *
   * The crime is kept there as an ID, so its NAME is resolved with ONE lookup per page (or export batch), and only
   * when some row carries an ID - a page without one costs nothing. An ID that matches no crime (deleted/unknown)
   * yields `null`: a blank cell, never the raw ID. Dropping `metadata` keeps ~1.6 KB of mostly legacy text per row
   * out of the list payload; nothing on the list reads it.
   */
  private async gonTruongKhoiTo<T extends { metadata: unknown }>(
    rows: T[],
  ): Promise<Array<Omit<T, 'metadata'> & TruongKhoiToPhang>> {
    const idCuaDong = (r: T): string =>
      chuoiMetadata(r.metadata, 'toiDanhChinhKhoiToId');
    const ids = [...new Set(rows.map(idCuaDong).filter(Boolean))];
    const ten = new Map<string, string>();
    if (ids.length > 0) {
      const toiDanh = await this.prisma.crime.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      });
      for (const c of toiDanh) ten.set(c.id, c.name);
    }
    return rows.map(({ metadata, ...phan }) => ({
      ...phan,
      soQuyetDinhKhoiTo: chuoiMetadata(metadata, 'soQuyetDinhKhoiTo') || null,
      ngayKhoiTo: chuoiMetadata(metadata, 'ngayKhoiTo') || null,
      toiDanhChinhKhoiToTen:
        ten.get(chuoiMetadata(metadata, 'toiDanhChinhKhoiToId')) ?? null,
    }));
  }

  /**
   * Who made the latest report of each petition of a page: the unit, or the person when they had none (BH-24). One
   * query for the page, none when nothing on it was reported. The petition mirrors the time of its latest entry, which
   * is what picks that entry.
   */
  private async lastReporters(
    rows: { id: string; ketQuaBaoCaoLuc: Date | null }[],
  ): Promise<Map<string, string>> {
    const reported = rows.filter((row) => row.ketQuaBaoCaoLuc);
    if (reported.length === 0) return new Map();
    const entries = await this.prisma.petitionResultEntry.findMany({
      where: {
        OR: reported.map((row) => ({
          petitionId: row.id,
          reportedAt: row.ketQuaBaoCaoLuc,
        })),
      },
      orderBy: { seq: 'asc' },
      select: {
        petitionId: true,
        enteredTeam: { select: { name: true } },
        enteredBy: {
          select: { firstName: true, lastName: true, username: true },
        },
      },
    });
    const names = new Map<string, string>();
    for (const { petitionId, enteredTeam, enteredBy } of entries) {
      const name = enteredTeam?.name ?? (enteredBy && hoTenCanBo(enteredBy));
      if (name) names.set(petitionId, name);
    }
    return names;
  }

  /** What the routes that report on and delete a petition ask of a person: asked once per request, not per row. */
  private async heldBy(
    readerId: string | undefined,
  ): Promise<{ reporting: boolean; deleting: boolean }> {
    if (!readerId) return { reporting: false, deleting: false };
    const holds = (action: string) =>
      holdsPetitionPermission(this.prisma, readerId, action);
    return {
      reporting: (await holds('edit')) || (await holds('reportResult')),
      deleting: await holds('delete'),
    };
  }

  /** `readerId`: whose rights the rows state; without a reader nobody may report or delete. */
  async getList(
    query: QueryPetitionsDto,
    dataScope?: DataScope | null,
    readerId?: string,
  ) {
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
      this.prisma.petition.findMany({
        where,
        select: CHON_DONG_DANH_SACH_DON_THU,
        orderBy,
        take: limit,
        skip: offset,
      }),
      this.prisma.petition.count({ where }),
    ]);
    const held = await this.heldBy(readerId);
    const reporters = await this.lastReporters(rows);
    const plain = (await this.gonTruongKhoiTo(rows)).map((row) => ({
      ...row,
      reportedBy: reporters.get(row.id) ?? null,
      ...rightsOf(row, dataScope, held),
    }));
    const data =
      alertAt && this.listAlerts
        ? await this.listAlerts.decorate('PETITION', plain, alertAt)
        : plain;

    return {
      success: true,
      data,
      total,
      ...(alertAt && { alertAsOf: alertAt.toISOString() }),
      page: Math.floor(offset / limit) + 1,
      pageSize: limit,
    };
  }

  private checkRecordInScope(
    record: PetitionInHand,
    dataScope?: DataScope | null,
  ) {
    // Admin and a dispatcher read everything; a ward officer does not see petitions no team holds yet.
    const inScope = recordReadable('Petition', record, dataScope);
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
    record: { id: string } & PetitionInHand,
    dataScope: DataScope | null | undefined,
    stepReaderId?: string,
  ): Promise<boolean> {
    try {
      this.checkRecordInScope(record, dataScope);
      return false;
    } catch (error) {
      if (error instanceof ForbiddenException && stepReaderId && (await this.stepAccess?.mayOpen('PETITION', record.id, stepReaderId))) return true;
      throw error;
    }
  }

  /** Throws unless the person may open the petition: the rule of the detail route, for what hangs off a petition. */
  async assertMayOpen(
    id: string,
    dataScope: DataScope | null | undefined,
    readerId: string,
  ): Promise<void> {
    const record = await this.prisma.petition.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, ...PETITION_SCOPE_SELECT },
    });
    if (!record)
      throw new PetitionResultError(PETITION_RESULT_ERROR.PETITION_NOT_FOUND);
    await this.checkRecordOrStepAccess(record, dataScope, readerId);
  }

  // v0.37.1 PR-PICK — list Petitions eligible for linking from a new Case.
  // Returns only: not soft-deleted + not yet linked to any Case + in user's DataScope.
  // Used by CaseFormPage Petition picker (CaseProvenancePicker → /petitions/linkable).
  async listLinkable(
    query: { search?: string; limit?: number },
    dataScope?: DataScope | null,
  ) {
    const limit = Math.min(query.limit ?? 50, 100);
    const search = (query.search ?? '').trim();

    const baseWhere: Prisma.PetitionWhereInput = {
      deletedAt: null,
      linkedCaseId: null,
    };

    // Scope filter: same OR pattern as cases.service.create (FROM_PETITION branch)
    // Liên kết hồ sơ là thao tác GHI: điều phối viên cũng chỉ trong phạm vi ghi (quyết định 19/09/2026).
    const orConditions = scopeConditions(dataScope, 'write', 'Petition');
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
      noiVaoWhere(baseWhere as Record<string, unknown>, [
        { OR: orConditions },
      ]);
    }

    // Tìm qua CÙNG helper với danh sách chính (thẻ "tất cả các cột", bỏ dấu). Phạm vi đang nằm ở
    // OR phía trên được chuyển vào AND trước, để điều kiện tìm không đè lên nó.
    if (search.length > 0) {
      noiVaoWhere(
        baseWhere as Record<string, unknown>,
        await this.timKiem.dieuKien({ search }),
      );
    }

    const rows = await this.prisma.petition.findMany({
      where: baseWhere,
      take: limit,
      orderBy: { receivedDate: 'desc' },
      select: {
        id: true,
        stt: true,
        senderName: true,
        receivedDate: true,
        petitionType: true,
        updatedAt: true,
      },
    });

    return { data: rows };
  }

  /**
   * Locks the petition and answers its row when the person may ASSIGN it (a team, or officers): a dispatcher any
   * petition a unit has, somebody else only within the write scope (19/09/2026; SPEC BR-04, BR-06). Asked of the
   * locked row, so a petition that changes hands meanwhile is judged as it is now.
   */
  private async lockAssignable(
    tx: Prisma.TransactionClient,
    id: string,
    actorId: string,
    dataScope?: DataScope | null,
  ): Promise<Petition> {
    await takeWriteLocks(tx, { actorId, petitionIds: [id] });
    const petition = await tx.petition.findFirst({
      where: { id, deletedAt: null },
    });
    if (!petition)
      throw new NotFoundException(`Đơn thư không tồn tại (id: ${id})`);
    if (!mayAssignPetition(petition, dataScope))
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bản ghi này');
    return petition;
  }

  private checkWriteScope(
    record: PetitionInHand,
    dataScope?: DataScope | null,
  ) {
    if (!mayEditPetition(record, dataScope)) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bản ghi này');
    }
  }

  // ─────────────────────────────────────────────
  // GET DETAIL
  // ─────────────────────────────────────────────
  async getById(id: string, dataScope?: DataScope | null, stepReaderId?: string) {
    const record = await this.prisma.petition.findFirst({
      where: { id, deletedAt: null },
      include: {
        enteredBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            username: true,
            email: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            username: true,
            email: true,
          },
        },
        linkedCase: {
          select: { id: true, name: true, status: true },
        },
        linkedIncident: {
          select: { id: true, code: true, name: true, status: true },
        },
        // Offered as the crime of the case the petition becomes.
        crimeChinh: { select: { id: true, name: true } },
      },
    });

    if (!record) {
      throw new NotFoundException(`Đơn thư không tồn tại (id: ${id})`);
    }

    const viaStep = await this.checkRecordOrStepAccess(record, dataScope, stepReaderId);
    // Opened only because a step names the reader's unit: the record, without the case it is linked to.
    const shown = viaStep ? withoutKeys(record, STEP_ONLY_WITHHELD.PETITION) : record;

    return {
      success: true,
      // Form sửa báo "chỉ xem" khi false — cùng luật với checkWriteScope (máy chủ vẫn chặn ghi như cũ).
      data: {
        ...shown,
        ...rightsOf(
          record,
          dataScope,
          await this.heldBy(stepReaderId),
        ),
      },
    };
  }

  private async taiChiMucLoaiThongTin(): Promise<ChiMucLoaiThongTin> {
    return lapChiMucLoaiThongTin(
      await this.prisma.directory.findMany(TRUY_VAN_DANH_MUC_LOAI_THONG_TIN),
    );
  }

  /**
   * Loại thông tin + nhóm hạn khi SỬA đơn — chỉ trả các cột phải ghi.
   *
   * Form gửi `loaiThongTin` ở MỌI lần Lưu, nên nhóm hạn chỉ được suy lại khi loại THẬT SỰ đổi
   * (so khoá gộp) hoặc hồ sơ chưa có nhóm hạn. Suy lại mỗi lần là: sửa số điện thoại cũng đè nhóm
   * hạn cán bộ đã chọn trên form cũ, và hoàn tác nhóm hạn đồng bộ từ Vụ án (cases.service ghi
   * thẳng cột ấy). Xoá trắng loại KHÔNG xoá nhóm hạn. Hạn đã giao không tính lại.
   *
   * Hồ sơ có loại thì DANH MỤC quyết nhóm hạn, kể cả khi client gửi `petitionType` — API không được
   * vòng qua luật hạn. Không có loại mới nghe `petitionType` client gửi.
   */
  private async loaiVaNhomHanKhiSua(
    dto: Pick<UpdatePetitionDto, 'loaiThongTin' | 'petitionType'>,
    existing: { loaiThongTin: string | null; petitionType: LoaiDon | null },
  ): Promise<{ loaiThongTin?: string; petitionType?: LoaiDon }> {
    if (dto.loaiThongTin === undefined && dto.petitionType === undefined)
      return {};
    const loaiHieuLuc =
      dto.loaiThongTin !== undefined ? dto.loaiThongTin : existing.loaiThongTin;
    const khoa = khoaLoaiThongTin(loaiHieuLuc);
    if (!khoa)
      return dto.petitionType ? { petitionType: dto.petitionType } : {};

    const canNhomHan =
      khoa !== khoaLoaiThongTin(existing.loaiThongTin) ||
      !existing.petitionType;
    if (dto.loaiThongTin === undefined && !canNhomHan) return {};

    const loai = traLoaiTheoKhoa(
      khoa,
      loaiHieuLuc as string,
      await this.taiChiMucLoaiThongTin(),
    );
    return {
      ...(dto.loaiThongTin !== undefined && { loaiThongTin: loai.ten }),
      ...(canNhomHan && { petitionType: loai.nhomHan }),
    };
  }

  // ─────────────────────────────────────────────
  // CREATE
  // ─────────────────────────────────────────────
  async create(
    dto: CreatePetitionDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    const duplicateCandidates = await this.findDuplicateCandidates(
      { name: dto.senderName, idNumber: dto.senderIdNumber, phone: dto.senderPhone },
      undefined,
      dataScope,
    );
    const reviewedDuplicateIds = assertReviewedCandidates(duplicateCandidates, dto.acknowledgedDuplicateIds);
    // v0.33.0.0: ward officer auto-set assignedTeamId
    const requestedTeamId =
      (dataScope?.isWardOfficer ? dataScope.wardTeamId : null) ??
      dto.assignedTeamId;
    // Validate receivedDate is not in the future
    const receivedDate = new Date(dto.receivedDate);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (receivedDate > today) {
      throw new BadRequestException(
        'Ngày tiếp nhận không được là ngày tương lai',
      );
    }
    // Giờ tiếp nhận: ngày = hôm nay (giờ VN) mà giờ vượt giờ hiện tại quá dung sai → từ chối (cùng luật với ngày).
    if (laThoiDiemTuongLai(dto.receivedDate, dto.gioTiepNhan)) {
      throw new BadRequestException(MSG_GIO_TUONG_LAI);
    }
    assertSenderIdentity(dto);

    // Check manual stt uniqueness OUTSIDE tx (read-only, safe)
    if (dto.stt) {
      const dup = await this.prisma.petition.findUnique({
        where: { stt: dto.stt },
      });
      if (dup)
        throw new ConflictException(`Số tiếp nhận "${dto.stt}" đã tồn tại`);
    }

    // Validate assignedToId if provided
    if (dto.assignedToId) {
      const user = await this.prisma.user.findUnique({
        where: { id: dto.assignedToId },
      });
      if (!user) {
        throw new BadRequestException('Người được giao không tồn tại');
      }
    }

    // Cán bộ đề xuất (ký Phiếu đề xuất) — chặn id rác trước khi ghi FK.
    if (dto.canBoDeXuatId) {
      const canBo = await this.prisma.user.findUnique({
        where: { id: dto.canBoDeXuatId },
      });
      if (!canBo) {
        throw new BadRequestException('Cán bộ đề xuất không tồn tại');
      }
    }

    // Nhóm hạn: form không còn ô "Loại đơn thư". Có Loại thông tin thì DANH MỤC quyết nhóm hạn, kể
    // cả khi client gửi petitionType (API không được vòng qua luật hạn), và chữ loại đổi về tên
    // của mục. Phải chạy TRƯỚC khối tính hạn.
    const khoaLoai = khoaLoaiThongTin(dto.loaiThongTin);
    if (khoaLoai) {
      const loai = traLoaiTheoKhoa(
        khoaLoai,
        dto.loaiThongTin as string,
        await this.taiChiMucLoaiThongTin(),
      );
      dto = {
        ...dto,
        loaiThongTin: loai.ten,
        petitionType: loai.nhomHan,
      } as CreatePetitionDto;
    }

    // Auto-calculate deadline by petition type — days read from SystemSettings (GAP-7)
    let computedDeadline: Date | undefined;
    let deadlineSettingKey: string | undefined;
    let deadlineDays: number | undefined;
    let deadlineRuleVersionId: string | null = null;
    if (dto.deadline) {
      computedDeadline = new Date(dto.deadline);
    } else {
      const base = new Date(dto.receivedDate);
      let settingKey: string;
      if (dto.petitionType === LoaiDon.TO_CAO) {
        settingKey = 'THOI_HAN_TO_CAO';
      } else if (dto.petitionType === LoaiDon.KHIEU_NAI) {
        settingKey = 'THOI_HAN_KHIEU_NAI';
      } else if (dto.petitionType === LoaiDon.KIEN_NGHI) {
        settingKey = 'THOI_HAN_KIEN_NGHI';
      } else {
        settingKey = 'THOI_HAN_PHAN_ANH';
      }
      deadlineSettingKey = settingKey;
      const rule = await this.deadlineRules.getActive(settingKey);
      if (!rule) {
        throw new BadRequestException(
          `Không có quy tắc '${settingKey}' đang hiệu lực. Liên hệ admin chạy seed/migration.`,
        );
      }
      deadlineDays = rule.value;
      deadlineRuleVersionId = rule.id;
      base.setDate(base.getDate() + deadlineDays);
      computedDeadline = base;
    }

    // enteredById is always the authenticated user (prevent forgery)
    const createRecord = async (tx: any) => {
      // Both units are the server's to decide; whatever the client sends for them is not even read (BR-01, BR-02).
      const effectiveAssignedTeamId =
        (await assignableTeam(tx, requestedTeamId)) ?? undefined;
      const createdTeamId = await unitOfPerson(tx, actorId, [
        effectiveAssignedTeamId,
      ]);
      const processingTeamId = await this.processingTeamOf(
        tx,
        dto.donViGiaiQuyet,
      );
      let resolvedStt: string;
      if (dto.stt) {
        resolvedStt = dto.stt;
      } else {
        const { number, logId } = await this.docNums.commitWithTx(
          'PETITION',
          { userId: actorId },
          tx,
        );
        resolvedStt = number;
        const rec = await tx.petition.create({
          // Builder DUY NHẤT — gồm cả field v0.47 (trước bị rớt) + field-parity. Xem petition-data.builder.ts.
          data: buildPetitionCreateData(dto, {
            stt: resolvedStt,
            actorId,
            computedDeadline,
            deadlineRuleVersionId,
            effectiveAssignedTeamId,
            createdTeamId,
            processingTeamId,
          }),
          include: {
            enteredBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                username: true,
              },
            },
            assignedTo: {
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
        return rec;
      }
      return tx.petition.create({
        data: buildPetitionCreateData(dto, {
          stt: resolvedStt,
          actorId,
          computedDeadline,
          deadlineRuleVersionId,
          effectiveAssignedTeamId,
          createdTeamId,
          processingTeamId,
        }),
        include: {
          enteredBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
      });
    };
    const record = await this.prisma.$transaction(async (tx: any) => {
      const created = await createRecord(tx);
      // One outbox row in the same transaction: the flow is applied after the record is saved, never inside it.
      await this.processingOutbox?.enqueue(tx, 'PETITION', created.id, 'CREATED');
      // Same transaction as the record: it is saved together with its link to the scans it was filled from, or not at all.
      await this.ocrBinder?.bindIfRequested(tx, dto, {
        entity: 'PETITION',
        recordId: created.id,
        userId: actorId,
      });
      if (isBlankResult(dto.ketQuaXuLyKhac)) return created;
      await this.results.append(tx, {
        petitionId: created.id,
        content: dto.ketQuaXuLyKhac!,
        source: 'CREATE',
        actorId,
        meta,
      });
      return {
        ...created,
        ...(await tx.petition.findUniqueOrThrow({
          where: { id: created.id },
          select: {
            ketQuaXuLyKhac: true,
            ketQuaBaoCaoLuc: true,
            updatedAt: true,
          },
        })),
      };
    });

    await this.audit.log({
      userId: actorId,
      action: 'PETITION_CREATED',
      subject: 'Petition',
      subjectId: record.id,
      metadata: {
        stt: record.stt,
        senderName: record.senderName,
        status: record.status,
        reviewedDuplicateIds,
        ...(deadlineSettingKey !== undefined && {
          deadlineDays,
          deadlineSettingKey,
        }),
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    this.announceUnit(record.id, record.processingTeamId, actorId);

    return { success: true, data: record, message: 'Tạo đơn thư thành công' };
  }

  // ─────────────────────────────────────────────
  // UPDATE
  // ─────────────────────────────────────────────
  /** Tells a unit it has been given a petition. Called after the commit, and only when it had not that petition. */
  private announceUnit(
    petitionId: string,
    unitId: string | null | undefined,
    actorId: string,
  ): void {
    if (unitId)
      this.eventEmitter.emit(
        'petition.received',
        new PetitionReceivedEvent(petitionId, unitId, actorId),
      );
  }

  /** The unit of PC02 the text of "Đơn vị xử lý" names, or null. */
  private async processingTeamOf(
    tx: Prisma.TransactionClient,
    text: string | null | undefined,
  ): Promise<string | null> {
    if (!text?.trim()) return null;
    return resolveProcessingTeam(
      text,
      await tx.team.findMany({
        where: PROCESSING_UNIT_WHERE,
        select: { id: true, name: true },
      }),
    );
  }

  /**
   * Ba cột NOT NULL trong lược đồ: `stt`, `receivedDate`, `senderName`.
   *
   * Từ 26/08/2026 lớp làm sạch dữ liệu giữ nguyên `null` để thao tác xoá trắng đi được tới
   * nơi. Nhưng `UpdatePetitionDto` kế thừa `PartialType` nên mọi trường đều mang
   * `@IsOptional()`, mà `@IsOptional()` bỏ qua MỌI kiểm tra khi giá trị là `null`. Không chặn
   * ở đây thì một lời gọi sai đi thẳng tới Prisma và nổ 500 kèm vết lỗi của thư viện.
   *
   * Lời gọi sai phải trả 400 kèm tên trường.
   */
  private chanNullOCotKhongChoRong(dto: UpdatePetitionDto): void {
    const COT_KHONG_CHO_RONG = ['stt', 'receivedDate', 'senderName'] as const;
    const ban = dto as unknown as Record<string, unknown>;
    for (const cot of COT_KHONG_CHO_RONG) {
      if (ban[cot] === null) {
        throw new BadRequestException(`Truong "${cot}" khong duoc de trong`);
      }
    }
  }
  async update(
    id: string,
    dto: UpdatePetitionDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    this.chanNullOCotKhongChoRong(dto);

    const existing = await this.prisma.petition.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException(`Đơn thư không tồn tại (id: ${id})`);
    }

    this.checkWriteScope(existing, dataScope);

    const duplicateCandidates = await this.findDuplicateCandidates(
      {
        name: dto.senderName ?? existing.senderName,
        idNumber: dto.senderIdNumber ?? existing.senderIdNumber ?? undefined,
        phone: dto.senderPhone ?? existing.senderPhone ?? undefined,
      },
      id,
      dataScope,
    );
    const reviewedDuplicateIds = assertReviewedCandidates(duplicateCandidates, dto.acknowledgedDuplicateIds);

    // Validate receivedDate if updating
    if (dto.receivedDate) {
      const receivedDate = new Date(dto.receivedDate);
      const today = new Date();
      today.setHours(23, 59, 59, 999);
      if (receivedDate > today) {
        throw new BadRequestException(
          'Ngày tiếp nhận không được là ngày tương lai',
        );
      }
    }
    // Giờ tiếp nhận: chỉ kiểm khi lần sửa này CHẠM ngày hoặc giờ; dùng giá trị hiệu lực (giá trị mới, không có thì giá trị cũ).
    if (dto.receivedDate !== undefined || dto.gioTiepNhan !== undefined) {
      const ngayHieuLuc = dto.receivedDate ?? existing.receivedDate;
      const gioHieuLuc = dto.gioTiepNhan !== undefined ? dto.gioTiepNhan : existing.gioTiepNhan;
      if (laThoiDiemTuongLai(ngayHieuLuc, gioHieuLuc)) {
        throw new BadRequestException(MSG_GIO_TUONG_LAI);
      }
    }
    assertSenderIdentity(dto, existing);

    // Check stt uniqueness if changing
    if (dto.stt && dto.stt !== existing.stt) {
      const dup = await this.prisma.petition.findUnique({
        where: { stt: dto.stt },
      });
      if (dup) {
        throw new ConflictException(`Số tiếp nhận "${dto.stt}" đã tồn tại`);
      }
    }

    // A record whose flow keeps the deadline takes it from a step, not from this form.
    // The value the screen showed is left out of the update; a different day is refused.
    const deadlineDecision = await assertDeadlineNotManaged(
      this.deadlineWriter,
      this.prisma,
      'PETITION',
      id,
      dto.deadline === undefined
        ? undefined
        : dto.deadline
          ? new Date(dto.deadline)
          : null,
    );

    const loaiVaNhomHan = await this.loaiVaNhomHanKhiSua(dto, existing);

    // v0.30: PETITION_UPDATED via wrapUpdate — full before/after for inline diff.
    const petitionData = {
      ...(dto.stt !== undefined && { stt: dto.stt }),
      // MERGE metadata (dynamic legacy fields): giữ field cũ + ghi đè field sửa (an toàn data).
      ...(dto.metadata !== undefined && {
        metadata: {
          ...((existing.metadata as Record<string, unknown> | null) ?? {}),
          ...(dto.metadata as Record<string, unknown>),
        } as Prisma.InputJsonValue,
      }),
      ...(dto.receivedDate !== undefined && {
        receivedDate: new Date(dto.receivedDate),
      }),
      // `null` xoá giờ (không biết giờ); vắng khoá thì giữ nguyên.
      ...(dto.gioTiepNhan !== undefined && { gioTiepNhan: dto.gioTiepNhan }),
      ...(dto.senderName !== undefined && { senderName: dto.senderName }),
      ...(dto.unit !== undefined && { unit: dto.unit }),
      ...(dto.senderBirthYear !== undefined && {
        senderBirthYear: dto.senderBirthYear,
      }),
      ...(dto.senderAddress !== undefined && {
        senderAddress: dto.senderAddress,
      }),
      ...(dto.senderPhone !== undefined && { senderPhone: dto.senderPhone }),
      ...(dto.senderEmail !== undefined && { senderEmail: dto.senderEmail }),
      ...(dto.suspectedPerson !== undefined && {
        suspectedPerson: dto.suspectedPerson,
      }),
      ...(dto.suspectedAddress !== undefined && {
        suspectedAddress: dto.suspectedAddress,
      }),
      ...(dto.priority !== undefined && { priority: dto.priority }),
      ...(dto.summary !== undefined && { summary: dto.summary }),
      ...(dto.detailContent !== undefined && {
        detailContent: dto.detailContent,
      }),
      ...(dto.attachmentsNote !== undefined && {
        attachmentsNote: dto.attachmentsNote,
      }),
      ...(dto.deadline !== undefined &&
        deadlineDecision === 'WRITE' && {
          deadline: dto.deadline ? new Date(dto.deadline) : null,
        }),
      ...(dto.assignedToId !== undefined && {
        assignedToId: dto.assignedToId,
      }),
      ...(dto.notes !== undefined && { notes: dto.notes }),
      ...(dto.status !== undefined && { status: dto.status }),
      // Xem chú thích cùng nội dung ở cases.service.ts — cùng một luật cho cả ba thực thể.
      ...(dto.status !== undefined &&
        machMocGiaiQuyet(
          'petition',
          existing.status,
          dto.status,
          existing.ngayGiaiQuyet,
        )),
      // v0.47 PR3.1 — Nội dung phiếu đề xuất + cross-doc business fields
      ...(dto.canBoDeXuatId !== undefined && {
        canBoDeXuatId: dto.canBoDeXuatId || null,
      }),
      ...(dto.nhanThay !== undefined && { nhanThay: dto.nhanThay }),
      ...(dto.deXuat !== undefined && { deXuat: dto.deXuat }),
      ...(dto.raSoatTrung !== undefined && { raSoatTrung: dto.raSoatTrung }),
      ...(dto.baoCaoBanGiamDoc !== undefined && {
        baoCaoBanGiamDoc: dto.baoCaoBanGiamDoc,
      }),
      // Hai cột ngày viết đơn đi CÙNG NHAU qua một hàm thuần — xem
      // `ngayVietDonKhiSua`. Ghép tay ở đây là mời chúng trôi khỏi nhau.
      ...ngayVietDonKhiSua(dto),
      ...(dto.nguonDon !== undefined && { nguonDon: dto.nguonDon }),
      ...(dto.subTeamAssigned !== undefined && {
        subTeamAssigned: dto.subTeamAssigned,
      }),
      ...(dto.lyDoChuyen !== undefined && { lyDoChuyen: dto.lyDoChuyen }),
      ...(dto.canCuPhapLy !== undefined && { canCuPhapLy: dto.canCuPhapLy }),
      ...(dto.huongDanKhoiKien !== undefined && {
        huongDanKhoiKien: dto.huongDanKhoiKien,
      }),
      ...(dto.lyDoTraDon !== undefined && { lyDoTraDon: dto.lyDoTraDon }),
      // ── Field-parity hệ thống cũ (giai đoạn tiếp nhận) ──
      ...(dto.senderIdNumber !== undefined && {
        senderIdNumber: dto.senderIdNumber,
      }),
      ...(dto.senderIdIssueDate !== undefined && {
        senderIdIssueDate: dto.senderIdIssueDate
          ? new Date(dto.senderIdIssueDate)
          : null,
      }),
      ...(dto.senderIdIssuePlace !== undefined && {
        senderIdIssuePlace: dto.senderIdIssuePlace,
      }),
      ...(dto.senderIsAnonymous !== undefined && {
        senderIsAnonymous: dto.senderIsAnonymous,
      }),
      ...(dto.loaiThongTin !== undefined && { loaiThongTin: dto.loaiThongTin }),
      // Sau ô gốc: tên chuẩn theo danh mục + nhóm hạn (nếu phải ghi) đè lên chữ client gửi.
      ...loaiVaNhomHan,
      ...(dto.soPhieuChuyen !== undefined && {
        soPhieuChuyen: dto.soPhieuChuyen,
      }),
      ...(dto.ngayPhieuChuyen !== undefined && {
        ngayPhieuChuyen: dto.ngayPhieuChuyen
          ? new Date(dto.ngayPhieuChuyen)
          : null,
      }),
      ...(dto.ngayTiepNhanNguonTin !== undefined && {
        ngayTiepNhanNguonTin: dto.ngayTiepNhanNguonTin
          ? new Date(dto.ngayTiepNhanNguonTin)
          : null,
      }),
      ...(dto.toiDanhBanDau !== undefined && {
        toiDanhBanDau: dto.toiDanhBanDau,
      }),
      ...(dto.crimeChinhId !== undefined && {
        crimeChinhId: dto.crimeChinhId || null,
      }),
      ...(dto.noiXayRa !== undefined && { noiXayRa: dto.noiXayRa }),
      ...(dto.noiXayRaPhuongXa !== undefined && {
        noiXayRaPhuongXa: dto.noiXayRaPhuongXa,
      }),
      ...(dto.ngayXayRa !== undefined && {
        ngayXayRa: dto.ngayXayRa ? new Date(dto.ngayXayRa) : null,
      }),
      ...(dto.loaiToiPham !== undefined && { loaiToiPham: dto.loaiToiPham }),
      ...(dto.phuongThucThuDoan !== undefined && {
        phuongThucThuDoan: dto.phuongThucThuDoan,
      }),
      ...(dto.ngayGiaoDonViGiaiQuyet !== undefined && {
        ngayGiaoDonViGiaiQuyet: dto.ngayGiaoDonViGiaiQuyet
          ? new Date(dto.ngayGiaoDonViGiaiQuyet)
          : null,
      }),
      ...(dto.laCongNgheCao !== undefined && {
        laCongNgheCao: dto.laCongNgheCao,
      }),
      ...(dto.lanhDaoToTung !== undefined && {
        lanhDaoToTung: dto.lanhDaoToTung,
      }),
      ...(dto.thoiHanUTDT !== undefined && {
        thoiHanUTDT: dto.thoiHanUTDT ? new Date(dto.thoiHanUTDT) : null,
      }),
      // Field-parity bổ sung tab "Thông tin" form cũ /doi-1/Them (2026-06-26).
      ...(dto.ngayDeXuat !== undefined && {
        ngayDeXuat: dto.ngayDeXuat ? new Date(dto.ngayDeXuat) : null,
      }),
      ...(dto.phanLoaiNguonTin !== undefined && {
        phanLoaiNguonTin: dto.phanLoaiNguonTin,
      }),
      ...(dto.dieuTraVien !== undefined && { dieuTraVien: dto.dieuTraVien }),
      ...(dto.donViGiaiQuyet !== undefined && {
        donViGiaiQuyet: dto.donViGiaiQuyet,
      }),
      // Thẩm quyền & đơn vị xử lý (form đăng ký đơn thư).
      //
      // `huongXuLy` là ô thật trên form; `thuocThamQuyen` suy ra từ nó (cột cũ vẫn còn nhiều
      // nơi đọc). Đường gọi chỉ gửi `thuocThamQuyen` vẫn chạy như trước.
      ...(dto.huongXuLy !== undefined && { huongXuLy: dto.huongXuLy }),
      ...(suyThuocThamQuyen(dto.huongXuLy) !== undefined
        ? { thuocThamQuyen: suyThuocThamQuyen(dto.huongXuLy) }
        : dto.thuocThamQuyen !== undefined && {
            thuocThamQuyen: dto.thuocThamQuyen,
          }),
      /**
       * Trạng thái theo hướng — CHỈ khi hướng thực sự đổi trong lần lưu này.
       *
       * Áp mọi lần lưu là hỏng lặng lẽ: sửa số điện thoại người gửi rồi bấm Lưu sẽ kéo hồ sơ
       * ngược về trạng thái của hướng, xoá thay đổi trạng thái người khác vừa làm.
       *
       * `dto.status` gửi tường minh vẫn THẮNG — người dùng nói rõ thì nghe người dùng.
       */
      ...(dto.status === undefined &&
        canDoiTrangThai(existing.huongXuLy, dto.huongXuLy) && {
          status: trangThaiTheoHuong(dto.huongXuLy!),
          ...machMocGiaiQuyet(
            'petition',
            existing.status,
            trangThaiTheoHuong(dto.huongXuLy!),
            existing.ngayGiaiQuyet,
          ),
        }),
      // ── Field-parity ĐẦY ĐỦ (feat/legacy-field-parity) ──
      ...(dto.phanLoaiToiPhamLinhVuc !== undefined && {
        phanLoaiToiPhamLinhVuc: dto.phanLoaiToiPhamLinhVuc,
      }),
      ...(dto.phanLoaiHoSoNoiBo !== undefined && {
        phanLoaiHoSoNoiBo: dto.phanLoaiHoSoNoiBo,
      }),
      ...(dto.ghiChuKhac !== undefined && { ghiChuKhac: dto.ghiChuKhac }),
      ...(dto.yeuCauBoSung !== undefined && { yeuCauBoSung: dto.yeuCauBoSung }),
      ...(dto.soTienBiThietHai !== undefined && {
        soTienBiThietHai: dto.soTienBiThietHai,
      }),
      ...(dto.soLuongBiHai !== undefined && { soLuongBiHai: dto.soLuongBiHai }),
      // ── Ô hệ cũ đưa về đúng vị trí trên form Đơn thư (26/08/2026) ──
      ...(dto.baoCaoBanGiamDocText !== undefined && {
        baoCaoBanGiamDocText: dto.baoCaoBanGiamDocText,
      }),
      ...(dto.tinhTrang !== undefined && { tinhTrang: dto.tinhTrang }),
      ...(dto.soQDPhanCongNguonTin !== undefined && {
        soQDPhanCongNguonTin: dto.soQDPhanCongNguonTin,
      }),
      ...(dto.ngayQDPhanCongNguonTin !== undefined && {
        ngayQDPhanCongNguonTin: dto.ngayQDPhanCongNguonTin
          ? new Date(dto.ngayQDPhanCongNguonTin)
          : null,
      }),
      ...(dto.soQDTamDinhChiNguonTin !== undefined && {
        soQDTamDinhChiNguonTin: dto.soQDTamDinhChiNguonTin,
      }),
      ...(dto.ngayQDTamDinhChiNguonTin !== undefined && {
        ngayQDTamDinhChiNguonTin: dto.ngayQDTamDinhChiNguonTin
          ? new Date(dto.ngayQDTamDinhChiNguonTin)
          : null,
      }),
      ...(dto.canCuTamDinhChiNguonTin !== undefined && {
        canCuTamDinhChiNguonTin: dto.canCuTamDinhChiNguonTin,
      }),
      ...(dto.soPhucHoiNguonTin !== undefined && {
        soPhucHoiNguonTin: dto.soPhucHoiNguonTin,
      }),
      ...(dto.ngayPhucHoiNguonTin !== undefined && {
        ngayPhucHoiNguonTin: dto.ngayPhucHoiNguonTin
          ? new Date(dto.ngayPhucHoiNguonTin)
          : null,
      }),
      ...(dto.sttCu !== undefined && { sttCu: dto.sttCu }),
    };
    const petitionInclude = {
      enteredBy: {
        select: { id: true, firstName: true, lastName: true, username: true },
      },
      assignedTo: {
        select: { id: true, firstName: true, lastName: true, username: true },
      },
      canBoDeXuat: {
        select: { id: true, firstName: true, lastName: true, username: true },
      },
    } as const;

    let record;
    let newUnitId: string | null | undefined;
    let newEntryId: string | undefined;
    try {
      record = await this.prisma.$transaction(async (tx) => {
        await takeWriteLocks(tx, { actorId, petitionIds: [id] });
        const locked = await tx.petition.findFirst({
          where: { id, deletedAt: null },
        });
        if (!locked)
          throw new NotFoundException(`Đơn thư không tồn tại (id: ${id})`);
        this.checkWriteScope(locked, dataScope);
        // Everything above was worked out from the row as it was read: another save since then is a conflict, and it
        // is told before anything about the result (a unit reported while the form was open: AC-60).
        const seen = dto.expectedUpdatedAt
          ? new Date(dto.expectedUpdatedAt)
          : existing.updatedAt;
        if (locked.updatedAt.getTime() !== seen.getTime())
          throw new ConflictException(CHANGED_BY_ANOTHER);

        const newResult =
          dto.ketQuaXuLyKhac !== undefined &&
          !sameResult(dto.ketQuaXuLyKhac, locked.ketQuaXuLyKhac)
            ? (dto.ketQuaXuLyKhac ?? '')
            : null;
        if (newResult !== null && isBlankResult(newResult))
          throw new PetitionResultError(
            PETITION_RESULT_ERROR.CANNOT_BE_CLEARED,
          );
        const units = await this.unitsAfterEdit(tx, dto, locked);

        const saved = await this.audit.wrapUpdate({
          fetchFn: () =>
            tx.petition.findUnique({ where: { id }, include: petitionInclude }),
          updateFn: async () => {
            const updated = await tx.petition.update({
              where: { id },
              data: { ...petitionData, ...units },
              include: petitionInclude,
            });
            if (newResult === null) return updated;
            const entry = await this.results.append(tx, {
              petitionId: id,
              content: newResult,
              source: 'FORM',
              actorId,
              meta,
            });
            newEntryId = entry.id;
            return tx.petition.findUnique({
              where: { id },
              include: petitionInclude,
            });
          },
          action: 'PETITION_UPDATED',
          subject: 'Petition',
          subjectId: id,
          userId: actorId,
          meta: { ipAddress: meta?.ipAddress, userAgent: meta?.userAgent },
          withhold: AUDIT_WITHHELD,
          tx,
        });
        if (
          units.processingTeamId !== undefined &&
          units.processingTeamId !== locked.processingTeamId
        ) {
          newUnitId = units.processingTeamId;
          await this.audit.log(
            {
              userId: actorId,
              action: 'PETITION_PROCESSING_UNIT_CHANGED',
              subject: 'Petition',
              subjectId: id,
              metadata: {
                fromTeamId: locked.processingTeamId,
                toTeamId: units.processingTeamId,
                fromAssignedTeamId: locked.assignedTeamId,
                toAssignedTeamId: units.assignedTeamId ?? null,
              },
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
            tx,
          );
        }
        return saved;
      });
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2025' || isWriteConflict(e))
        throw new ConflictException(CHANGED_BY_ANOTHER);
      throw e;
    }
    this.announceUnit(id, newUnitId, actorId);
    if (newEntryId) this.results.announce(newEntryId);

    if (reviewedDuplicateIds.length > 0) {
      await this.audit.log({
        userId: actorId,
        action: 'PETITION_DUPLICATE_REVIEWED',
        subject: 'Petition',
        subjectId: id,
        metadata: { reviewedDuplicateIds },
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      });
    }

    if (dto.assignedToId && dto.assignedToId !== existing.assignedToId) {
      const actor = await this.prisma.user.findUnique({
        where: { id: actorId },
        select: { firstName: true, lastName: true },
      });
      const byUserName = actor
        ? `${actor.firstName ?? ''} ${actor.lastName ?? ''}`.trim()
        : '';
      const petitionTitle = existing.senderName
        ? `${existing.petitionType} - ${existing.senderName}`
        : ((existing as any).stt ?? id);
      this.eventEmitter.emit(
        'petition.assigned',
        new PetitionAssignedEvent(
          id,
          petitionTitle,
          dto.assignedToId,
          actorId,
          byUserName,
        ),
      );
    }

    // Log separate PETITION_STATUS_CHANGED event for timeline queries
    if (dto.status !== undefined && dto.status !== existing.status) {
      await this.audit.log({
        userId: actorId,
        action: 'PETITION_STATUS_CHANGED',
        subject: 'Petition',
        subjectId: id,
        metadata: { fromStatus: existing.status, toStatus: dto.status },
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      });
    }

    return {
      success: true,
      data: record,
      message: 'Cập nhật đơn thư thành công',
    };
  }

  /**
   * The units of a petition after an edit: nothing at all unless the text of "Đơn vị xử lý" really changed (SPEC
   * BR-02, AC-55: an old petition saved for another field keeps the unit a tool linked it to).
   */
  private async unitsAfterEdit(
    tx: Prisma.TransactionClient,
    dto: Pick<UpdatePetitionDto, 'donViGiaiQuyet'>,
    petition: PetitionInHand & { donViGiaiQuyet: string | null },
  ): Promise<{
    processingTeamId?: string | null;
    assignedTeamId?: string | null;
  }> {
    const text = (value: string | null | undefined) => (value ?? '').trim();
    if (
      dto.donViGiaiQuyet === undefined ||
      text(dto.donViGiaiQuyet) === text(petition.donViGiaiQuyet)
    )
      return {};
    return unitsAfterProcessingChange(
      petition,
      await this.processingTeamOf(tx, dto.donViGiaiQuyet),
    );
  }

  // ─────────────────────────────────────────────
  // DELETE (soft delete)
  // ─────────────────────────────────────────────
  async delete(
    id: string,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    const existing = await this.prisma.petition.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException(`Đơn thư không tồn tại (id: ${id})`);
    }

    if (!mayDeletePetition(existing, dataScope))
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bản ghi này');

    await orConflict(CHANGED_BY_ANOTHER, () =>
      this.caseBoundary.sourceDeletion('Petition', id, actorId, async (tx) => {
        await tx.petition.update({
          where: {
            id,
            updatedAt: existing.updatedAt,
            linkedCaseId: existing.linkedCaseId,
          },
          data: { deletedAt: new Date() },
        });

        await this.audit.log(
          {
            userId: actorId,
            action: 'PETITION_DELETED',
            subject: 'Petition',
            subjectId: id,
            metadata: { stt: existing.stt, softDelete: true },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
      },
    ),
    );
    return { success: true, message: 'Xóa đơn thư thành công' };
  }

  // ─────────────────────────────────────────────
  // CONVERT TO INCIDENT
  // ─────────────────────────────────────────────
  /**
   * A new incident has no team, as before, as long as whoever makes it can open it. A processing unit cannot: it
   * reaches the incidents of its team alone, so the incident is given to its unit (SPEC BR-06, AC-08): the assigned
   * one when the actor may write incidents there, otherwise the one the petition was entered for.
   */
  private unitOfNewIncident(
    petition: Pick<Petition, 'assignedTeamId' | 'createdTeamId'>,
    investigatorId: string | undefined,
    dataScope: DataScope | null | undefined,
  ): string | undefined {
    const asBefore = {
      assignedTeamId: null,
      investigatorId: investigatorId ?? null,
    };
    if (recordReadable('Incident', asBefore, dataScope)) return undefined;
    return [petition.assignedTeamId, petition.createdTeamId].find(
      (id): id is string =>
        !!id && teamInScope(id, dataScope, 'write', 'Incident'),
    );
  }

  async convertToIncident(
    petitionId: string,
    dto: ConvertToIncidentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    // Validate required fields (EC-01)
    if (!dto.incidentName || !dto.incidentType) {
      throw new BadRequestException(
        'Tên vụ việc và Loại vụ việc là bắt buộc khi chuyển đổi',
      );
    }

    // One transaction, judged on the locked row: a conflict or a refusal leaves no incident behind.
    const incident = await orConflict(CHANGED_BY_ANOTHER, () =>
      this.prisma.$transaction(async (tx) => {
        await takeWriteLocks(tx, { actorId, petitionIds: [petitionId] });
        const petition = await tx.petition.findFirst({
          where: { id: petitionId, deletedAt: null },
        });
        if (!petition) {
          throw new NotFoundException(
            `Đơn thư không tồn tại (id: ${petitionId})`,
          );
        }
        this.checkWriteScope(petition, dataScope);

        // Prevent re-conversion if already converted
        if (petition.linkedIncidentId) {
          throw new BadRequestException(
            'Đơn thư này đã được chuyển thành Vụ việc trước đó',
          );
        }
        if (petition.linkedCaseId) {
          throw new BadRequestException(
            'Đơn thư này đã được chuyển thành Vụ án, không thể chuyển thành Vụ việc',
          );
        }
        if (
          dto.expectedUpdatedAt &&
          petition.updatedAt.getTime() !==
            new Date(dto.expectedUpdatedAt).getTime()
        )
          throw new ConflictException(CHANGED_BY_ANOTHER);

        // Generate incident code: VV-{YEAR}-{SEQ}
        const year = new Date().getFullYear();
        const count = await tx.incident.count();
        // Column by column: the gate over the writers of a status reads every column of a write and refuses a spread.
        const carried = incidentFromPetition(petition);
        const created = await tx.incident.create({
          data: {
            crimeChinhId: carried.crimeChinhId,
            toiDanhBanDau: carried.toiDanhBanDau,
            loaiThongTin: carried.loaiThongTin,
            ngayXayRa: carried.ngayXayRa,
            phanLoaiToiPhamLinhVuc: carried.phanLoaiToiPhamLinhVuc,
            soPhieuChuyen: carried.soPhieuChuyen,
            ngayPhieuChuyen: carried.ngayPhieuChuyen,
            doVatTaiLieuKemTheo: carried.doVatTaiLieuKemTheo,
            ngayVietDon: carried.ngayVietDon,
            ngayVietDonEdtf: carried.ngayVietDonEdtf,
            ngayVietDonChu: carried.ngayVietDonChu,
            phanLoaiNguonTinBanDau: carried.phanLoaiNguonTinBanDau,
            ngayCapCccd: carried.ngayCapCccd,
            noiCapCccd: carried.noiCapCccd,
            nhanXet: carried.nhanXet,
            ngayDeXuat: carried.ngayDeXuat,
            benVu: carried.benVu,
            sdtNguoiToGiac: carried.sdtNguoiToGiac,
            diaChiNguoiToGiac: carried.diaChiNguoiToGiac,
            cmndNguoiToGiac: carried.cmndNguoiToGiac,
            sinhNamNguoiToGiac: carried.sinhNamNguoiToGiac,
            doiTuongCaNhan: carried.doiTuongCaNhan,
            diaChiXayRa: carried.diaChiXayRa,
            chuyenTuDonVi: carried.chuyenTuDonVi,
            ngayTiepNhanNguonTin: carried.ngayTiepNhanNguonTin,
            laCongNgheCaoVV: carried.laCongNgheCaoVV,
            code: `VV-${year}-${String(count + 1).padStart(5, '0')}`,
            name: dto.incidentName,
            incidentType: dto.incidentType,
            description: dto.description?.trim()
              ? dto.description
              : carried.description,
            investigatorId: dto.assignedToId,
            assignedTeamId: this.unitOfNewIncident(
              petition,
              dto.assignedToId,
              dataScope,
            ),
            sourcePetitionId: petitionId,
            status: 'TIEP_NHAN',
            // Người chuyển là người tạo + Cán bộ nhập — thiếu thì cột "Người nhập" trắng, lọt bộ lọc.
            createdById: actorId,
            canBoNhapId: actorId,
          },
        });
        await this.processingOutbox?.enqueue(
          tx,
          'INCIDENT',
          created.id,
          'CONVERTED',
        );
        await tx.petition.update({
          where: { id: petitionId },
          data: {
            linkedIncidentId: created.id,
            status: PetitionStatus.DA_CHUYEN_VU_VIEC,
            // Chuyển đơn thư lên vụ việc/vụ án LÀ một kết quả xử lý — đóng mốc, nếu không
            // thì đơn đã chuyển mãi mãi nằm ở ô "đã xong nhưng chưa rõ ngày".
            ...machMocGiaiQuyet(
              'petition',
              petition.status,
              PetitionStatus.DA_CHUYEN_VU_VIEC,
              petition.ngayGiaiQuyet,
            ),
          },
        });
        // Document handoff: the files of the petition now also belong to the incident.
        await tx.document.updateMany({
          where: { petitionId, deletedAt: null },
          data: { incidentId: created.id },
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'PETITION_CONVERTED_TO_INCIDENT',
            subject: 'Petition',
            subjectId: petitionId,
            metadata: {
              incidentId: created.id,
              incidentCode: created.code,
              incidentName: created.name,
              // What taking the conversion back returns the petition to.
              previousStatus: petition.status,
              previousNgayGiaiQuyet: petition.ngayGiaiQuyet,
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
        return created;
      }),
    );

    return {
      success: true,
      data: {
        petition: { id: petitionId, status: PetitionStatus.DA_CHUYEN_VU_VIEC },
        incident,
      },
      message: 'Chuyển thành Vụ việc thành công',
    };
  }

  // ─────────────────────────────────────────────
  // CONVERT TO CASE
  // ─────────────────────────────────────────────
  async convertToCase(
    petitionId: string,
    dto: ConvertToCaseDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    void dataScope;
    // Create Case and update Petition atomically in one transaction
    let caseRecord: Prisma.CaseGetPayload<object>;
    let replayed = false;
    try {
      const creation = await this.caseCreation.execute(
        {
          kind: 'Petition',
          sourceId: petitionId,
          expectedUpdatedAt: dto.expectedUpdatedAt,
          requestKey: dto.requestKey,
          payload: { ...dto },
        },
        actorId,
        async (tx, currentSource, context) => {
          const petition = currentSource as Petition;
          this.checkWriteScope(petition, context.scope);

          // Prevent re-conversion
          if (petition.linkedCaseId) {
            throw new BadRequestException(
              'Đơn thư này đã được chuyển thành Vụ án trước đó',
            );
          }
          if (petition.linkedIncidentId) {
            throw new BadRequestException(
              'Đơn thư này đã được chuyển thành Vụ việc, không thể chuyển thành Vụ án',
            );
          }

          // Validate required fields (EC-01, AC-03)
          if (!dto.caseName || !dto.crime || !dto.jurisdiction) {
            throw new BadRequestException(
              'Tên vụ án, Tội danh và Thẩm quyền là bắt buộc khi chuyển đổi',
            );
          }

          // Mã vụ án cấp qua CHÍNH bộ đếm CASE của đường tạo vụ án thường, cùng giao dịch (BUG-010, 19/09/2026 —
          // trước đây vụ án chuyển từ đơn thư không có mã: chìm cuối danh sách, rơi khỏi tìm theo mã, bản in trống số).
          const { number: caseCode, logId: caseCodeLogId } =
            await this.docNums.commitWithTx('CASE', { userId: actorId }, tx);
          const crimeOfPetition = petition.crimeChinhId
            ? await tx.crime.findUnique({
                where: { id: petition.crimeChinhId },
                select: { name: true },
              })
            : null;
          const newCase = await tx.case.create({
            data: await context.prepare({
              caseCode,
              name: dto.caseName,
              crime: dto.crime,
              unit: dto.jurisdiction,
              status: CaseStatus.TIEP_NHAN,
              // v0.37.1 PR-AUDIT — close provenance gap: convertToCase was creating Case
              // without caseProvenance, which would fail NOT NULL contract in PR-PROV-2.
              caseProvenance: 'FROM_PETITION' as const,
              linkedPetitionId: petitionId,
            },
            caseFromPetition(petition, {
              suspect: dto.suspect,
              crime: dto.crime,
              crimeOfPetition: crimeOfPetition?.name,
            })),
          });
          await tx.documentNumberLog.update({
            where: { id: caseCodeLogId },
            data: { documentId: newCase.id },
          });
          await this.processingOutbox?.enqueue(tx, 'CASE', newCase.id, 'CONVERTED');

          await tx.petition.update({
            where: {
              id: petitionId,
              // P1-002 fix: always-lock (was conditional). DTO requires expectedUpdatedAt.
              updatedAt: new Date(dto.expectedUpdatedAt),
              linkedCaseId: null,
              linkedIncidentId: null,
            },
            data: {
              linkedCaseId: newCase.id,
              status: PetitionStatus.DA_CHUYEN_VU_AN,
              // Chuyển đơn thư lên vụ việc/vụ án LÀ một kết quả xử lý — đóng mốc, nếu không
              // thì đơn đã chuyển mãi mãi nằm ở ô "đã xong nhưng chưa rõ ngày".
              ...machMocGiaiQuyet(
                'petition',
                petition.status,
                PetitionStatus.DA_CHUYEN_VU_AN,
                petition.ngayGiaiQuyet,
              ),
            },
          });

          // v0.52 Cycle 4 — Document handoff: petition-linked tài liệu re-link sang case mới
          // trong CÙNG transaction. petitionId giữ làm provenance, caseId set để Case tab
          // "Tài liệu" hiển thị evidence của đơn gốc. Soft-deleted documents bỏ qua.
          const sourceDocuments = await tx.document.findMany({
            where: { petitionId, deletedAt: null },
            select: { id: true, updatedAt: true },
          });
          for (const document of sourceDocuments)
            await this.caseEvidence.assertDocumentCanChangeParent(
              tx,
              document.id,
              { actorId },
              newCase.id,
              { targetCreatedInTransaction: true },
            );
          const moved = await tx.document.updateMany({
            where: {
              petitionId,
              deletedAt: null,
              id: { in: sourceDocuments.map((document) => document.id) },
              OR: sourceDocuments.map((document) => ({
                id: document.id,
                updatedAt: document.updatedAt,
              })),
            },
            data: { caseId: newCase.id },
          });
          if (moved.count !== sourceDocuments.length)
            throw new ConflictException(
              'Source Documents changed during Case conversion',
            );

          await this.audit.log(
            {
              userId: actorId,
              action: 'PETITION_CONVERTED_TO_CASE',
              subject: 'Petition',
              subjectId: petitionId,
              metadata: {
                caseId: newCase.id,
                caseName: newCase.name,
                crime: dto.crime,
                jurisdiction: dto.jurisdiction,
                previousStatus: petition.status,
                previousNgayGiaiQuyet: petition.ngayGiaiQuyet,
              },
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
            tx,
          );
          return newCase;
        },
      );
      caseRecord = creation.caseRecord;
      replayed = creation.replayed;
    } catch (e) {
      // P1-002: P2025 = row not found với updatedAt mismatch → race detected.
      // P2002 = unique constraint violation (partial index on linkedCaseId) → race detected at DB.
      const code = (e as { code?: string })?.code;
      if (code === 'P2025' || code === 'P2002' || isWriteConflict(e)) {
        throw new ConflictException(
          'Đơn thư đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.',
        );
      }
      throw e;
    }

    // Như đường tạo vụ án thường: báo "vụ án vừa được tạo" cho thủ trưởng (rà mã 19/09/2026 — trước đây vụ án sinh
    // từ chuyển đơn thư / khởi tố vụ việc không có thông báo).
    if (!replayed)
      this.eventEmitter.emit(
        'case.created',
        new CaseCreatedEvent(caseRecord.id, caseRecord.caseCode ?? '', actorId),
      );

    return {
      success: true,
      data: {
        petition: { id: petitionId, status: PetitionStatus.DA_CHUYEN_VU_AN },
        case: caseRecord,
      },
      message: 'Chuyển thành Vụ án thành công',
    };
  }

  // ─────────────────────────────────────────────
  // ASSIGN (dispatcher only)
  // ─────────────────────────────────────────────
  async assignPetition(
    id: string,
    dto: AssignPetitionDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    // v0.36.0.0: include assignedTeam.wardId + ward để compute escalation FROM ward
    const existing = await this.prisma.petition.findFirst({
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
      throw new NotFoundException(`Đơn thư không tồn tại (id: ${id})`);
    if (!mayAssignPetition(existing, dataScope))
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bản ghi này');

    const team = await this.prisma.team.findFirst({
      where: { id: dto.assignedTeamId, isActive: true },
    });
    if (!team)
      throw new BadRequestException(
        `Tổ không tồn tại hoặc đã ngừng hoạt động (id: ${dto.assignedTeamId})`,
      );
    if (isRootTeam(team))
      throw new BadRequestException({
        code: ASSIGN_ROOT_TEAM,
        message: ASSIGN_ROOT_TEAM,
      });

    // I.1: auto-assign to leader when assignedToId not provided
    let resolvedAssignedToId: string | null = dto.assignedToId ?? null;
    if (dto.assignedToId) {
      const member = await this.prisma.userTeam.findFirst({
        where: { userId: dto.assignedToId, teamId: dto.assignedTeamId },
      });
      if (!member)
        throw new BadRequestException(
          'Cán bộ xử lý không thuộc tổ được chỉ định',
        );
    } else {
      // Auto-detect leader
      const members = await this.prisma.userTeam.findMany({
        where: { teamId: dto.assignedTeamId },
        select: { userId: true, isLeader: true },
      });
      const leader = members.find((m) => m.isLeader);
      if (leader) {
        resolvedAssignedToId = leader.userId;
      } else {
        console.warn(
          `[PetitionsService] assignPetition: team ${dto.assignedTeamId} has no leader — assignedToId left null`,
        );
      }
    }

    // Only a deadline the assignment CHANGES is refused: assigning a managed record without one stays possible.
    const writeDeadline =
      (await assertDeadlineNotManaged(
        this.deadlineWriter,
        this.prisma,
        'PETITION',
        id,
        dto.deadline ? new Date(dto.deadline) : undefined,
      )) === 'WRITE' && !!dto.deadline;

    let newUnitId: string | null = null;
    try {
      await this.prisma.$transaction(async (tx) => {
        const locked = await this.lockAssignable(tx, id, actorId, dataScope);
        const moves = assignmentMovesProcessing(locked, team);
        await tx.petition.update({
          where: {
            id,
            ...(dto.expectedUpdatedAt
              ? { updatedAt: dto.expectedUpdatedAt }
              : {}),
          },
          data: {
            assignedTeamId: dto.assignedTeamId,
            assignedToId: resolvedAssignedToId,
            ...(moves && {
              processingTeamId: team.id,
              donViGiaiQuyet: team.name,
            }),
            ...(writeDeadline ? { deadline: new Date(dto.deadline!) } : {}),
          },
        });
        if (moves) {
          newUnitId = team.id;
          await this.audit.log(
            {
              userId: actorId,
              action: 'PETITION_PROCESSING_UNIT_CHANGED',
              subject: 'Petition',
              subjectId: id,
              metadata: {
                fromTeamId: locked.processingTeamId,
                toTeamId: team.id,
                fromAssignedTeamId: locked.assignedTeamId,
                toAssignedTeamId: team.id,
              },
              ipAddress: meta?.ipAddress,
              userAgent: meta?.userAgent,
            },
            tx,
          );
        }
      });
    } catch (e) {
      if (
        isWriteConflict(e) ||
        ((e as { code?: string })?.code === 'P2025' && dto.expectedUpdatedAt)
      ) {
        throw new ConflictException(CHANGED_BY_ANOTHER);
      }
      throw e;
    }

    this.announceUnit(id, newUnitId, actorId);

    await this.audit.log({
      userId: actorId,
      action: 'PETITION_ASSIGNED',
      subject: 'Petition',
      subjectId: id,
      metadata: {
        fromTeamId: existing.assignedTeamId ?? null,
        toTeamId: dto.assignedTeamId,
        fromAssignedToId: existing.assignedToId ?? null,
        toAssignedToId: dto.assignedToId ?? null,
        dispatchedBy: actorId,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    // v0.36.0.0: emit PETITION_ESCALATED_FROM_WARD khi ward team → non-ward team
    const existingWithTeam = existing as typeof existing & {
      assignedTeam: {
        wardId: string | null;
        ward: { name: string } | null;
      } | null;
    };
    const wasInWardTeam = existingWithTeam.assignedTeam?.wardId != null;
    const isReassigning = dto.assignedTeamId !== existing.assignedTeamId;
    if (wasInWardTeam && isReassigning) {
      const newTeam = await this.prisma.team.findUnique({
        where: { id: dto.assignedTeamId },
        select: { wardId: true },
      });
      if (newTeam && newTeam.wardId == null) {
        await this.audit.log({
          userId: actorId,
          action: 'PETITION_ESCALATED_FROM_WARD',
          subject: 'Petition',
          subjectId: id,
          metadata: {
            oldTeamId: existing.assignedTeamId,
            newTeamId: dto.assignedTeamId,
            oldWardId: existingWithTeam.assignedTeam!.wardId,
            oldWardName: existingWithTeam.assignedTeam!.ward?.name ?? null,
          },
          ipAddress: meta?.ipAddress,
          userAgent: meta?.userAgent,
        });
      }
    }

    return { success: true, message: 'Phân công đơn thư thành công' };
  }

  // ─────────────────────────────────────────────
  // EXPORT TO EXCEL
  // ─────────────────────────────────────────────
  async exportToExcel(
    query: ExportPetitionsQueryDto,
    dataScope: DataScope | null | undefined,
    res: Response,
    actorId?: string,
  ): Promise<void> {
    const where: Prisma.PetitionWhereInput = { deletedAt: null };

    // Lượt xuất áp CÙNG thẻ với danh sách: màn lọc bằng thẻ còn vài đơn mà tệp xuất ra mọi đơn khớp
    // ngày/đơn vị là hai câu trả lời khác nhau cho cùng một câu hỏi.
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.timKiem.dieuKien({ search: query.search, tk: query.tk }),
    );

    if (query.ids) {
      where.id = {
        in: query.ids
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
    }
    if (query.fromDate) {
      where.receivedDate = {
        ...(where.receivedDate as Prisma.DateTimeFilter | undefined),
        gte: new Date(query.fromDate),
      };
    }
    if (query.toDate) {
      where.receivedDate = {
        ...(where.receivedDate as Prisma.DateTimeFilter | undefined),
        lte: new Date(query.toDate + 'T23:59:59.999Z'),
      };
    }
    if (query.unit) {
      // Lọc theo ĐÚNG cột mà cột "Đơn vị giải quyết" đang hiện. Trước 27/08/2026 nó lọc `unit`
      // — cột rỗng hoàn toàn — nên bộ lọc không bao giờ ra kết quả, và cán bộ tưởng đơn vị ấy
      // không có hồ sơ nào. Giữ tên tham số `unit` để địa chỉ trang cũ vẫn dùng được.
      where.donViGiaiQuyet = { contains: query.unit, mode: 'insensitive' };
    }
    if (query.status) {
      where.status = query.status as Parameters<
        typeof buildPetitionScopeFilter
      >[0] extends never
        ? never
        : string as any;
    }

    // Apply data scope filter
    const scopeFilter = buildPetitionScopeFilter(dataScope);
    if (scopeFilter) {
      noiVaoWhere(where as Record<string, unknown>, [
        scopeFilter as Prisma.PetitionWhereInput,
      ]);
    }

    const records = await this.prisma.petition.findMany({
      where,
      take: 500,
      // Cùng thứ tự với DANH SÁCH trên màn hình: sắp theo cột sinh để 9 hồ sơ có ngày
      // phi lý (năm 3023, 2925...) chìm xuống cuối. Nếu xuất file mà thứ tự khác màn
      // hình thì cán bộ đối chiếu hai bên sẽ tưởng dữ liệu sai.
      orderBy: [
        { sortReceivedDate: { sort: 'desc', nulls: 'last' } },
        { id: 'desc' },
      ],
      select: {
        id: true,
        stt: true,
        receivedDate: true,
        senderName: true,
        senderAddress: true,
        summary: true,
        petitionType: true,
        status: true,
        notes: true,
        unit: true,
        assignedTo: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    const COL_COUNT = 10;
    const COLUMN_HEADERS = [
      'STT',
      'Mã đơn',
      'Ngày tiếp nhận',
      'Người gửi',
      'Địa chỉ',
      'Nội dung tóm tắt',
      'Phân loại',
      'Trạng thái',
      'ĐTV phụ trách',
      'Ghi chú',
    ];
    const COLUMN_WIDTHS = [6, 18, 16, 20, 25, 40, 18, 20, 20, 25];

    const fromStr = query.fromDate
      ? new Date(query.fromDate).toLocaleDateString('vi-VN')
      : '';
    const toStr = query.toDate
      ? new Date(query.toDate).toLocaleDateString('vi-VN')
      : '';
    const period =
      fromStr && toStr
        ? `Từ ngày ${fromStr} đến ngày ${toStr}`
        : 'Tất cả thời gian';

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Danh sách đơn thư');

    // Rows 1–6: BCA letterhead
    BcaExcelHelper.addHeader(sheet, COL_COUNT, 'DANH SÁCH ĐƠN THƯ', period);

    // Row 7: column headers
    const headerRow = sheet.getRow(7);
    BcaExcelHelper.addColumnHeaders(headerRow, COLUMN_HEADERS, COLUMN_WIDTHS);

    // Data rows from row 8
    records.forEach((rec, idx) => {
      const assignedName = rec.assignedTo
        ? `${rec.assignedTo.firstName ?? ''} ${rec.assignedTo.lastName ?? ''}`.trim()
        : '';
      const dataRow = sheet.addRow([
        idx + 1,
        rec.stt ?? '',
        rec.receivedDate ? rec.receivedDate.toLocaleDateString('vi-VN') : '',
        rec.senderName ?? '',
        rec.senderAddress ?? '',
        rec.summary ?? '',
        rec.petitionType ?? '',
        rec.status ?? '',
        assignedName,
        rec.notes ?? '',
      ]);
      BcaExcelHelper.styleDataRow(dataRow, idx % 2 === 1, COL_COUNT);
    });

    // Footer + print setup
    const lastDataRow = sheet.lastRow?.number ?? 7;
    BcaExcelHelper.addFooter(sheet, lastDataRow + 2, COL_COUNT);
    BcaExcelHelper.setPrintSetup(sheet);

    if (actorId) {
      await this.audit.log({
        userId: actorId,
        action: 'PETITION_EXPORTED',
        subject: 'Petition',
        subjectId: 'bulk',
        metadata: {
          count: records.length,
          filters: {
            fromDate: query.fromDate,
            toDate: query.toDate,
            unit: query.unit,
            status: query.status,
          },
        },
      });
    }

    const filename = `DanhSachDonThu_${homNayVN()}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    try {
      await workbook.xlsx.write(res);
    } catch (err) {
      this.logger.error('ExcelJS write failed for petition export', err);
      if (!res.headersSent) res.status(500).json({ error: 'Export failed' });
      else res.destroy();
    }
  }

  /**
   * Nhóm đơn TRÙNG theo một tiêu chí — nguồn dữ liệu của màn Đơn trùng và của tệp xuất.
   *
   * Gom trên cột CHUẨN HOÁ do CSDL sinh (`*_chuan`, migration `don_trung_chuan_hoa`): giữ dấu thanh,
   * quy một dạng Unicode + một cách đặt dấu + không hoa thường. So nguyên văn thì "Toà án nhân dân Quận
   * 5" và "Tòa án Nhân dân quận 5" là hai nhóm; bỏ dấu thì "Hồ Vĩnh Thanh" gộp nhầm "Hồ Vĩnh Thạnh".
   *
   * Nhóm "nặc danh" bị loại: 183 đơn ấy không phải một người gửi nhiều lần.
   *
   * Phân trang theo NHÓM (mỗi trang N nhóm, kèm mọi đơn của nhóm) — đếm theo đơn thì trang cắt ngang
   * giữa nhóm và cán bộ không còn thấy nhóm nào trọn vẹn.
   */
  async listDuplicates(
    query: QueryDuplicatesDto,
    dataScope?: DataScope | null,
    tuyChon: TuyChonNhomTrung = {},
  ): Promise<{
    data: NhomDonTrung[];
    total: number;
    criteria: TieuChiTrung;
    ky: KyDaGiai;
  }> {
    const criteria = (query.criteria ?? 'senderName') as TieuChiTrung;
    if (!Object.prototype.hasOwnProperty.call(COT_TIEU_CHI_TRUNG, criteria)) {
      throw new BadRequestException(
        `Tiêu chí trùng không hợp lệ: ${String(query.criteria)}. Nhận: ${Object.keys(COT_TIEU_CHI_TRUNG).join(', ')}`,
      );
    }
    const cot = COT_TIEU_CHI_TRUNG[criteria];
    // Đường xuất Excel lấy TẤT CẢ nhóm trong MỘT lượt: gọi lại theo trang thì mỗi lượt tính lại toàn bộ
    // phép gom (262 ms trên bản sao prod) — 7.500 nhóm là ~150 lượt, đủ để nginx cắt ở 60 giây.
    const limit = tuyChon.tatCaNhom
      ? Number.MAX_SAFE_INTEGER
      : (query.limit ?? 20);
    const offset = tuyChon.tatCaNhom ? 0 : (query.offset ?? 0);

    const where: Prisma.PetitionWhereInput = { deletedAt: null };
    // Thẻ tìm kiếm (và `search` cũ) — đọc TRƯỚC mọi truy vấn: khoá lạ là 400.
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.timKiem.dieuKien({ search: query.search, tk: query.tk }),
    );
    if (query.status) {
      if (!(Object.values(PetitionStatus) as string[]).includes(query.status)) {
        throw new BadRequestException(
          `Trạng thái không hợp lệ: ${query.status}`,
        );
      }
      where.status = query.status as PetitionStatus;
    }
    const ky = this.timKiem.kyApDung(
      await this.settings.getKyThongKe({ truong: query.thongKeTruongNgay }),
      query.tk,
    );
    apDungKyVaoWhere(
      where as Record<string, unknown>,
      ky,
      query.fromDate,
      query.toDate,
      'ngayDeXuat',
    );
    const scopeFilter = buildPetitionScopeFilter(dataScope);
    if (scopeFilter) {
      noiVaoWhere(where as Record<string, unknown>, [
        scopeFilter as Prisma.PetitionWhereInput,
      ]);
    }

    // Bước 1 — các giá trị xuất hiện từ 2 đơn trở lên. `notIn` loại cả NULL lẫn rỗng (Prisma 7 không
    // nhận `not: null` trong groupBy) và loại luôn nhóm "nặc danh".
    const nhomTho = await (
      this.prisma.petition.groupBy as never as (
        a: unknown,
      ) => Promise<Array<Record<string, unknown>>>
    )({
      by: [cot],
      where: { ...where, [cot]: { notIn: ['', ...LOAI_KHOI_NHOM_TRUNG] } },
      _count: { _all: true },
      having: { [cot]: { _count: { gt: 1 } } },
    });

    const dem = (g: Record<string, unknown>) =>
      Number((g._count as { _all?: number } | undefined)?._all ?? 0);
    const sapXep = [...nhomTho]
      .filter((g) => typeof g[cot] === 'string' && String(g[cot]).length > 0)
      .sort(
        (a, b) =>
          dem(b) - dem(a) || String(a[cot]).localeCompare(String(b[cot])),
      );
    const trang = sapXep.slice(offset, offset + limit);
    const giaTriTrang = trang.map((g) => String(g[cot]));

    // Bước 2 — đơn của các nhóm TRÊN TRANG (không lấy cả 7.500 nhóm về).
    //
    // Nhóm sắp theo SỐ ĐƠN giảm dần nên trang 1 luôn là các nhóm to nhất: lấy trọn mọi đơn thì một
    // trang `criteria=senderAddress` trả 3.195 đơn ≈ 1,9 MB (đo trên bản sao prod 18/09/2026). Mặc định
    // lấy tối đa `SO_DON_MOI_NHOM` đơn/nhóm — bảng vẫn nói rõ nhóm có bao nhiêu đơn. Đường xuất Excel
    // truyền `soDonMoiNhom: null` để lấy trọn.
    const soDonMoiNhom =
      tuyChon.soDonMoiNhom === undefined
        ? SO_DON_MOI_NHOM
        : tuyChon.soDonMoiNhom;
    const chonDon = {
      id: true,
      stt: true,
      senderName: true,
      senderPhone: true,
      senderAddress: true,
      suspectedPerson: true,
      detailContent: true,
      ngayDeXuat: true,
      status: true,
      [cot]: true,
    } as Prisma.PetitionSelect;
    const sapDon = [
      { ngayDeXuat: { sort: 'asc', nulls: 'last' } },
      { id: 'asc' },
    ] as Prisma.PetitionOrderByWithRelationInput[];

    const dons = !giaTriTrang.length
      ? []
      : soDonMoiNhom === null
        ? await this.prisma.petition.findMany({
            where: { ...where, [cot]: { in: giaTriTrang } },
            orderBy: sapDon,
            select: chonDon,
          })
        : (
            await Promise.all(
              giaTriTrang.map((giaTri) =>
                this.prisma.petition.findMany({
                  where: { ...where, [cot]: giaTri },
                  orderBy: sapDon,
                  take: soDonMoiNhom,
                  select: chonDon,
                }),
              ),
            )
          ).flat();

    const theoNhom = new Map<string, DonTrong[]>();
    for (const d of dons as unknown as Array<
      DonTrong & Record<string, unknown>
    >) {
      const giaTriCot = d[cot];
      const k = typeof giaTriCot === 'string' ? giaTriCot : '';
      const ds = theoNhom.get(k);
      if (ds) ds.push(d);
      else theoNhom.set(k, [d]);
    }
    // Sắp lại trong nhóm thay vì tin thứ tự truy vấn: "hồ sơ gốc" là đơn có NGÀY ĐỀ XUẤT sớm nhất; đọc sai cột này là
    // chỉ sai đúng thứ cán bộ dùng để đối chiếu. Đơn chưa có ngày xuống cuối.
    const mocThoiGian = (d: DonTrong) =>
      d.ngayDeXuat?.getTime() ?? Number.POSITIVE_INFINITY;
    for (const ds of theoNhom.values()) {
      ds.sort(
        (a, b) => mocThoiGian(a) - mocThoiGian(b) || a.id.localeCompare(b.id),
      );
    }

    return {
      criteria,
      // Kỳ ĐANG ÁP để màn nói rõ đang tính trong khoảng nào (ô ngày trống thì là kỳ mặc định admin đặt).
      ky,
      total: sapXep.length,
      data: trang.map((g) => {
        const giaTri = String(g[cot]);
        const ds = theoNhom.get(giaTri) ?? [];
        return {
          giaTri,
          // Số đơn của NHÓM theo bước gom: bước lấy đơn dùng cùng điều kiện nên bằng nhau, nhưng lấy
          // số của bước gom để trang hiện đúng cả khi một đơn vừa bị xoá giữa hai truy vấn.
          soDon: dem(g),
          // "Hồ sơ gốc" = đơn có NGÀY ĐỀ XUẤT sớm nhất nhóm — đúng cột bảng đang hiện và đang lọc.
          // (Ngày nhận lệch ngày đề xuất ở 29.231/47.352 đơn, nên phải nói rõ theo cột nào.)
          goc: ds[0] ?? null,
          dons: ds,
        };
      }),
    };
  }

  // ─────────────────────────────────────────────
  // EXPORT WARD PETITIONS (Đơn thư theo phường/xã)
  // Mirror IncidentsService.exportWardIncidents — BCA-styled XLSX
  // Endpoint: GET /api/v1/petitions/export/ward
  // ─────────────────────────────────────────────
  /**
   * Xuất đúng những gì màn Đơn thư phường/xã đang lọc: CÙNG tham số (`tk`, `wardTeamId`, `chiToPhuong`,
   * `status`, `petitionType`, ngày…) và CÙNG điều kiện với `getList` — gọi thẳng `getList` theo từng trang.
   * Bản cũ (tới 17/09/2026) lọc `donViGiaiQuyet` bằng ID phường (không bao giờ khớp), ngày theo `createdAt`
   * (ngày di trú), bỏ qua thẻ/trạng thái/loại đơn và cắt ở 500 dòng.
   */
  /**
   * Xuất Excel danh sách Đơn thư theo ĐÚNG bộ lọc và thứ tự của bảng (anh yêu cầu 18/09/2026: nút Xuất
   * Excel trong khung Bộ lọc). Cùng `dungWhereDanhSach`, `thuTuDanhSach`, `CHON_DONG_DANH_SACH_DON_THU`
   * với màn danh sách — không có đường thứ hai để lệch. Ghi nhật ký kiểm toán mỗi lần xuất.
   */
  async xuatDanhSach(
    query: QueryPetitionsDto & CotXuatDto,
    dataScope: DataScope | null | undefined,
    res: Response,
    actor?: { userId: string; ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    const cot = chonCotXuat(KHAI_COT_XUAT_DON_THU, tachCotXuat(query.cot));
    const { where, ky } = await this.dungWhereDanhSach(query, dataScope);
    const orderBy = this.thuTuDanhSach(
      query.sortBy,
      (query.sortOrder ?? 'desc') as ListSortOrder,
    );
    const soDong = await xuatDanhSachExcel<DongDanhSachDonThu>({
      res,
      tenTep: `danh-sach-don-thu-${homNayVN()}.xlsx`,
      tenSheet: 'Đơn thư',
      tieuDe: TIEU_DE_XUAT_DON_THU,
      phuDe: phuDeKyXuat(
        ky,
        query.fromDate,
        query.toDate,
        nameOfPeriodDate(query.thongKeTruongNgay),
      ),
      cot,
      demTong: () => this.prisma.petition.count({ where }),
      layIdTheoThuTu: async (toiDa) =>
        (
          await this.prisma.petition.findMany({
            where,
            orderBy,
            select: { id: true },
            take: toiDa,
          })
        ).map((d) => d.id),
      layDong: async (ids) =>
        this.gonTruongKhoiTo(
          await this.prisma.petition.findMany({
            where: { id: { in: ids }, deletedAt: null },
            select: CHON_DONG_DANH_SACH_DON_THU,
          }),
        ),
    });
    if (actor) {
      await this.audit.log({
        userId: actor.userId,
        action: 'PETITION_EXPORTED',
        subject: 'Petition',
        metadata: { format: 'xlsx', kind: 'danh-sach', filters: query, soDong },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }
  }

  async exportWardPetitions(
    query: QueryPetitionsDto,
    dataScope: DataScope | null | undefined,
    res: Response,
    actor?: { userId: string; ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    if (actor) {
      await this.audit.log({
        userId: actor.userId,
        action: 'PETITION_EXPORTED',
        subject: 'Petition',
        metadata: { format: 'xlsx', kind: 'ward', filters: query },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }

    // Cùng bộ xuất với "Xuất Excel theo bộ lọc" (18/09/2026): cùng điều kiện, thứ tự và cột của màn;
    // trước đây lặp `getList` 200 dòng/lượt (đếm lại mỗi lượt) và dựng cả tệp trong bộ nhớ.
    const { where, ky } = await this.dungWhereDanhSach(query, dataScope);
    const orderBy = this.thuTuDanhSach(
      query.sortBy,
      (query.sortOrder ?? 'desc') as ListSortOrder,
    );
    await xuatDanhSachExcel<DongDanhSachDonThu>({
      res,
      tenTep: `DonThuPhuongXa_${homNayVN()}.xlsx`,
      tenSheet: 'Đơn thư theo phường xã',
      tieuDe: 'DANH SÁCH ĐƠN THƯ THEO PHƯỜNG/XÃ',
      phuDe: phuDeKyXuat(
        ky,
        query.fromDate,
        query.toDate,
        nameOfPeriodDate(query.thongKeTruongNgay),
      ),
      cot: KHAI_COT_XUAT_DON_THU_PHUONG,
      demTong: () => this.prisma.petition.count({ where }),
      layIdTheoThuTu: async (toiDa) =>
        (
          await this.prisma.petition.findMany({
            where,
            orderBy,
            select: { id: true },
            take: toiDa,
          })
        ).map((d) => d.id),
      layDong: async (ids) =>
        this.gonTruongKhoiTo(
          await this.prisma.petition.findMany({
            where: { id: { in: ids }, deletedAt: null },
            select: CHON_DONG_DANH_SACH_DON_THU,
          }),
        ),
      // Tệp phường có sẵn từ trước vẫn trả tệp (chỉ tiêu đề) khi không có đơn nào — giữ hành vi.
      choPhepRong: true,
    });
  }

  // ─────────────────────────────────────────────
  // EXPORT DUPLICATES (Đơn trùng lặp)
  // ─────────────────────────────────────────────
  /**
   * Xuất Excel ĐẦY ĐỦ: mọi trường đang đăng ký trên màn tạo/sửa Đơn thư (anh yêu cầu 22/09/2026).
   *
   * Cùng bộ lọc và thứ tự với nút xuất thường — chỉ khác BẢNG CỘT. Dùng `select` riêng
   * `COT_CAN_CHO_XUAT_DAY_DU` để truy vấn danh sách trên màn không phải gánh 39 cột nó không cần.
   *
   * TRẦN RIÊNG, thấp hơn hẳn trần chung: mỗi hồ sơ mang ~4.951 byte chữ (đo bản sao prod, đã bỏ
   * khối thô hệ cũ), nên trọn bảng 47.169 dòng là ~223 MB — không phải thứ đi qua một lượt gọi
   * HTTP. Nút này nằm trong bảng bộ lọc, nên ca dùng thật là MỘT KỲ báo cáo.
   */
  async xuatDayDu(
    query: QueryPetitionsDto,
    dataScope: DataScope | null | undefined,
    res: Response,
    actor?: { userId: string; ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    const { where, ky } = await this.dungWhereDanhSach(query, dataScope);
    const orderBy = this.thuTuDanhSach(
      query.sortBy,
      (query.sortOrder ?? 'desc') as ListSortOrder,
    );
    const chon = Object.fromEntries(
      COT_CAN_CHO_XUAT_DAY_DU.map((c) => [c, true]),
    ) as Record<string, boolean>;

    const soDong = await xuatDanhSachExcel<DongXuatDayDu>({
      res,
      tenTep: `don-thu-day-du-${homNayVN()}.xlsx`,
      tenSheet: 'Đơn thư (đầy đủ)',
      /*
        CÙNG tên văn bản với nút xuất thường — anh yêu cầu 23/09/2026.

        "Đầy đủ trường" là chuyện kỹ thuật của bảng cột, không phải tên văn bản. Tệp này in ra
        dưới quốc hiệu "CÔNG AN THÀNH PHỐ HỒ CHÍ MINH / PHÒNG CẢNH SÁT HÌNH SỰ - PC02" và gửi
        trong ngành; tên nó phải là tên nghiệp vụ. Hai lần xuất phân biệt nhau bằng TÊN TỆP
        (`danh-sach-don-thu-…` / `don-thu-day-du-…`), không phải bằng chữ kỹ thuật trên đầu
        văn bản.
      */
      tieuDe: TIEU_DE_XUAT_DON_THU,
      phuDe: phuDeKyXuat(
        ky,
        query.fromDate,
        query.toDate,
        nameOfPeriodDate(query.thongKeTruongNgay),
      ),
      cot: KHAI_COT_XUAT_DON_THU_DAY_DU,
      tran: TRAN_XUAT_DAY_DU,
      demTong: () => this.prisma.petition.count({ where }),
      layIdTheoThuTu: async (toiDa) =>
        (
          await this.prisma.petition.findMany({
            where,
            orderBy,
            select: { id: true },
            take: toiDa,
          })
        ).map((d) => d.id),
      layDong: (ids) =>
        this.prisma.petition.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select: chon,
        }) as unknown as Promise<DongXuatDayDu[]>,
    });

    if (actor) {
      await this.audit.log({
        userId: actor.userId,
        action: 'PETITION_EXPORTED',
        subject: 'Petition',
        metadata: { format: 'xlsx', kind: 'day-du', filters: query, soDong },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }
  }

  /**
   * Xuất nhóm đơn trùng — CÙNG nguồn với màn (`listDuplicates`), không dựng truy vấn gom riêng.
   *
   * Bản cũ gom trên cột NGUYÊN VĂN nên tách "Toà án"/"Tòa án" thành hai nhóm, không loại "nặc danh",
   * cắt ở 500 đơn và không in ra nhóm nào trùng theo giá trị gì.
   */
  async exportDuplicates(
    query: QueryDuplicatesDto,
    dataScope: DataScope | null | undefined,
    res: Response,
  ): Promise<void> {
    // MỘT lượt cho cả tệp:  lấy mọi nhóm,  lấy trọn đơn từng nhóm.
    // Gọi theo trang thì mỗi lượt tính lại toàn bộ phép gom (262 ms × ~150 lượt trên bản sao prod).
    const ketQua = await this.listDuplicates(query, dataScope, {
      tatCaNhom: true,
      soDonMoiNhom: null,
    });
    const nhom = ketQua.data;
    const tieuChi = ketQua.criteria;
    const COL_COUNT = 7;
    const HEADERS = [
      'STT',
      'Trùng theo',
      'Mã đơn',
      'Hồ sơ gốc',
      'Người gửi',
      'Ngày đề xuất',
      'Trạng thái',
    ];
    const WIDTHS = [6, 30, 16, 16, 24, 14, 20];

    const ky = this.timKiem.kyApDung(
      await this.settings.getKyThongKe({ truong: query.thongKeTruongNgay }),
      query.tk,
    );
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Đơn trùng lặp');
    BcaExcelHelper.addHeader(
      sheet,
      COL_COUNT,
      `DANH SÁCH ĐƠN TRÙNG THEO ${NHAN_TIEU_CHI_TRUNG[tieuChi].toUpperCase()}`,
      phuDeKyXuat(ky, query.fromDate, query.toDate, 'Ngày đề xuất'),
    );
    BcaExcelHelper.addColumnHeaders(sheet.getRow(7), HEADERS, WIDTHS);

    let dong = 0;
    for (const n of nhom) {
      for (const d of n.dons) {
        const row = sheet.addRow([
          ++dong,
          n.giaTri,
          maHoSoNgan(d.stt),
          maHoSoNgan(n.goc?.stt ?? null),
          d.senderName ?? '',
          d.ngayDeXuat
            ? d.ngayDeXuat.toLocaleDateString('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
              })
            : '',
          PETITION_STATUS_LABEL[d.status] ?? d.status,
        ]);
        BcaExcelHelper.styleDataRow(row, dong % 2 === 0, COL_COUNT);
      }
    }

    BcaExcelHelper.addFooter(
      sheet,
      (sheet.lastRow?.number ?? 7) + 2,
      COL_COUNT,
    );
    BcaExcelHelper.setPrintSetup(sheet);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="DonTrungLap_${homNayVN()}.xlsx"`,
    );
    try {
      await workbook.xlsx.write(res);
    } catch (err) {
      this.logger.error('ExcelJS write failed for duplicate export', err);
      if (!res.headersSent) res.status(500).json({ error: 'Export failed' });
      else res.destroy();
    }
  }

  // ─────────────────────────────────────────────
  // EXPORT TO WORD
  // ─────────────────────────────────────────────
  async exportToWord(
    id: string,
    dataScope: DataScope | null | undefined,
    res: Response,
  ): Promise<void> {
    const result = await this.getById(id, dataScope);
    const petition = result.data as {
      id: string;
      stt?: string | null;
      receivedDate?: Date | null;
      senderName?: string | null;
      senderAddress?: string | null;
      petitionType?: string | null;
      summary?: string | null;
      status?: string | null;
      assignedTo?: {
        firstName?: string | null;
        lastName?: string | null;
      } | null;
    };

    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              text: 'PHÒNG CẢNH SÁT HÌNH SỰ — PC02',
              heading: HeadingLevel.HEADING_1,
            }),
            new Paragraph({
              text: 'HỒ SƠ CHI TIẾT ĐƠN THƯ',
              heading: HeadingLevel.HEADING_2,
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Số đơn: ', bold: true }),
                new TextRun(petition.stt ?? ''),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Ngày tiếp nhận: ', bold: true }),
                new TextRun(
                  petition.receivedDate
                    ? new Date(petition.receivedDate).toLocaleDateString(
                        'vi-VN',
                      )
                    : '',
                ),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Người gửi: ', bold: true }),
                new TextRun(petition.senderName ?? ''),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Địa chỉ: ', bold: true }),
                new TextRun(petition.senderAddress ?? ''),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Phân loại: ', bold: true }),
                new TextRun(petition.petitionType ?? ''),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Nội dung: ', bold: true }),
                new TextRun(petition.summary ?? ''),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Trạng thái: ', bold: true }),
                new TextRun(petition.status ?? ''),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Cán bộ phụ trách: ', bold: true }),
                new TextRun(
                  petition.assignedTo
                    ? `${petition.assignedTo.firstName ?? ''} ${petition.assignedTo.lastName ?? ''}`.trim()
                    : '',
                ),
              ],
            }),
          ],
        },
      ],
    });

    const buffer = await Packer.toBuffer(doc);
    const filename = `DonThu_${(petition.stt ?? id).replace(/\//g, '_')}.docx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  /**
   * Loader trung lập (public) cho xuất chứng từ ĐỘNG (codex P1#3 — tránh DynamicExportService phụ
   * thuộc method private gây module cycle). Controller load petition + include (enteredBy, assignedTeam
   * members leader) khớp catalog DON_THU, rồi truyền record sang DynamicExportService (generic).
   */
  async loadPetitionForExport(
    id: string,
    dataScope: DataScope | null | undefined,
  ) {
    await this.getById(id, dataScope);
    const petition = await this.prisma.petition.findFirst({
      where: { id, deletedAt: null },
      include: {
        enteredBy: { select: CHON_CAN_BO_IN },
        // Cán bộ đề xuất được CHỌN trên form — ưu tiên hơn người in khi render.
        canBoDeXuat: { select: CHON_CAN_BO_IN },
        assignedTeam: {
          select: {
            id: true,
            code: true,
            name: true,
            members: {
              where: { isLeader: true },
              select: {
                // PHẢI select isLeader: resolver `tenPhoDoiTruong` dùng
                // members.find(m => m.isLeader); thiếu cờ này thì find() luôn
                // undefined → tên Phó đội trưởng in ra RỖNG.
                isLeader: true,
                user: {
                  select: { firstName: true, lastName: true, rank: true },
                },
              },
            },
          },
        },
      },
    });
    if (!petition) {
      throw new NotFoundException(`Đơn thư không tồn tại (id: ${id})`);
    }
    return petition;
  }

  // ─────────────────────────────────────────────
  // RESTORE (v0.32.0.0) — khôi phục soft-deleted Petition (ADMIN only)
  // ─────────────────────────────────────────────
  async restore(
    id: string,
    reason: string,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ) {
    const existing = await this.prisma.petition.findFirst({
      where: { id, deletedAt: { not: null } },
    });
    if (!existing) {
      throw new NotFoundException(
        `Đơn thư không tồn tại hoặc chưa bị xóa (id: ${id})`,
      );
    }

    const hoursAfterDeletion =
      (Date.now() - existing.deletedAt!.getTime()) / 3_600_000;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.petition.update({
          where: { id, deletedAt: { not: null } },
          data: { deletedAt: null },
        });
        await this.audit.log(
          {
            userId: actorId,
            action: 'PETITION_RESTORED',
            subject: 'Petition',
            subjectId: id,
            metadata: {
              stt: existing.stt,
              senderName: existing.senderName,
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
          'Đơn thư đã được khôi phục bởi quản trị viên khác. Tải lại danh sách.',
        );
      }
      throw err;
    }

    return { success: true, message: 'Khôi phục đơn thư thành công' };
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

    const where: Prisma.PetitionWhereInput = { deletedAt: { not: null } };
    // CÙNG helper với danh sách chính: `search` cũ → thẻ "*", `tk` → thẻ theo cột (màn Khôi phục), khoá
    // lạ 400. Hồ sơ đã xoá vẫn có cột bóng do trigger giữ.
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.timKiem.dieuKien({ search: query.search, tk: query.tk }),
    );

    const [data, total] = await Promise.all([
      this.prisma.petition.findMany({
        where,
        orderBy: { deletedAt: 'desc' },
        skip: offset,
        take: limit,
        include: {
          enteredBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
      }),
      this.prisma.petition.count({ where }),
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
          WHERE action = 'PETITION_DELETED' AND "subjectId" = ANY(${ids})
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

  // ─────────────────────────────────────────────
  // GET STATS — PR2/T2
  // Mirror PR1 Cases + PR2/T1 Incidents pattern:
  // - Takes QueryPetitionsStatsDto (status/limit/offset/sortBy/sortOrder omitted)
  // - Returns { total, byStatus } exhaustive (every PetitionStatus key present)
  // - Total derived from groupResults loop (snapshot consistent)
  // - Strips status filter (counts BY status, not filtered by it)
  // ─────────────────────────────────────────────
  async getStats(query: QueryPetitionsStatsDto, dataScope?: DataScope | null) {
    // Thẻ thống kê phải đếm CÙNG tập hồ sơ mà danh sách hiện — CÙNG hàm với getList và xuất Excel,
    // chỉ bỏ điều kiện trạng thái để các chip vẫn đếm mọi trạng thái.
    const { where, ky: kyThongKe } = await this.dungWhereDanhSach(
      query,
      dataScope,
      { boTrangThai: true },
    );

    const byStatus: Record<PetitionStatus, number> = Object.values(
      PetitionStatus,
    ).reduce(
      (acc, status) => {
        acc[status] = 0;
        return acc;
      },
      {} as Record<PetitionStatus, number>,
    );

    const groupResults = await this.prisma.petition.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    });

    let total = 0;
    for (const row of groupResults) {
      byStatus[row.status] = row._count._all;
      total += row._count._all;
    }

    // byGroup sinh từ CÙNG `where` với danh sách → số trên thẻ khớp số dòng theo thiết kế.
    // Nhờ vậy frontend không cần biết nhóm gồm những trạng thái nào (chống trùng lặp).
    return {
      total,
      byStatus,
      byGroup: countByGroup(PETITION_STATUS_GROUPS, byStatus),
      ky: kyThongKe,
    };
  }

  // ── Nhóm V — Search nghi phạm theo tên/CCCD ────────────────────────────────
  async suspectSearch(
    q: string,
    dataScope?: DataScope | null,
  ): Promise<
    Array<{
      name: string;
      idNumber: string;
      crimes: string[];
      sources: Array<{ type: string; stt: string }>;
    }>
  > {
    if (!q?.trim()) return [];

    // Thoát `%`/`_` (Prisma `contains` không tự thoát — `?q=%` từng khớp mọi đơn) và áp phạm vi
    // dữ liệu như mọi đường đọc Đơn thư: kết quả có số giấy tờ và tội danh.
    const chua = { contains: thoatLike(q), mode: 'insensitive' as const };
    const where: Prisma.PetitionWhereInput = {
      deletedAt: null,
      OR: [{ senderName: chua }, { senderIdNumber: chua }],
    };
    const phamVi = buildPetitionScopeFilter(dataScope);
    if (phamVi)
      noiVaoWhere(where as Record<string, unknown>, [phamVi as Prisma.PetitionWhereInput]);

    const petitions = await this.prisma.petition.findMany({
      where,
      select: {
        id: true,
        stt: true,
        senderName: true,
        senderIdNumber: true,
        toiDanhBanDau: true,
      },
      take: 20,
      orderBy: { receivedDate: 'desc' },
    });

    const byKey = new Map<
      string,
      {
        name: string;
        idNumber: string;
        crimes: string[];
        sources: Array<{ type: string; stt: string }>;
      }
    >();
    for (const p of petitions) {
      const key = p.senderIdNumber?.trim() || p.senderName;
      if (!byKey.has(key)) {
        byKey.set(key, {
          name: p.senderName,
          idNumber: p.senderIdNumber ?? '',
          crimes: [],
          sources: [],
        });
      }
      const entry = byKey.get(key)!;
      if (p.toiDanhBanDau?.trim() && !entry.crimes.includes(p.toiDanhBanDau)) {
        entry.crimes.push(p.toiDanhBanDau);
      }
      entry.sources.push({ type: 'petition', stt: p.stt });
    }

    return Array.from(byKey.values());
  }

  // ── Nhóm V — Search trùng đơn theo tên/STT/nội dung ───────────────────────
  async findDuplicateCandidates(
    input: { name?: string; idNumber?: string; phone?: string },
    excludeId?: string,
    dataScope?: DataScope | null,
  ) {
    const name = boDauTimKiem(input.name ?? '').trim();
    const idNumber = (input.idNumber ?? '').replace(/[^0-9A-Za-z]/g, '');
    const phone = (input.phone ?? '').replace(/\D/g, '');
    const exactSignals: Prisma.PetitionWhereInput[] = [];
    if (idNumber.length >= 9) exactSignals.push({ senderIdNumber: idNumber });
    if (phone.length >= 8) exactSignals.push({ senderPhoneChuan: { endsWith: phone.slice(-8) } });
    const nameSignal: Prisma.PetitionWhereInput[] = name.length >= 4
      ? [{ senderNameBd: { contains: thoatLike(name) } }]
      : [];
    if (exactSignals.length === 0 && nameSignal.length === 0) return [];

    const scope = buildPetitionScopeFilter(dataScope);
    const scopedWhere = (signals: Prisma.PetitionWhereInput[]): Prisma.PetitionWhereInput => {
      const where: Prisma.PetitionWhereInput = {
        deletedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        OR: signals,
      };
      if (scope) noiVaoWhere(where as Record<string, unknown>, [scope as Prisma.PetitionWhereInput]);
      return where;
    };
    const select = {
      id: true, stt: true, senderName: true, senderIdNumber: true,
      senderPhone: true, receivedDate: true, summary: true,
    } satisfies Prisma.PetitionSelect;
    const [exactRows, nameRows] = await Promise.all([
      exactSignals.length
        ? this.prisma.petition.findMany({ where: scopedWhere(exactSignals), select, take: 200, orderBy: { updatedAt: 'desc' } })
        : Promise.resolve([]),
      nameSignal.length
        ? this.prisma.petition.findMany({ where: scopedWhere(nameSignal), select, take: 50, orderBy: { updatedAt: 'desc' } })
        : Promise.resolve([]),
    ]);
    const rows = [...new Map([...exactRows, ...nameRows].map((row) => [row.id, row])).values()];
    return rows.map((row) => {
      const reasons: string[] = [];
      const sameName = name.length >= 4 && boDauTimKiem(row.senderName).trim() === name;
      const sameId = idNumber.length >= 9 && row.senderIdNumber?.replace(/[^0-9A-Za-z]/g, '') === idNumber;
      const samePhone = phone.length >= 8 && (row.senderPhone ?? '').replace(/\D/g, '').endsWith(phone.slice(-8));
      if (sameName) reasons.push('NAME_MATCH');
      if (sameId) reasons.push('ID_NUMBER_MATCH');
      if (samePhone) reasons.push('PHONE_MATCH');
      return {
        id: row.id,
        stt: row.stt,
        name: row.senderName,
        receivedDate: row.receivedDate.toISOString().slice(0, 10),
        summary: row.summary,
        confidence: sameId || (samePhone && sameName) ? 'HIGH' as const : 'MEDIUM' as const,
        reasons: reasons.length ? reasons : ['NAME_SIMILAR'],
      };
    }).sort((a, b) => Number(b.confidence === 'HIGH') - Number(a.confidence === 'HIGH'));
  }

  async duplicateSearch(
    q: string,
    excludeId?: string,
    dataScope?: DataScope | null,
  ): Promise<
    Array<{
      id: string;
      stt: string;
      senderName: string;
      receivedDate: Date;
      summary: string | null;
    }>
  > {
    if (!q?.trim()) return [];

    // GIỮ ĐÚNG ba cột cũ: đưa qua thẻ "tất cả các cột" sẽ mở rộng thứ dò được sang nội dung đơn và
    // đối tượng bị tố. Thoát `%`/`_` (Prisma `contains` không tự thoát) và áp phạm vi dữ liệu như
    // mọi đường đọc Đơn thư — trước 15/09/2026 tham số phạm vi bị bỏ qua.
    const chua = { contains: thoatLike(q), mode: 'insensitive' as const };
    const where: Prisma.PetitionWhereInput = {
      deletedAt: null,
      OR: [{ senderName: chua }, { stt: chua }, { summary: chua }],
    };
    const phamVi = buildPetitionScopeFilter(dataScope);
    if (phamVi)
      noiVaoWhere(where as Record<string, unknown>, [phamVi as Prisma.PetitionWhereInput]);

    if (excludeId) {
      where.id = { not: excludeId };
    }

    return this.prisma.petition.findMany({
      where,
      select: {
        id: true,
        stt: true,
        senderName: true,
        receivedDate: true,
        summary: true,
      },
      take: 20,
      orderBy: { receivedDate: 'desc' },
    });
  }

  /**
   * Gợi ý tên người gửi theo dữ liệu đã có, xếp theo TẦN SUẤT.
   *
   * Anh yêu cầu 22/09/2026: ô "Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại" cho tra lại dữ
   * liệu cũ trong khi gõ. Đo bản sao prod 47.169 đơn thư: 25.818 cách viết tên khác nhau, gõ
   * `tran` ra 3.517 tên. Xếp theo tần suất vừa đưa thứ hữu ích lên trước, vừa kéo dữ liệu về
   * MỘT cách viết thay vì đẻ biến thể thứ 25.819.
   *
   * Dò qua cột bóng `senderNameBd` (đã bỏ dấu, có chỉ mục GIN trigram, nạp đủ 47.169/47.169)
   * nên gõ không dấu vẫn ra tên có dấu.
   *
   * PHẠM VI DỮ LIỆU LÀ BẮT BUỘC, không phải tuỳ chọn: thiếu nó thì cán bộ tổ B gõ vài chữ cái
   * là đọc được tên người tố giác của tổ A mà không cần mở hồ sơ nào. Đường `duplicateSearch`
   * từng bỏ qua tham số phạm vi đúng kiểu ấy cho tới 15/09/2026.
   *
   * KHÔNG ép chọn ở phía giao diện: đây là ô chữ tự do, và dữ liệu thật có cả cụm dài như
   * "Trần Thị Châu Giang (đại diện theo uỷ quyền Công ty TNHH MTV AG Việt Nam)".
   */
  async goiYTenNguoiGui(
    q: string,
    dataScope?: DataScope | null,
  ): Promise<Array<{ ten: string; soLan: number }>> {
    const chu = boDauTimKiem(q ?? '').trim();
    /*
      Dưới hai ký tự thì không hỏi máy chủ.

      Một ký tự khớp gần như toàn bảng: không giúp được cán bộ (10 tên lấy ra từ 40.000 tên
      khớp là 10 tên ngẫu nhiên), mà lại biến ô nhập thành công cụ dò tên — gõ lần lượt 26 chữ
      cái là quét sạch danh sách tên trong phạm vi mình đọc được.
    */
    if (chu.length < GOI_Y_TEN_TOI_THIEU) return [];

    const where: Prisma.PetitionWhereInput = {
      deletedAt: null,
      /*
        THOÁT ký tự đại diện. `contains` của Prisma dịch thẳng sang `LIKE %...%` và KHÔNG tự
        thoát: gõ `%` là khớp mọi dòng có cột bóng khác NULL, tức toàn bộ phạm vi đọc được.
        Cùng hàm `duplicateSearch` đang dùng.
      */
      senderNameBd: { contains: thoatLike(chu) },
    };
    const phamVi = buildPetitionScopeFilter(dataScope);
    if (phamVi)
      noiVaoWhere(where as Record<string, unknown>, [
        phamVi as Prisma.PetitionWhereInput,
      ]);

    const nhom = await (
      this.prisma.petition.groupBy as never as (
        a: unknown,
      ) => Promise<Array<Record<string, unknown>>>
    )({
      by: ['senderName'],
      where,
      _count: { _all: true },
    });

    return nhom
      .map((g) => ({
        ten: typeof g.senderName === 'string' ? g.senderName : '',
        soLan: Number((g._count as { _all?: number } | undefined)?._all ?? 0),
      }))
      .filter((g) => g.ten.trim() !== '')
      .sort((a, b) => b.soLan - a.soLan || a.ten.localeCompare(b.ten, 'vi'))
      .slice(0, GOI_Y_TEN_TOI_DA);
  }

  /**
   * Gợi ý TỪNG ĐƠN theo tên người gửi, kèm Tóm tắt nội dung (anh yêu cầu 08/10/2026).
   *
   * Endpoint cũ `goiYTenNguoiGui` chỉ trả {ten, soLan}: cán bộ thấy "Trần Thị A — 29 đơn" mà không biết đó là
   * Trần Thị A nào. Nay mỗi tên kèm tối đa 3 đơn mới nhất (STT, ngày tiếp nhận, trạng thái, tóm tắt) để nhận ra
   * đúng người hoặc đúng việc đã gửi trước đó.
   *
   * Hai bước, cả hai ÁP PHẠM VI DỮ LIỆU:
   *  1. Nhóm theo tên, SẮP THEO TẦN SUẤT VÀ CẮT 10 TÊN NGAY TRONG CƠ SỞ DỮ LIỆU. Bản cũ lấy mọi nhóm rồi sắp
   *     trong bộ nhớ (gõ `tran` ra 3.517 nhóm); nay chỉ 10 nhóm quay về.
   *  2. Mỗi tên lấy 3 đơn mới nhất qua chỉ mục `senderName`, chạy song song.
   *
   * Phạm vi ở bước 2 là bắt buộc, không phải thừa: hai đơn cùng một tên có thể nằm ở hai tổ, nên lọc ở bước 1
   * mà quên bước 2 thì NỘI DUNG tố giác của tổ khác vẫn lọt ra cùng cái tên đã lọc.
   */
  async goiYDonTheoTen(
    q: string,
    dataScope?: DataScope | null,
  ): Promise<
    Array<{
      id: string;
      stt: string;
      ten: string;
      ngayTiepNhan: string;
      tomTat: string | null;
      trangThai: string;
      soDonCungTen: number;
    }>
  > {
    const chu = boDauTimKiem(q ?? '').trim();
    if (chu.length < GOI_Y_TEN_TOI_THIEU || chu.length > GOI_Y_DON_TOI_DA_KY_TU_GO) return [];

    const where: Prisma.PetitionWhereInput = {
      deletedAt: null,
      // Thoát `%` `_` (Prisma `contains` không tự thoát) — xem `goiYTenNguoiGui`.
      senderNameBd: { contains: thoatLike(chu) },
    };
    const phamVi = buildPetitionScopeFilter(dataScope);
    if (phamVi) noiVaoWhere(where as Record<string, unknown>, [phamVi as Prisma.PetitionWhereInput]);

    const nhom = await (
      this.prisma.petition.groupBy as never as (a: unknown) => Promise<Array<Record<string, unknown>>>
    )({
      by: ['senderName'],
      where,
      _count: { _all: true },
      orderBy: [{ _count: { senderName: 'desc' } }, { senderName: 'asc' }],
      take: GOI_Y_TEN_TOI_DA,
    });

    const cacTen = nhom
      .map((g) => ({
        ten: typeof g.senderName === 'string' ? g.senderName : '',
        soDon: Number((g._count as { _all?: number } | undefined)?._all ?? 0),
      }))
      .filter((g) => g.ten.trim() !== '');

    const theoTen = await Promise.all(
      cacTen.map(async (g) => {
        const dieuKien: Prisma.PetitionWhereInput = { deletedAt: null, senderName: g.ten };
        if (phamVi) noiVaoWhere(dieuKien as Record<string, unknown>, [phamVi as Prisma.PetitionWhereInput]);
        const dong = await this.prisma.petition.findMany({
          where: dieuKien,
          select: {
            id: true,
            stt: true,
            senderName: true,
            receivedDate: true,
            detailContent: true,
            status: true,
          },
          orderBy: { receivedDate: 'desc' },
          take: GOI_Y_DON_MOI_TEN,
        });
        return { g, dong };
      }),
    );

    const ra: Array<{
      id: string;
      stt: string;
      ten: string;
      ngayTiepNhan: string;
      tomTat: string | null;
      trangThai: string;
      soDonCungTen: number;
    }> = [];
    for (const { g, dong } of theoTen) {
      for (const d of dong) {
        if (ra.length >= GOI_Y_DON_TOI_DA_HANG) return ra;
        const noiDung = (d.detailContent ?? '').trim();
        ra.push({
          id: d.id,
          stt: d.stt,
          ten: d.senderName,
          // Mốc thời gian ĐẦY ĐỦ, không cắt thành ngày: cắt là bỏ múi giờ và ngày lưu 00:00 giờ VN thành hôm trước.
          ngayTiepNhan: d.receivedDate.toISOString(),
          tomTat:
            noiDung === ''
              ? null
              : noiDung.length > GOI_Y_DON_TOI_DA_TOM_TAT
                ? `${noiDung.slice(0, GOI_Y_DON_TOI_DA_TOM_TAT)}…`
                : noiDung,
          trangThai: String(d.status),
          soDonCungTen: g.soDon,
        });
      }
    }
    return ra;
  }

  // ── Nhóm I: PetitionAssignment CRUD ─────────────────────────────────────────

  async addAssignment(
    petitionId: string,
    userId: string,
    role: 'LEAD' | 'SUPPORT',
    actorId: string,
    dataScope?: DataScope | null,
  ) {
    return orConflict(CHANGED_BY_ANOTHER, () =>
      this.prisma.$transaction(async (tx) => {
        await this.lockAssignable(tx, petitionId, actorId, dataScope);

      const existing = await tx.petitionAssignment.findUnique({
        where: { petitionId_userId: { petitionId, userId } },
      });
      if (existing)
        throw new ConflictException(`Cán bộ đã được phân công cho đơn thư này`);

      return tx.petitionAssignment
        .create({
          data: { petitionId, userId, role, assignedById: actorId },
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                username: true,
              },
            },
            assignedBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                username: true,
              },
            },
          },
        })
        .catch((err: any) => {
          if (err?.code === 'P2002')
            throw new ConflictException(
              `Cán bộ đã được phân công cho đơn thư này`,
            );
          if (err?.code === 'P2003')
            throw new NotFoundException(
              `Cán bộ không tồn tại (userId: ${userId})`,
            );
          throw err;
        });
      }),
    );
  }

  async removeAssignment(
    petitionId: string,
    userId: string,
    actorId: string,
    dataScope?: DataScope | null,
  ) {
    return orConflict(CHANGED_BY_ANOTHER, () =>
      this.prisma.$transaction(async (tx) => {
        await this.lockAssignable(tx, petitionId, actorId, dataScope);

      const existing = await tx.petitionAssignment.findUnique({
        where: { petitionId_userId: { petitionId, userId } },
      });
      if (!existing)
        throw new NotFoundException(
          `Cán bộ chưa được phân công cho đơn thư này`,
        );

      await tx.petitionAssignment.delete({
        where: { petitionId_userId: { petitionId, userId } },
      });
      return { success: true };
      }),
    );
  }

  async listAssignments(petitionId: string, dataScope?: DataScope | null) {
    const petition = await this.prisma.petition.findFirst({
      where: { id: petitionId, deletedAt: null },
    });
    if (!petition)
      throw new NotFoundException(`Đơn thư không tồn tại (id: ${petitionId})`);
    this.checkRecordInScope(petition, dataScope);

    return this.prisma.petitionAssignment.findMany({
      where: { petitionId },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            username: true,
          },
        },
        assignedBy: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
      orderBy: { assignedAt: 'asc' },
    });
  }
}
