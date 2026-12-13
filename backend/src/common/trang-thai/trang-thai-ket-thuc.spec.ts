import { CaseStatus, IncidentStatus, PetitionStatus } from '@prisma/client';
import {
  TRANG_THAI_KET_THUC,
  TRANG_THAI_TAM_DINH_CHI,
  laKetThuc,
  laTamDinhChi,
  mocGiaiQuyetMoi,
} from './trang-thai-ket-thuc';

const LUC = new Date(2026, 7, 30, 10, 0);

describe('Trạng thái kết thúc — ranh giới nghiệp vụ', () => {
  it('TẠM đình chỉ KHÔNG phải đã giải quyết — hồ sơ còn phục hồi được', () => {
    expect(laKetThuc('case', CaseStatus.TAM_DINH_CHI)).toBe(false);
    expect(laKetThuc('incident', IncidentStatus.TAM_DINH_CHI)).toBe(false);
  });

  it('không khởi tố / chuyển đơn vị VẪN là xong việc, dù không phải thành tích', () => {
    expect(laKetThuc('incident', IncidentStatus.KHONG_KHOI_TO)).toBe(true);
    expect(laKetThuc('incident', IncidentStatus.DA_CHUYEN_DON_VI)).toBe(true);
  });

  /**
   * Ca này TRƯỚC ĐÂY khẳng định điều NGƯỢC LẠI: "đơn thư chuyển lên vụ việc/vụ án KHÔNG tính là
   * đã giải quyết", với lý lẽ "nó vừa bắt đầu vòng đời mới ở bảng khác, đếm là đếm hai lần".
   *
   * Lý lẽ ấy nghe xuôi nhưng trái với chính kho mã: `petitions.service.ts` và
   * `incidents.constants.ts` đã coi hai trạng thái ấy là kết thúc từ trước. Và trái cả nghiệp
   * vụ: với nguồn tin, khởi tố CHÍNH LÀ kết quả — TT28 lấy tỷ lệ khám phá làm chỉ tiêu. Hồ sơ
   * sinh ra ở bảng sau kết thúc vào một lúc khác, nên không phải đếm hai lần.
   *
   * Giữ lại lịch sử để lần sau ai định "sửa lại cho hợp lý" thì biết đã có người nghĩ vậy rồi.
   */
  it('chuyển lên thực thể sau VẪN là kết thúc — khởi tố là kết quả, không phải bỏ dở', () => {
    expect(laKetThuc('petition', PetitionStatus.DA_CHUYEN_VU_VIEC)).toBe(true);
    expect(laKetThuc('petition', PetitionStatus.DA_CHUYEN_VU_AN)).toBe(true);
    expect(laKetThuc('incident', IncidentStatus.DA_CHUYEN_VU_AN)).toBe(true);
  });

  /**
   * Chốt HỢP NHẤT: ba định nghĩa "kết thúc" từng nằm rải rác và lệch nhau. Nay chỉ còn một.
   */
  it('khớp đúng các định nghĩa vốn có trong kho, không lệch đi', () => {
    expect([...TRANG_THAI_KET_THUC.case]).toEqual([
      CaseStatus.DA_KET_LUAN,
      CaseStatus.DA_LUU_TRU,
      CaseStatus.DINH_CHI,
      // Thêm 30/08/2026: hệ cũ ghi "chuyển…" cho 22 vụ án, và IncidentStatus vốn đã có giá trị
      // này — để hai thực thể lệch nhau chỉ vì một cái được khai sớm hơn là vô lý.
      CaseStatus.DA_CHUYEN_DON_VI,
      // Đợt hai cùng ngày: phủ nốt kết quả hệ cũ để không hồ sơ nào bị bỏ lại.
      CaseStatus.DA_NHAP_VU_KHAC,
      CaseStatus.CHUYEN_XPHC,
    ]);
    expect([...TRANG_THAI_KET_THUC.incident]).toContain(
      IncidentStatus.DA_CHUYEN_VU_AN,
    );
    // `DA_LUU_DON` là phần THÊM có chủ đích: lưu đơn là một kết quả xử lý, danh sách cũ bỏ sót
    // nên đơn đã lưu vẫn bị bộ lọc quá hạn đếm là còn tồn.
    expect([...TRANG_THAI_KET_THUC.petition]).toContain(
      PetitionStatus.DA_LUU_DON,
    );
  });

  it('trạng thái đang làm việc thì chưa xong', () => {
    expect(laKetThuc('case', CaseStatus.DANG_DIEU_TRA)).toBe(false);
    expect(laKetThuc('incident', IncidentStatus.TIEP_NHAN)).toBe(false);
    expect(laKetThuc('petition', PetitionStatus.MOI_TIEP_NHAN)).toBe(false);
  });

  it('trạng thái lạ thì KHÔNG coi là xong — không đoán', () => {
    expect(laKetThuc('case', 'MOT_TRANG_THAI_KHONG_TON_TAI')).toBe(false);
  });

  it('mỗi thực thể khai ít nhất một trạng thái kết thúc', () => {
    for (const [k, v] of Object.entries(TRANG_THAI_KET_THUC)) {
      expect({ k, so: v.length > 0 }).toEqual({ k, so: true });
    }
  });
});

