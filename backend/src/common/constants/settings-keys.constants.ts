/**
 * SystemSetting keys — DB WIRE FORMAT.
 *
 * Values are PRIMARY KEYs in the `system_settings` table. The seed in
 * `settings.service.ts#seed()` and runtime lookups via `getValue(key)` both
 * use these strings. Renaming a value WILL cause `getValue()` to return null
 * and silently disable the feature gated by it. Most consequential cases:
 *
 *   - `TWO_FA_ENABLED` rename → 2FA enforcement bypass for all users
 *   - `THOI_HAN_*` rename → deadline calculator falls back to defaults
 *
 * Add new settings by appending and seeding a row; never rename.
 */
export const SETTINGS_KEY = {
  TWO_FA_ENABLED: 'TWO_FA_ENABLED',

  // BLTTHS 2015 deadlines (Đ.146-149)
  THOI_HAN_XAC_MINH: 'THOI_HAN_XAC_MINH',
  THOI_HAN_GIA_HAN_1: 'THOI_HAN_GIA_HAN_1',
  THOI_HAN_GIA_HAN_2: 'THOI_HAN_GIA_HAN_2',
  THOI_HAN_TOI_DA: 'THOI_HAN_TOI_DA',
  THOI_HAN_PHUC_HOI: 'THOI_HAN_PHUC_HOI',
  THOI_HAN_PHAN_LOAI: 'THOI_HAN_PHAN_LOAI',
  SO_LAN_GIA_HAN_TOI_DA: 'SO_LAN_GIA_HAN_TOI_DA',
  THOI_HAN_GUI_QD_VKS: 'THOI_HAN_GUI_QD_VKS',

  // Luật Tố cáo / Khiếu nại deadlines
  THOI_HAN_TO_CAO: 'THOI_HAN_TO_CAO',
  THOI_HAN_KHIEU_NAI: 'THOI_HAN_KHIEU_NAI',
  THOI_HAN_KIEN_NGHI: 'THOI_HAN_KIEN_NGHI',
  THOI_HAN_PHAN_ANH: 'THOI_HAN_PHAN_ANH',

  // Ops thresholds
  CANH_BAO_SAP_HAN: 'CANH_BAO_SAP_HAN',
  THOI_HAN_XOA_VU_VIEC: 'THOI_HAN_XOA_VU_VIEC',
  THOI_HAN_XOA_VU_AN: 'THOI_HAN_XOA_VU_AN',
  // v0.33.0.0 Phase 5-lite: edit window cho ward officer (giờ, override per-Team)
  THOI_HAN_EDIT_VU_VAN: 'THOI_HAN_EDIT_VU_VAN',

  // v0.75 — Kỳ thống kê: áp cho thẻ số, danh sách VÀ badge trên thanh menu.
  // Giá trị hợp lệ khai ở `common/utils/thong-ke-ky.util.ts` (KY_THONG_KE, TRUONG_NGAY_THONG_KE).
  THONG_KE_KY: 'THONG_KE_KY',
  THONG_KE_TRUONG_NGAY: 'THONG_KE_TRUONG_NGAY',
  THONG_KE_TU_NGAY: 'THONG_KE_TU_NGAY',
  THONG_KE_DEN_NGAY: 'THONG_KE_DEN_NGAY',

  // v0.76 — Dòng ký "KT. TRƯỞNG PHÒNG / PHÓ TRƯỞNG PHÒNG" ở 5 mẫu có khối "Nơi nhận".
  // Trước đây viết cứng chuỗi rỗng trong bộ giải trị nên bản in ra ô ký trống.
  TEN_TRUONG_PHONG: 'TEN_TRUONG_PHONG',

  // 08/10/2026 — hành động khi bấm vào một dòng danh sách (giá trị hợp lệ + mặc định: giao-dien.constants.ts).
  BAM_DONG_DON_THU: 'BAM_DONG_DON_THU',
  BAM_DONG_DON_THU_PHUONG: 'BAM_DONG_DON_THU_PHUONG',
  BAM_DONG_DON_TRUNG: 'BAM_DONG_DON_TRUNG',
  BAM_DONG_VU_VIEC: 'BAM_DONG_VU_VIEC',
  BAM_DONG_VU_AN: 'BAM_DONG_VU_AN',
  BAM_DONG_TONG_HOP: 'BAM_DONG_TONG_HOP',
  BAM_DONG_UY_THAC: 'BAM_DONG_UY_THAC',
  BAM_DONG_HO_SO_PHAN_CONG: 'BAM_DONG_HO_SO_PHAN_CONG',
  BAM_DONG_SO_TAM_DINH_CHI: 'BAM_DONG_SO_TAM_DINH_CHI',
  BAM_DONG_SO_DINH_CHI: 'BAM_DONG_SO_DINH_CHI',

  // 03/11/2026 - gioi han cua cong goi LLM (migration 20261103193000_llm_providers). 0 = khong gioi han.
  LLM_QUOTA_IMAGES_PER_USER_DAY: 'LLM_QUOTA_IMAGES_PER_USER_DAY',
  LLM_BUDGET_MONTH_MICRO_USD: 'LLM_BUDGET_MONTH_MICRO_USD',

  // Permissions by team: OFF (roles decide, as before) | SHADOW (both computed, differences reported) | ENFORCE.
  // Read by `authz/authz.service.ts`; anything that is not one of the three words is OFF.
  QUYEN_THEO_TO_CHE_DO: 'QUYEN_THEO_TO_CHE_DO',

  // Reminders of the processing flow: after how many civil days overdue a step is told to the heads of the parent
  // unit, and to the leadership, when the step of the flow does not say (defaults 3 and 7; 0 or empty = never).
  NHAC_VIEC_DON_DOC_CAP_TREN_NGAY: 'NHAC_VIEC_DON_DOC_CAP_TREN_NGAY',
  NHAC_VIEC_DON_DOC_LANH_DAO_NGAY: 'NHAC_VIEC_DON_DOC_LANH_DAO_NGAY',

  // Sổ Tạm đình chỉ / Sổ Đình chỉ (SPEC BR-08, BR-10, BR-13, AC-55). Read ONLY by `stay-register/stay-settings.ts`
  // (`readStaySettings`), which owns the defaults and the checks. There is no key for the deadline after a restoration:
  // that is the versioned deadline rule `THOI_HAN_PHUC_HOI` (BR-30).
  // Years of the limitation period by classification of the offence (defaults 5 / 10 / 15 / 20).
  NAM_THOI_HIEU_IT_NGHIEM_TRONG: 'NAM_THOI_HIEU_IT_NGHIEM_TRONG',
  NAM_THOI_HIEU_NGHIEM_TRONG: 'NAM_THOI_HIEU_NGHIEM_TRONG',
  NAM_THOI_HIEU_RAT_NGHIEM_TRONG: 'NAM_THOI_HIEU_RAT_NGHIEM_TRONG',
  NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG: 'NAM_THOI_HIEU_DAC_BIET_NGHIEM_TRONG',
  // Months before the end of the limitation at which the alert turns green / yellow / red (defaults 12 / 6 / 3).
  CANH_BAO_THOI_HIEU_XANH_THANG: 'CANH_BAO_THOI_HIEU_XANH_THANG',
  CANH_BAO_THOI_HIEU_VANG_THANG: 'CANH_BAO_THOI_HIEU_VANG_THANG',
  CANH_BAO_THOI_HIEU_DO_THANG: 'CANH_BAO_THOI_HIEU_DO_THANG',
  // Review period in months (default 1), days between two reminders of an expired entry (7), days an undone
  // restoration can still be taken back (7).
  KY_RA_SOAT_THANG: 'KY_RA_SOAT_THANG',
  NHAC_LAI_HET_THOI_HIEU_NGAY: 'NHAC_LAI_HET_THOI_HIEU_NGAY',
  HAN_HUY_PHUC_HOI_NGAY: 'HAN_HUY_PHUC_HOI_NGAY',

  // 16/12/2026 — the day the numbering year of EVERY number begins, `DD/MM` (default 15/12; 01/01 = calendar year).
  // Read by `document-numbers/numbering-year-setting.ts` for the 14 document-number series and the register codes.
  // Numbers only: the statistics periods stay on the calendar (owner's decision, 16/12/2026).
  NAM_DANH_SO_BAT_DAU: 'NAM_DANH_SO_BAT_DAU',

  // The one switch of the two bells about a petition and its processing unit: given to the unit, result reported.
  // 'true' | 'false'; a missing row reads as on. Read by `notifications/notification-event.service.ts`.
  THONG_BAO_DON_VI_XU_LY: 'THONG_BAO_DON_VI_XU_LY',
} as const;

export type SettingsKey = (typeof SETTINGS_KEY)[keyof typeof SETTINGS_KEY];
