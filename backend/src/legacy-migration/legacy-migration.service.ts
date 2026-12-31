import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { laKetThuc } from '../common/trang-thai/trang-thai-ket-thuc';
import {
  decomposeLegacyRecord,
  legacyKey,
  type LegacyRecord,
} from './legacy-mapper';
import { buildMigrationReport, type MigrationReport } from './migration-report';
import { HuongXuLyDon, PetitionStatus, Prisma } from '@prisma/client';
import {
  huongTheoTrangThai,
  huongTheoNoiDungDonVi,
} from '../petitions/huong-xu-ly.rule';
import { assertCasePreservation } from '../cases/evidence-governance/case-preservation';
import {
  TRUY_VAN_DANH_MUC_LOAI_THONG_TIN,
  lapChiMucLoaiThongTin,
  traLoaiTheoKhoa,
  type ChiMucLoaiThongTin,
} from '../petitions/loai-thong-tin.rule';
import { khoaLoaiThongTin } from '../common/utils/khoa-loai-thong-tin.util';
import { assignableTeam, unitOfPerson } from '../petitions/author-unit';
import {
  PROCESSING_UNIT_WHERE,
  resolveProcessingTeam,
  unitsAfterProcessingChange,
} from '../petitions/processing-unit';
import {
  isBlankResult,
  PetitionResultService,
  sameResult,
  withoutPetitionResult,
} from '../petitions/results/petition-result.service';
import { takeWriteLocks } from '../petitions/write-locks';

// Provenance import (Case/Incident có cột; Petition KHÔNG có → không set). actorId = người chạy di trú.
const IMPORTED = (actorId: string) => ({
  importedFrom: 'legacy-db',
  importedAt: new Date(),
  importedById: actorId,
});

/**
 * Đổi khoá ngoại dạng số sang dạng `connect` cho Vụ việc/Vụ án.
 *
 * Khi trong cùng một lệnh có BẤT KỲ trường quan hệ nào (ví dụ `linkedPetition: {connect}`),
 * Prisma chuyển sang kiểu đầu vào nghiêm ngặt và TỪ CHỐI mọi khoá ngoại dạng số còn lại
 * ("Unknown argument `createdById`"). Trộn hai kiểu là hỏng — nên quy về một kiểu.
 * Giá trị rỗng thì bỏ hẳn: gán `connect` với id rỗng sẽ ném lỗi khoá ngoại.
 */
const FK_RELATIONS: Record<string, string> = {
  createdById: 'createdBy',
  // Vụ việc (18/09/2026) — cùng bẫy với `crimeChinhId` bên dưới: thiếu dòng này là cả bản ghi hỏng.
  canBoNhapId: 'canBoNhap',
  investigatorId: 'investigator',
  assignedTeamId: 'assignedTeam',
  importedById: 'importedBy',
  // Tội danh chính của Vụ việc (thêm 27/08/2026). `resolveCrime` đặt khoá ngoại vô hướng, còn
  // lệnh ghi Vụ việc là kiểu nghiêm ngặt — thiếu dòng này là Prisma ném "Unknown argument
  // `crimeChinhId`" và HỎNG CẢ bản ghi, đúng cái bẫy đã làm hỏng 4.915 đơn thư hôm 25/08.
  crimeChinhId: 'crimeChinh',
};

function toRelationConnect(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  for (const [scalar, relation] of Object.entries(FK_RELATIONS)) {
    if (!(scalar in out)) continue;
    const id = out[scalar];
    delete out[scalar];
    if (typeof id === 'string' && id.trim())
      out[relation] = { connect: { id } };
  }
  return out;
}

/** Marks the audit lines this import writes, so that a later run does not take them for a person's choice. WIRE FORMAT. */
const IMPORT_SOURCE = 'IMPORT';

export interface CommitResult {
  created: {
    petitions: number;
    incidents: number;
    cases: number;
    guidance: number;
    exchanges: number;
    proposals: number;
    lawyers: number;
  };
  skipped: number;
  errors: { legacyId: string; message: string }[];
  report: MigrationReport;
}

/**
 * Chay lai di tru khong duoc de len chu can bo da go.
 *
 * Nhanh cap nhat ghi de toan bo cot da anh xa. Voi phan lon cot thi day la chu dinh: chay lai
 * de sua mot lan nap sai. Nhung O NOI DUNG thi khac — do la o can bo sua nhieu nhat, va sua
 * xong ma chay lai di tru thi chu bien mat, khong dau vet.
 *
 * Chi giu khi o dich DA CO CHU. O trong van duoc dien binh thuong.
 *
 * NO KY THUAT da khai: nhanh cap nhat van de len ~50 cot khac theo dung kieu nay. Sua tron ven
 * la viec cua mot dot rieng — o day chi chan dung cho o vua duoc noi day.
 */
