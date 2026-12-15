import {
  CapDoToiPham,
  CaseStatus,
  HuongXuLyDon,
  IncidentStatus,
  KetQuaPhucHoiVuViec,
  PetitionStatus,
  ProposalStatus,
  StayEntryStatus,
} from '@prisma/client';

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  [CaseStatus.TIEP_NHAN]: 'Tiếp nhận',
  [CaseStatus.DANG_XAC_MINH]: 'Đang xác minh',
  [CaseStatus.DA_XAC_MINH]: 'Đã xác minh',
  [CaseStatus.DANG_DIEU_TRA]: 'Đang điều tra',
  [CaseStatus.TAM_DINH_CHI]: 'Tạm đình chỉ',
  [CaseStatus.DINH_CHI]: 'Đình chỉ',
  [CaseStatus.DA_KET_LUAN]: 'Đã kết luận',
  [CaseStatus.DANG_TRUY_TO]: 'Đang truy tố',
  [CaseStatus.DANG_XET_XU]: 'Đang xét xử',
  [CaseStatus.DA_CHUYEN_DON_VI]: 'Đã chuyển đơn vị',
  [CaseStatus.DA_NHAP_VU_KHAC]: 'Đã nhập vụ khác',
  [CaseStatus.CHUYEN_XPHC]: 'Chuyển xử phạt hành chính',
  [CaseStatus.DA_LUU_TRU]: 'Đã lưu trữ',
};

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  [IncidentStatus.TIEP_NHAN]: 'Tiếp nhận',
  [IncidentStatus.DANG_XAC_MINH]: 'Đang xác minh',
  [IncidentStatus.DA_PHAN_CONG]: 'Đã phân công',
  [IncidentStatus.DA_GIAI_QUYET]: 'Đã giải quyết',
  [IncidentStatus.TAM_DINH_CHI]: 'Tạm đình chỉ',
  [IncidentStatus.QUA_HAN]: 'Quá hạn',
  [IncidentStatus.DA_CHUYEN_VU_AN]: 'Đã chuyển vụ án',
  [IncidentStatus.KHONG_KHOI_TO]: 'Không khởi tố',
  [IncidentStatus.CHUYEN_XPHC]: 'Chuyển XPHC',
  [IncidentStatus.TDC_HET_THOI_HIEU]: 'TĐC hết thời hiệu',
  [IncidentStatus.TDC_HTH_KHONG_KT]: 'TĐC không khởi tố',
  [IncidentStatus.PHUC_HOI_NGUON_TIN]: 'Phục hồi nguồn tin',
  [IncidentStatus.DA_CHUYEN_DON_VI]: 'Đã chuyển đơn vị',
  [IncidentStatus.DA_NHAP_VU_KHAC]: 'Đã nhập vụ khác',
  [IncidentStatus.PHAN_LOAI_DAN_SU]: 'Phân loại dân sự',
  [IncidentStatus.DINH_CHI]: 'Đình chỉ',
};

/**
 * Labels of the three petition handling directions. Mirror of `HUONG_XU_LY_LABEL` in
 * `frontend/src/shared/enums/huong-xu-ly.ts` - the wording is the one officers use when assigning work, so keep
 * the two in step. Used by the search declaration so typing a label in the "all columns" box finds the direction.
 */
export const HUONG_XU_LY_LABEL: Record<HuongXuLyDon, string> = {
  [HuongXuLyDon.GIAO_DON]: 'Giao đơn',
  [HuongXuLyDon.CHUYEN_DON]: 'Chuyển đơn',
  [HuongXuLyDon.TRA_LUU_DON]: 'Trả đơn/Lưu đơn',
};