describe('the paused group', () => {
  it('a suspended record is paused and not finished, for every kind, and the two groups never overlap', () => {
    for (const kind of ['case', 'incident', 'petition'] as const) {
      expect(laTamDinhChi(kind, 'TAM_DINH_CHI')).toBe(true);
      expect(laKetThuc(kind, 'TAM_DINH_CHI')).toBe(false);
      expect(
        TRANG_THAI_TAM_DINH_CHI[kind].filter((status) =>
          (TRANG_THAI_KET_THUC[kind] as string[]).includes(status),
        ),
      ).toEqual([]);
    }
  });

  it('a working status and an unknown one are not paused', () => {
    expect(laTamDinhChi('case', CaseStatus.DA_KET_LUAN)).toBe(false);
    expect(laTamDinhChi('incident', 'NO_SUCH_STATUS')).toBe(false);
  });
});

describe('mocGiaiQuyetMoi — quyết theo CHUYỂN TIẾP, không theo trạng thái đích', () => {
  it('đang làm → đã xong: đặt mốc', () => {
    expect(
      mocGiaiQuyetMoi(
        'case',
        CaseStatus.DANG_DIEU_TRA,
        CaseStatus.DA_KET_LUAN,
        null,
        LUC,
      ),
    ).toEqual(LUC);
  });

  /**
   * Ca quan trọng nhất tệp này. Một vụ án đóng từ 2019, di trú sang chưa có mốc — chỉ cần cán
   * bộ sửa MỘT Ô bất kỳ mà biểu mẫu gửi kèm nguyên trạng thái cũ, bản vá trước sẽ đóng cho nó
   * mốc HÔM NAY, và vụ án 2019 nhảy vào báo cáo tháng 8/2026.
   *
   * Đó đúng là việc bịa ngày mà cả đợt này đi sửa, chỉ khác chỗ đứng.
   */
  it('ĐÃ xong từ trước, sửa ô khác mà giữ nguyên trạng thái → KHÔNG bịa mốc hôm nay', () => {
    expect(
      mocGiaiQuyetMoi(
        'case',
        CaseStatus.DA_KET_LUAN,
        CaseStatus.DA_KET_LUAN,
        null,
        LUC,
      ),
    ).toBeUndefined();
  });

  it('đổi giữa hai trạng thái kết thúc → không dời mốc, cũng không tạo mốc', () => {
    const cu = new Date(2025, 2, 1);
    expect(
      mocGiaiQuyetMoi(
        'case',
        CaseStatus.DA_KET_LUAN,
        CaseStatus.DA_LUU_TRU,
        cu,
        LUC,
      ),
    ).toBeUndefined();
    expect(
      mocGiaiQuyetMoi(
        'case',
        CaseStatus.DA_KET_LUAN,
        CaseStatus.DA_LUU_TRU,
        null,
        LUC,
      ),
    ).toBeUndefined();
  });

  /**
   * Hồ sơ phục hồi mà giữ mốc cũ thì nó vừa đang mở vừa đã xong, và có mặt trong báo cáo của
   * một kỳ nó không còn thuộc về.
   */
  it('đã xong → mở lại: XOÁ mốc', () => {
    const cu = new Date(2025, 2, 1);
    expect(
      mocGiaiQuyetMoi('incident', 'DA_GIAI_QUYET', 'DANG_XAC_MINH', cu, LUC),
    ).toBeNull();
  });

  it('mở lại mà vốn không có mốc → không đụng tới cột', () => {
    expect(
      mocGiaiQuyetMoi('incident', 'DA_GIAI_QUYET', 'DANG_XAC_MINH', null, LUC),
    ).toBeUndefined();
  });

  it('vẫn đang làm, đổi giữa hai trạng thái mở → không đụng tới cột', () => {
    expect(
      mocGiaiQuyetMoi('incident', 'TIEP_NHAN', 'DANG_XAC_MINH', null, LUC),
    ).toBeUndefined();
  });

  it('phân biệt "không đụng" với "xoá" — undefined khác null', () => {
    expect(
      mocGiaiQuyetMoi('petition', 'MOI_TIEP_NHAN', 'MOI_TIEP_NHAN', null, LUC),
    ).toBeUndefined();
    expect(
      mocGiaiQuyetMoi('petition', 'DA_GIAI_QUYET', 'MOI_TIEP_NHAN', LUC, LUC),
    ).toBeNull();
  });
});