const O_KHONG_DE_KHI_DA_CO = [
  'detailContent',
  'summary',
  'receiveDate',
  // Vụ việc (18/09/2026): người cán bộ chọn ở ô "Cán bộ nhập" thắng người thêm của hệ cũ.
  'canBoNhapId',
] as const;

/** Ô đã có giá trị thật chưa — chữ có nội dung, hoặc một mốc ngày hợp lệ. */
function daCoGiaTri(v: unknown): boolean {
  if (typeof v === 'string') return v.trim() !== '';
  if (v instanceof Date) return !Number.isNaN(v.getTime());
  return false;
}

export function giuChuCanBoDaGo(
  data: Record<string, unknown>,
  danCo: Record<string, unknown>,
): void {
  for (const o of O_KHONG_DE_KHI_DA_CO) {
    if (daCoGiaTri(danCo[o])) delete data[o];
  }
}

/**
 * Đơn thư nạp từ hệ cũ phải mang hướng xử lý.
 *
 * Bộ ánh xạ không có cột này (hệ cũ không có), nên thiếu bước này thì hồ sơ vào hệ mới với
 * hướng TRỐNG — đợt nạp 11/09/2026 đưa vào 434 đơn thư như thế. Cập nhật thì CHỈ điền khi đang
 * trống: hướng cán bộ đã chọn trên hệ mới không bị bộ nạp đè.
 *
 * Hai nguồn, theo thứ tự:
 *  1. TRẠNG THÁI nói rõ hướng (đã chuyển đơn vị / đã trả / đã lưu) — đó là kết quả đợt suy trạng
 *     thái đã duyệt, câu chữ không được đè lên.
 *  2. Trạng thái không nói gì (mới tiếp nhận…) → đọc CÂU trong ô đơn vị. Hệ cũ không có ô hướng:
 *     trả đơn / lưu đơn thì cán bộ gõ luôn câu vào ô đơn vị. Bỏ bước này, hồ sơ 2026-11725
 *     ("Lưu đơn; Hướng dẫn khởi kiện tại TAND") thành Giao đơn và in sai câu đề xuất.
 */
/**
 * Chuẩn hoá ô "Loại thông tin" của đơn thư nạp từ hệ cũ theo danh mục `LOAI_THONG_TIN`.
 *
 * Hệ cũ không có danh mục — cán bộ gõ tay ("tố giác (02 đơn)", "Khiếu nại (QĐ tố tụng)"). Không
 * chuẩn hoá thì mỗi lần cập nhật từ hệ cũ lại đổ chữ lộn xộn vào đúng chỗ vừa dọn, và đơn mới nạp
 * mang nhóm hạn TRỐNG.
 *
 * Nhóm hạn đã có (cán bộ chọn, đồng bộ từ Vụ án, CLI đã gán) chỉ được thay khi hệ cũ ĐỔI loại —
 * cùng luật với form sửa đơn. Chỉ xét "đã có hay chưa" thì sau CLI mọi hồ sơ đều "đã có", và loại
 * đổi ở hệ cũ để lại nhóm hạn của loại cũ vĩnh viễn.
 */
export function chuanHoaLoaiThongTinKhiNap(
  data: Record<string, unknown>,
  danCo: { loaiThongTin?: unknown; petitionType?: unknown } | null,
  chiMuc: ChiMucLoaiThongTin,
): void {
  const giaTri = data.loaiThongTin as string | null | undefined;
  const khoa = khoaLoaiThongTin(giaTri);
  if (!khoa) return;
  const loai = traLoaiTheoKhoa(khoa, giaTri as string, chiMuc);
  data.loaiThongTin = loai.ten;
  const khoaDanCo = khoaLoaiThongTin(
    danCo?.loaiThongTin as string | null | undefined,
  );
  if (danCo?.petitionType && khoa === khoaDanCo) return;
  data.petitionType = loai.nhomHan;
}

export function ganHuongXuLyKhiTrong(
  data: Record<string, unknown>,
  danCo: {
    huongXuLy?: unknown;
    status?: unknown;
    donViGiaiQuyet?: unknown;
  } | null,
): void {
  if (danCo?.huongXuLy) return;
  const trangThai = (data.status ??
    danCo?.status ??
    PetitionStatus.MOI_TIEP_NHAN) as string;
  const theoTrangThai = huongTheoTrangThai(trangThai);
  if (theoTrangThai !== HuongXuLyDon.GIAO_DON) {
    data.huongXuLy = theoTrangThai;
    return;
  }
  const donVi = (data.donViGiaiQuyet ?? danCo?.donViGiaiQuyet) as
    | string
    | null
    | undefined;
  data.huongXuLy = huongTheoNoiDungDonVi(donVi) ?? theoTrangThai;
}