export const PETITION_STATUS_LABEL: Record<PetitionStatus, string> = {
  [PetitionStatus.MOI_TIEP_NHAN]: 'Mới tiếp nhận',
  [PetitionStatus.DANG_XU_LY]: 'Đang xử lý',
  [PetitionStatus.CHO_PHE_DUYET]: 'Chờ phê duyệt',
  [PetitionStatus.DA_LUU_DON]: 'Đã lưu đơn',
  [PetitionStatus.DA_GIAI_QUYET]: 'Đã giải quyết',
  [PetitionStatus.DA_CHUYEN_VU_VIEC]: 'Đã chuyển vụ việc',
  [PetitionStatus.DA_CHUYEN_VU_AN]: 'Đã chuyển vụ án',
  [PetitionStatus.DA_TRA_DON]: 'Đã trả đơn',
  [PetitionStatus.DA_HUONG_DAN]: 'Đã hướng dẫn',
  [PetitionStatus.PHAN_LOAI_DAN_SU]: 'Phân loại dân sự',
  [PetitionStatus.TAM_DINH_CHI]: 'Tạm đình chỉ',
  [PetitionStatus.KHONG_KHOI_TO]: 'Không khởi tố',
  [PetitionStatus.DA_CHUYEN_DON_VI]: 'Đã chuyển đơn vị',
  [PetitionStatus.DA_NHAP_HO_SO_KHAC]: 'Đã nhập hồ sơ khác',
  [PetitionStatus.DINH_CHI]: 'Đình chỉ',
  [PetitionStatus.CHUYEN_XPHC]: 'Chuyển xử phạt hành chính',
};

export const PROPOSAL_STATUS_LABEL: Record<ProposalStatus, string> = {
  [ProposalStatus.CHO_GUI]: 'Chờ gửi',
  [ProposalStatus.DA_GUI]: 'Đã gửi',
  [ProposalStatus.CO_PHAN_HOI]: 'Đã có phản hồi',
  [ProposalStatus.DA_XU_LY]: 'Đã xử lý',
};

/**
 * The four levels of "Phân loại tội phạm" (BLHS 2015 art. 9), as the register and the list show them. Mirror of
 * `CAP_DO_TOI_PHAM_LABEL` in `frontend/src/shared/enums/status-labels.ts`: keep the two in step.
 */
export const CAP_DO_TOI_PHAM_LABEL: Record<CapDoToiPham, string> = {
  [CapDoToiPham.IT_NGHIEM_TRONG]: 'Ít nghiêm trọng',
  [CapDoToiPham.NGHIEM_TRONG]: 'Nghiêm trọng',
  [CapDoToiPham.RAT_NGHIEM_TRONG]: 'Rất nghiêm trọng',
  [CapDoToiPham.DAC_BIET_NGHIEM_TRONG]: 'Đặc biệt nghiêm trọng',
};

/** "Trạng thái" of an entry of the suspension / discontinuation registers (SPEC section 4). */
export const STAY_ENTRY_STATUS_LABEL: Record<StayEntryStatus, string> = {
  [StayEntryStatus.ACTIVE]: 'Đang hiệu lực',
  [StayEntryStatus.RESTORED]: 'Đã phục hồi',
  [StayEntryStatus.EXPIRED]: 'Hết thời hiệu',
  [StayEntryStatus.MOVED_TO_DISCONTINUATION]: 'Chuyển đình chỉ',
  [StayEntryStatus.MERGED]: 'Đã gộp',
  [StayEntryStatus.RECONCILED]: 'Đóng do đối soát',
};

/**
 * "Kết quả phục hồi" of an incident. Mirror of `restore.results` in `frontend/src/locales/stayRegister.vi.ts`: keep the
 * two in step. The result of a case is in the catalogue (`KET_QUA_PHUC_HOI_VU_AN`).
 */
export const KET_QUA_PHUC_HOI_VU_VIEC_LABEL: Record<
  KetQuaPhucHoiVuViec,
  string
> = {
  [KetQuaPhucHoiVuViec.QUYET_DINH_KHOI_TO]: 'Quyết định khởi tố vụ án hình sự',
  [KetQuaPhucHoiVuViec.QUYET_DINH_KHONG_KHOI_TO]:
    'Quyết định không khởi tố vụ án hình sự',
  [KetQuaPhucHoiVuViec.TAM_DINH_CHI_LAI]: 'Tạm đình chỉ lại',
  [KetQuaPhucHoiVuViec.DANG_XAC_MINH]: 'Đang xác minh',
  [KetQuaPhucHoiVuViec.CHUYEN_CO_QUAN_KHAC]: 'Chuyển cơ quan khác',
};