describe('Sáu trạng thái đơn thư thêm cho kết quả hệ cũ', () => {
  /**
   * Đo trên máy thật 30/08/2026: 5.094 đơn thư mang một trong sáu kết quả này ở ô
   * `ket_qua_xu_ly_giai_quyet_khac`, nhưng `PetitionStatus` chỉ có bảy giá trị và không giá trị
   * nào diễn đạt được chúng. Hệ quả: toàn bộ 46.741 đơn thư đứng ở MOI_TIEP_NHAN, kể cả đơn đã
   * trả cho công dân từ 2019.
   */
  it('năm trạng thái kết quả là KẾT THÚC — đơn vị hết việc với đơn ấy', () => {
    for (const t of [
      PetitionStatus.DA_TRA_DON,
      PetitionStatus.DA_HUONG_DAN,
      PetitionStatus.PHAN_LOAI_DAN_SU,
      PetitionStatus.KHONG_KHOI_TO,
      PetitionStatus.DA_CHUYEN_DON_VI,
    ]) {
      expect({ t, xong: laKetThuc('petition', t) }).toEqual({ t, xong: true });
    }
  });

  /**
   * TAM_DINH_CHI của đơn thư CỐ Ý không phải kết thúc — hồ sơ tạm dừng còn phục hồi được, đếm
   * vào "đã giải quyết" là khai khống. Giống hệt cách xử ở Vụ việc và Vụ án; ba thực thể lệch
   * nhau ở chính điểm này là chỗ số liệu bắt đầu sai.
   */
  it('TẠM đình chỉ đơn thư KHÔNG phải kết thúc — giống Vụ việc và Vụ án', () => {
    expect(laKetThuc('petition', PetitionStatus.TAM_DINH_CHI)).toBe(false);
    expect(laKetThuc('incident', IncidentStatus.TAM_DINH_CHI)).toBe(false);
    expect(laKetThuc('case', CaseStatus.TAM_DINH_CHI)).toBe(false);
  });

  it('trả đơn KHÔNG bị coi là đã giải quyết — hai việc khác nhau', () => {
    expect(PetitionStatus.DA_TRA_DON).not.toBe(PetitionStatus.DA_GIAI_QUYET);
    expect(laKetThuc('petition', PetitionStatus.DA_TRA_DON)).toBe(true);
  });
});