@Injectable()
export class LegacyMigrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly injectedResults?: PetitionResultService,
  ) {}

  /** The one writer of a petition's result. Built here for the command-line tools, which build this service by hand. */
  private get results(): PetitionResultService {
    return (
      this.injectedResults ?? new PetitionResultService(this.prisma, this.audit)
    );
  }

  // Dry-run: KHÔNG mutate DB. Trả báo cáo đối soát.
  dryRun(records: LegacyRecord[]): MigrationReport {
    return buildMigrationReport(records);
  }

  // Resolve crimeChinhLegacyValue → crimeChinhId qua master Crime (theo legacyValue).
  // tx phải được truyền từ $transaction để đảm bảo đọc trong cùng boundary.
  private async resolveCrime(
    tx: any,
    data: Record<string, unknown>,
    target: 'petition' | 'case' | 'incident' = 'petition',
  ): Promise<void> {
    const lv = data.crimeChinhLegacyValue as number | undefined;
    delete data.crimeChinhLegacyValue;
    // Cả ba thực thể nay đều có cột `crimeChinhId` (FK master Crime) → resolve chung.
    if (lv === undefined) return;
    const crime = await tx.crime.findFirst({ where: { legacyValue: lv } });
    if (!crime) return;
    // Hai payload chốt HAI kiểu Prisma khác nhau, nên cách nối tội danh cũng phải khác —
    // và mỗi kiểu TỪ CHỐI dạng của kiểu kia:
    //   • Vụ án dùng `connect` cho createdBy/investigator/linkedPetition → kiểu "checked",
    //     từ chối khoá ngoại vô hướng ("Unknown argument `crimeChinhId`").
    //   • Đơn thư dùng khoá ngoại vô hướng → kiểu "unchecked", từ chối quan hệ `crimeChinh`.
    // Đo trên dữ liệu thật 25/08: dùng chung một dạng làm hỏng 4.915 đơn thư; đây là lượt
    // CẬP NHẬT nên hỏng nghĩa là sửa đổi ở hệ cũ không sang được hệ mới.
    if (target === 'case') data.crimeChinh = { connect: { id: crime.id } };
    else data.crimeChinhId = crime.id;
  }

  // Commit: upsert theo legacySourceId (idempotent re-run). Mỗi record 1 transaction nhỏ; lỗi 1 record không chặn record khác.
  async commit(
    records: LegacyRecord[],
    actorId: string,
  ): Promise<CommitResult> {
    const created = {
      petitions: 0,
      incidents: 0,
      cases: 0,
      guidance: 0,
      exchanges: 0,
      proposals: 0,
      lawyers: 0,
    };
    const errors: { legacyId: string; message: string }[] = [];
    let skipped = 0;
    // Danh mục Loại thông tin nạp MỘT lần cho cả lượt, lập chỉ mục theo khoá — không quét lại cả
    // danh mục cho từng hồ sơ.
    const chiMucLoaiThongTin = lapChiMucLoaiThongTin(
      await this.prisma.directory.findMany(TRUY_VAN_DANH_MUC_LOAI_THONG_TIN),
    );

    for (const rec of records) {
      // Khoá PHẢI kèm tên collection nguồn — `ho_so.id` [1,2,3,4] trùng 100% với `ho_so_doi_1`,
      // khoá trần sẽ ghi đè hồ sơ 2017 bằng hồ sơ 2026. Cùng hàm với mapper để tra cứu và ghi
      // không bao giờ lệch nhau.
      const legacyId = legacyKey(rec) ?? '';
      if (!legacyId) {
        skipped++;
        continue;
      }
      try {
        const d = decomposeLegacyRecord(rec);
        // KHÔNG bịa ngày: hồ sơ thiếu ngày bắt buộc bị chặn lại và đếm được, thay vì mang
        // ngày hôm nay (~4.400 hồ sơ nguồn không parse được ngày).
        if (d.petition && !(d.petition.receivedDate instanceof Date)) {
          errors.push({
            legacyId,
            message:
              'MISSING_REQUIRED_DATE: receivedDate — không parse được ngày tiếp nhận, bỏ qua để không bịa ngày',
          });
          continue;
        }
        if (
          !d.petition &&
          !d.incident &&
          !d.case &&
          !d.guidance &&
          !d.exchange &&
          !d.proposal &&
          !d.lawyer
        ) {
          skipped++;
          continue;
        }
        // Đếm delta CỤC BỘ trong tx, chỉ cộng vào tổng SAU khi tx commit thành công (Codex P1):
        // nếu bước sau rollback, counter/audit không báo nhầm "đã tạo".
        const delta = await this.prisma.$transaction(async (tx: any) => {
          const d2 = {
            petitions: 0,
            incidents: 0,
            cases: 0,
            guidance: 0,
            exchanges: 0,
            proposals: 0,
            lawyers: 0,
          };
          // Theo dõi id petition/incident tạo trong CÙNG record → linking provenance (Codex P1#4).
          let linkedPetitionId: string | undefined;
          let linkedIncidentId: string | undefined;

          // Đơn thư GẮN KÈM ghi SAU vụ án/vụ việc (cần id đích) và không làm vụ án thành FROM_PETITION.
          if (d.petition && !d.petitionGanKem) {
            const don = await this.ghiDonThu(
              tx,
              legacyId,
              d.petition,
              chiMucLoaiThongTin,
              undefined,
              actorId,
            );
            linkedPetitionId = don.id;
            if (don.taoMoi) d2.petitions++;
          }
          if (d.incident) {
            const data = { ...d.incident };
            // Doi ma toi danh cu -> khoa ngoai. Khong goi thi khoa trung gian
            // `crimeChinhLegacyValue` con nguyen trong lenh ghi va Prisma tu choi CA ban ghi.
            await this.resolveCrime(tx, data, 'incident');
            const existing = await tx.incident.findFirst({
              where: { legacySourceId: legacyId },
            });
            if (existing) {
              // Cán bộ nhập là ô cán bộ CHỌN trên form — đồng bộ lại không đè khi đã có (18/09/2026).
              giuChuCanBoDaGo(
                data,
                existing as unknown as Record<string, unknown>,
              );
              await tx.incident.update({
                where: { id: existing.id },
                data: toRelationConnect(data),
              });
              linkedIncidentId = existing.id;
            } else {
              const row = await tx.incident.create({
                data: {
                  code: `VV-LEGACY-${legacyId}`,
                  status: 'TIEP_NHAN',
                  // Cột mảng NOT NULL nhưng KHÔNG có default ở tầng CSDL — không truyền
                  // tường minh là dính NullConstraintViolation. Đặt TRƯỚC ...data để bản
                  // ghi nào có giá trị thật vẫn ghi đè được.
                  lyDoKhongKhoiTo: [],
                  lyDoTamDinhChiVuViec: [],
                  ...toRelationConnect({ ...IMPORTED(actorId), ...data }),
                },
              });
              linkedIncidentId = row.id;
              d2.incidents++;
            }
          }
          let caseRow: { id: string } | undefined;
          if (d.case) {
            const data = { ...d.case };
            await this.resolveCrime(tx, data, 'case');
            // Provenance: ưu tiên liên kết 1→nhiều cùng record; else hint (vd UY_THAC); else TRANSFERRED.
            // Set rõ cả 2 FK (null khi không dùng) để thỏa CHECK case_provenance_fk_consistency.
            let caseProvenance: string;
            // Case.linkedPetition/linkedIncident là quan hệ 1-1, Prisma KHÔNG nhận khoá
            // ngoại dạng vô hướng ở đây — phải dùng `connect`. Truyền `linkedPetitionId: <id>`
            // ném "Unknown argument", làm hỏng đúng những bản ghi sinh CẢ đơn thư LẪN vụ án
            // trong cùng một hồ sơ (48 hồ sơ trên dữ liệu thật).
            let link: Record<string, unknown>;
            if (linkedPetitionId) {
              caseProvenance = 'FROM_PETITION';
              link = { linkedPetition: { connect: { id: linkedPetitionId } } };
            } else if (linkedIncidentId) {
              caseProvenance = 'FROM_INCIDENT';
              link = { linkedIncident: { connect: { id: linkedIncidentId } } };
            } else {
              caseProvenance = d.caseProvenanceHint ?? 'TRANSFERRED';
              link = {};
            }
            const existing = await tx.case.findFirst({
              where: { legacySourceId: legacyId },
              select: { id: true, metadata: true },
            });
            if (existing) {
              // Nạp lại GHI ĐÈ cả cột metadata. Giữ lại `trichTuDong` (mốc tố tụng bóc tự
              // động bởi enrich-totung) — nếu không, mỗi lần re-import lại xoá thầm lặng
              // 619 ngày khởi tố / 634 chuyển vụ án cho tới khi chạy lại enrich.
              const cu = toRelationConnect(data) as Record<string, unknown>;
              const oldMeta = (existing.metadata ?? {}) as Record<
                string,
                unknown
              >;
              const newMeta = (cu.metadata ?? {}) as Record<string, unknown>;
              if (oldMeta.trichTuDong && !newMeta.trichTuDong) {
                cu.metadata = { ...newMeta, trichTuDong: oldMeta.trichTuDong };
              }
              // Chạy lại di trú không được đè lên thứ cán bộ đã sửa (codex bắt 27/08/2026).
              // `receiveDate` là ô form ĐÒI, nên nó là ô cán bộ chắc chắn có động vào.
              giuChuCanBoDaGo(
                cu,
                existing as unknown as Record<string, unknown>,
              );
              caseRow = await tx.case.update({
                where: { id: existing.id },
                data: { caseProvenance, ...link, ...cu },
              });
            } else {
              caseRow = await tx.case.create({
                data: {
                  status: 'TIEP_NHAN',
                  caseProvenance,
                  ...link,
                  // Xem ghi chú ở phần tạo Vụ việc: mảng NOT NULL không có default.
                  lyDoTamDinhChiVuAn: [],
                  ...toRelationConnect({ ...IMPORTED(actorId), ...data }),
                },
              });
              d2.cases++;
            }
            // Thống kê mở rộng 1-1 (Codex P1#7) — upsert theo caseId (unique), chỉ khi có dữ liệu.
            if (d.statistic && caseRow?.id) {
              await tx.caseStatistic.upsert({
                where: { caseId: caseRow.id },
                create: { caseId: caseRow.id, ...d.statistic },
                update: { ...d.statistic },
              });
            }
          }

          if (d.petition && d.petitionGanKem) {
            const dichId =
              d.petitionGanKem === 'CASE' ? caseRow?.id : linkedIncidentId;
            if (!dichId)
              throw new Error(
                `Đơn thư gắn kèm không có hồ sơ đích (${d.petitionGanKem})`,
              );
            const don = await this.ghiDonThu(
              tx,
              legacyId,
              d.petition,
              chiMucLoaiThongTin,
              {
                loai: d.petitionGanKem,
                dichId,
              },
              actorId,
            );
            if (don.taoMoi) d2.petitions++;
          }

          // ── Tier ③ — idempotent upsert theo legacySourceId (Codex P1#3) ──
          if (d.guidance) {
            const data = { ...d.guidance };
            const existing = await tx.guidanceRecord.findFirst({
              where: { legacySourceId: legacyId },
            });
            if (existing) {
              await tx.guidanceRecord.update({
                where: { id: existing.id },
                data,
              });
            } else {
              await tx.guidanceRecord.create({ data });
              d2.guidance++;
            }
          }
          if (d.exchange) {
            const data = { ...d.exchange };
            const existing = await tx.exchange.findFirst({
              where: { legacySourceId: legacyId },
            });
            if (existing) {
              await tx.exchange.update({ where: { id: existing.id }, data });
            } else {
              await tx.exchange.create({ data });
              d2.exchanges++;
            }
          }
          if (d.proposal) {
            const data = { ...d.proposal };
            const existing = await tx.proposal.findFirst({
              where: { legacySourceId: legacyId },
            });
            if (existing) {
              await tx.proposal.update({ where: { id: existing.id }, data });
            } else {
              // proposalNumber @unique NOT NULL → sinh deterministic để idempotent.
              await tx.proposal.create({
                data: { proposalNumber: `DX-LEGACY-${legacyId}`, ...data },
              });
              d2.proposals++;
            }
          }
          if (d.lawyer && caseRow?.id) {
            const data = { ...d.lawyer };
            const existing = await tx.lawyer.findFirst({
              where: { legacySourceId: legacyId },
            });
            if (existing) {
              await tx.lawyer.update({ where: { id: existing.id }, data });
            } else {
              // caseId (FK NOT NULL) = host Case; barNumber @unique NOT NULL → deterministic.
              await tx.lawyer.create({
                data: {
                  caseId: caseRow.id,
                  barNumber: `LS-LEGACY-${legacyId}`,
                  ...data,
                },
              });
              d2.lawyers++;
            }
          }
          return d2;
        });
        // Chỉ cộng vào tổng khi tx đã commit thành công (không cộng nếu rollback).
        created.petitions += delta.petitions;
        created.incidents += delta.incidents;
        created.cases += delta.cases;
        created.guidance += delta.guidance;
        created.exchanges += delta.exchanges;
        created.proposals += delta.proposals;
        created.lawyers += delta.lawyers;
      } catch (e) {
        errors.push({ legacyId, message: (e as Error).message });
      }
    }

    await this.audit.log({
      userId: actorId,
      action: 'LEGACY_MIGRATION_COMMIT',
      subject: 'LegacyMigration',
      subjectId: 'batch',
      metadata: { created, skipped, errorCount: errors.length },
    });

    return { created, skipped, errors, report: buildMigrationReport(records) };
  }

  /**
   * Ghi MỘT đơn thư di trú (tạo mới hoặc cập nhật theo `legacySourceId`) — dùng chung cho đơn thư
   * thường và đơn thư gắn kèm, để hai đường không lệch nhau (tội danh, hướng xử lý, loại thông tin,
   * giữ chữ cán bộ đã gõ).
   *
   * `ganKem` (đơn gắn kèm vụ án/vụ việc): nối tới hồ sơ đích; trạng thái "Đã chuyển …" chỉ đặt khi
   * TẠO — nạp lại không đè trạng thái cán bộ đã đổi.
   */
  private async ghiDonThu(
    tx: Prisma.TransactionClient,
    legacyId: string,
    donThu: Record<string, unknown>,
    chiMucLoaiThongTin: ReturnType<typeof lapChiMucLoaiThongTin>,
    ganKem?: { loai: 'CASE' | 'INCIDENT'; dichId: string },
    actorId: string | null = null,
  ): Promise<{ id: string; taoMoi: boolean }> {
    const result = donThu.ketQuaXuLyKhac as string | null | undefined;
    const data: Record<string, unknown> = withoutPetitionResult(donThu);
    await this.resolveCrime(tx, data);
    if (data.assignedTeamId)
      data.assignedTeamId = await assignableTeam(
        tx,
        data.assignedTeamId as string,
      );
    if (ganKem) {
      if (ganKem.loai === 'CASE') data.linkedCaseId = ganKem.dichId;
      else data.linkedIncidentId = ganKem.dichId;
    }
    const existing = await tx.petition.findFirst({
      where: { legacySourceId: legacyId },
    });
    ganHuongXuLyKhiTrong(data, existing as Record<string, unknown> | null);
    chuanHoaLoaiThongTinKhiNap(
      data,
      existing as {
        loaiThongTin: string | null;
        petitionType: string | null;
      } | null,
      chiMucLoaiThongTin,
    );
    const trangThaiDaChuyen: PetitionStatus | undefined = ganKem
      ? ganKem.loai === 'CASE'
        ? PetitionStatus.DA_CHUYEN_VU_AN
        : PetitionStatus.DA_CHUYEN_VU_VIEC
      : undefined;
    if (existing) {
      giuChuCanBoDaGo(data, existing as unknown as Record<string, unknown>);
      // Đơn thường cũ nay mới được nối (hệ cũ đổi phân loại sang vụ án/vụ việc): đặt "Đã chuyển" —
      // để "Mới tiếp nhận" thì đơn vẫn lên báo cáo quá hạn mà nút Chuyển đã ẩn (rà mã 18/09/2026).
      // Đơn đã nối từ trước thì giữ trạng thái cán bộ đang dùng.
      // Chỉ đơn CHƯA KẾT THÚC (cùng định nghĩa toàn hệ, gồm cả Tạm đình chỉ vì còn phục hồi được);
      // trạng thái cán bộ đã chốt (đã giải quyết, trả đơn…) giữ nguyên (codex 18/09/2026).
      if (
        trangThaiDaChuyen &&
        !existing.linkedCaseId &&
        !existing.linkedIncidentId &&
        !laKetThuc('petition', existing.status)
      ) {
        data.status = trangThaiDaChuyen;
      }
      const text = (value: unknown) =>
        typeof value === 'string' ? value.trim() : '';
      const movesUnit =
        (data.donViGiaiQuyet !== undefined &&
          text(data.donViGiaiQuyet) !== text(existing.donViGiaiQuyet)) ||
        (data.assignedTeamId !== undefined &&
          data.assignedTeamId !== existing.assignedTeamId);
      if (movesUnit && (await this.unitChosenHere(tx, existing.id))) {
        // A unit somebody gave the petition in this system wins; what the old system says stays in `legacyRaw`.
        delete data.donViGiaiQuyet;
        delete data.assignedTeamId;
      } else if (
        data.donViGiaiQuyet !== undefined &&
        text(data.donViGiaiQuyet) !== text(existing.donViGiaiQuyet)
      )
        // The text of "Đơn vị xử lý" changed in the old system: the same rule as on the form (BR-02, BR-05), whatever
        // team the old system names for the petition.
        Object.assign(
          data,
          unitsAfterProcessingChange(
            existing,
            await this.processingTeamOf(tx, data.donViGiaiQuyet),
          ),
        );
      await tx.petition.update({
        where: { id: existing.id },
        data: withoutPetitionResult(
          data,
        ) as Prisma.PetitionUncheckedUpdateInput,
      });
      if (
        data.processingTeamId !== undefined &&
        data.processingTeamId !== existing.processingTeamId
      )
        await this.audit.log(
          {
            userId: actorId ?? undefined,
            action: 'PETITION_PROCESSING_UNIT_CHANGED',
            subject: 'Petition',
            subjectId: existing.id,
            metadata: {
              source: IMPORT_SOURCE,
              fromTeamId: existing.processingTeamId,
              toTeamId: data.processingTeamId,
              fromAssignedTeamId: existing.assignedTeamId,
              toAssignedTeamId: data.assignedTeamId ?? null,
            },
          },
          tx,
        );
      await this.importResult(tx, existing.id, result, actorId);
      return { id: existing.id, taoMoi: false };
    }
    const status = trangThaiDaChuyen ?? PetitionStatus.MOI_TIEP_NHAN;
    const row = await tx.petition.create({
      data: {
        stt: `DT-LEGACY-${legacyId}`,
        receivedDate: data.receivedDate as Date,
        senderName: (data.senderName as string) ?? '(di trú)',
        status,
        createdTeamId: await unitOfPerson(
          tx,
          data.enteredById as string | undefined,
          [data.assignedTeamId as string | undefined],
        ),
        processingTeamId: await this.processingTeamOf(tx, data.donViGiaiQuyet),
        ...withoutPetitionResult(data),
      } as Prisma.PetitionUncheckedCreateInput,
    });
    await this.importResult(tx, row.id, result, actorId);
    return { id: row.id, taoMoi: true };
  }

  /**
   * Whether a person moved the petition to a unit in this system: changed "Đơn vị xử lý" on the form (before 31/12/2026
   * only the change of the text was logged) or assigned it to a team. The log is the only thing that tells a person's
   * change from the one an earlier run of the import made.
   */
  private async unitChosenHere(
    tx: Prisma.TransactionClient,
    petitionId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM audit_logs
      WHERE "subjectId" = ${petitionId} AND subject = 'Petition' AND (
        action = 'PETITION_ASSIGNED'
        OR (action = 'PETITION_PROCESSING_UNIT_CHANGED' AND metadata->>'source' IS DISTINCT FROM ${IMPORT_SOURCE})
        OR (action = 'PETITION_UPDATED'
            AND btrim(coalesce(metadata->'before'->>'donViGiaiQuyet', '')) <> btrim(coalesce(metadata->'after'->>'donViGiaiQuyet', '')))
      ) LIMIT 1`;
    return rows.length > 0;
  }

  private async processingTeamOf(
    tx: Prisma.TransactionClient,
    text: unknown,
  ): Promise<string | null> {
    if (typeof text !== 'string' || !text.trim()) return null;
    return resolveProcessingTeam(
      text,
      await tx.team.findMany({
        where: PROCESSING_UNIT_WHERE,
        select: { id: true, name: true },
      }),
    );
  }

  /**
   * The result the old system holds becomes one more entry (SPEC BR-11), except when the source is blank, says what is
   * already there, or somebody has reported on the petition in this system: the report of a person wins for good.
   */
  private async importResult(
    tx: Prisma.TransactionClient,
    petitionId: string,
    result: string | null | undefined,
    actorId: string | null,
  ): Promise<void> {
    if (isBlankResult(result)) return;
    await takeWriteLocks(tx, { actorId, petitionIds: [petitionId] });
    const now = await tx.petition.findUniqueOrThrow({
      where: { id: petitionId },
      select: { ketQuaXuLyKhac: true },
    });
    if (sameResult(result, now.ketQuaXuLyKhac)) return;
    const reported = await tx.petitionResultEntry.findFirst({
      where: {
        petitionId,
        source: { in: ['POPUP', 'FORM', 'CREATE'] },
      },
      select: { id: true },
    });
    if (reported) return;
    await this.results.append(tx, {
      petitionId,
      content: result!,
      source: 'IMPORT',
      actorId,
    });
  }

  /**
   * Bù đơn thư gắn kèm cho hồ sơ lệch loại ĐÃ nạp trước 18/09/2026 (61 vụ án + 25 vụ việc trên prod).
   *
   * CHỈ THÊM đơn thư — không ghi gì vào vụ án/vụ việc (anh chốt). Không tìm thấy hồ sơ đích thì báo,
   * không tạo đơn mồ côi. Đơn đã có thì bỏ qua (chạy lại ra 0). `chayThu` = không ghi, chỉ liệt kê.
   */
  async ganDonThuKemChoHoSoDaCo(
    records: LegacyRecord[],
    chayThu: boolean,
  ): Promise<{
    daTao: Array<{
      legacyId: string;
      loai: 'CASE' | 'INCIDENT';
      dichId: string;
    }>;
    daCo: number;
    khongThayDich: string[];
    loi: Array<{ legacyId: string; message: string }>;
  }> {
    const kq = {
      daTao: [] as Array<{
        legacyId: string;
        loai: 'CASE' | 'INCIDENT';
        dichId: string;
      }>,
      daCo: 0,
      khongThayDich: [] as string[],
      loi: [] as Array<{ legacyId: string; message: string }>,
    };
    const chiMucLoaiThongTin = lapChiMucLoaiThongTin(
      await this.prisma.directory.findMany(TRUY_VAN_DANH_MUC_LOAI_THONG_TIN),
    );
    for (const rec of records) {
      const legacyId = legacyKey(rec) ?? '';
      const d = decomposeLegacyRecord(rec);
      if (!legacyId || !d.petition || !d.petitionGanKem) continue;
      const loai = d.petitionGanKem;
      const donThu = d.petition;
      try {
        await this.prisma.$transaction(async (tx) => {
          const dich =
            loai === 'CASE'
              ? await tx.case.findFirst({
                  where: { legacySourceId: legacyId },
                  select: { id: true },
                })
              : await tx.incident.findFirst({
                  where: { legacySourceId: legacyId },
                  select: { id: true },
                });
          if (!dich) {
            kq.khongThayDich.push(legacyId);
            return;
          }
          const daCo = await tx.petition.findFirst({
            where: { legacySourceId: legacyId },
            select: { id: true },
          });
          if (daCo) {
            kq.daCo++;
            return;
          }
          if (!chayThu)
            await this.ghiDonThu(tx, legacyId, donThu, chiMucLoaiThongTin, {
              loai,
              dichId: dich.id,
            });
          kq.daTao.push({ legacyId, loai, dichId: dich.id });
        });
      } catch (e) {
        kq.loi.push({ legacyId, message: (e as Error).message });
      }
    }
    return kq;
  }

  // Rollback: xóa entity đã di trú theo danh sách legacySourceId (chỉ record do di trú tạo).
  async rollback(
    legacyIds: string[],
    actorId: string,
  ): Promise<{ deleted: number }> {
    let deleted: number;
    try {
      deleted = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const where = { where: { legacySourceId: { in: legacyIds } } };
          const cases = await tx.case.findMany({
            ...where,
            select: { id: true },
          });
          const lawyers = await tx.lawyer.findMany({
            ...where,
            select: { caseId: true },
          });
          const preservedCaseIds = new Set<string>([
            ...cases.map((record: { id: string }) => record.id),
            ...lawyers.map((record: { caseId: string }) => record.caseId),
          ]);
          for (const caseId of [...preservedCaseIds].sort())
            await assertCasePreservation(tx, caseId, 'LEGACY_ROLLBACK');
          // Thứ tự FK: lawyer (lawyer.caseId → cases Restrict) trước case; case (linkedPetition/
          // linkedIncident Restrict) trước petition/incident. Guidance/Exchange/Proposal độc lập.
          const lw = await tx.lawyer.deleteMany(where);
          const c = await tx.case.deleteMany(where);
          const p = await tx.petition.deleteMany(where);
          const i = await tx.incident.deleteMany(where);
          const g = await tx.guidanceRecord.deleteMany(where);
          const e = await tx.exchange.deleteMany(where);
          const pr = await tx.proposal.deleteMany(where);
          return (
            lw.count +
            c.count +
            p.count +
            i.count +
            g.count +
            e.count +
            pr.count
          );
        },
      );
    } catch (e) {
      const msg = (e as Error).message ?? '';
      if (msg.includes('Foreign key constraint') || msg.includes('P2003')) {
        throw new BadRequestException(
          'Không thể rollback: một số bản ghi có dữ liệu con liên kết. Hãy xóa dữ liệu con trước khi rollback.',
        );
      }
      throw e;
    }
    await this.audit.log({
      userId: actorId,
      action: 'LEGACY_MIGRATION_ROLLBACK',
      subject: 'LegacyMigration',
      subjectId: 'batch',
      metadata: { deleted, legacyIds },
    });
    return { deleted };
  }
}
