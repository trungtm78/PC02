/**
 * The three directory types of the suspension / discontinuation register (SPEC 7.1, AC-06), and the values they start
 * with. One source: the full directory seed, the migration that fills a server whose deploy does not run that seed, and
 * the register's own checks that a chosen item is of the right type all read these.
 *
 * The type codes are WIRE FORMAT: `Directory.type` of every row, and what the Directories screen groups by. They are
 * never renamed without a migration of the rows.
 */
export const STAY_DIRECTORY_TYPE = {
  /** "Tình trạng hồ sơ": the condition of the paper file (cell of an entry). */
  FILE_STATUS: 'STAY_FILE_STATUS',
  /** "Kết quả giải quyết" of the register (cell of an entry). */
  RESOLUTION_RESULT: 'STAY_RESOLUTION_RESULT',
  /** "Kết luận rà soát": what a periodic review concluded. */
  REVIEW_CONCLUSION: 'STAY_REVIEW_CONCLUSION',
} as const;

export type StayDirectoryType =
  (typeof STAY_DIRECTORY_TYPE)[keyof typeof STAY_DIRECTORY_TYPE];

export const STAY_DIRECTORY_TYPES: readonly string[] =
  Object.values(STAY_DIRECTORY_TYPE);

/** A row of the seed: the same shape as the rows of the full directory seed, plus the kinds of record it serves. */
export interface StayDirectoryRow {
  type: StayDirectoryType;
  code: string;
  name: string;
  order: number;
  /**
   * Only "Kết quả giải quyết" has one: `recordKinds` names the kinds of record (`StayRecordKind`) the item is offered
   * for. An item without it (one an administrator adds) is offered for every kind.
   */
  metadata?: { recordKinds: Array<'INCIDENT' | 'CASE'> };
}

type KindsMetadata = NonNullable<StayDirectoryRow['metadata']>;
const INCIDENT_ONLY: KindsMetadata = { recordKinds: ['INCIDENT'] };
const CASE_ONLY: KindsMetadata = { recordKinds: ['CASE'] };
const BOTH_KINDS: KindsMetadata = { recordKinds: ['INCIDENT', 'CASE'] };

export const STAY_DIRECTORY_DATA: readonly StayDirectoryRow[] = [
  // Tình trạng hồ sơ
  {
    type: STAY_DIRECTORY_TYPE.FILE_STATUS,
    code: 'KIEM_DIEN',
    name: 'Kiểm diện',
    order: 1,
  },
  {
    type: STAY_DIRECTORY_TYPE.FILE_STATUS,
    code: 'CHUA_KIEM_DIEN',
    name: 'Chưa kiểm diện',
    order: 2,
  },
  { type: STAY_DIRECTORY_TYPE.FILE_STATUS, code: 'MAT', name: 'Mất', order: 3 },

  // Kết quả giải quyết của sổ: the set of an incident, the set of a case; the two shared items once, for both kinds.
  {
    type: STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
    code: 'KHOI_TO_VU_AN',
    name: 'Khởi tố vụ án',
    order: 1,
    metadata: INCIDENT_ONLY,
  },
  {
    type: STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
    code: 'KHONG_KHOI_TO',
    name: 'Không khởi tố',
    order: 2,
    metadata: INCIDENT_ONLY,
  },
  {
    type: STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
    code: 'KET_LUAN_DIEU_TRA',
    name: 'Kết luận điều tra',
    order: 3,
    metadata: CASE_ONLY,
  },
  {
    type: STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
    code: 'DINH_CHI',
    name: 'Đình chỉ',
    order: 4,
    metadata: CASE_ONLY,
  },
  {
    type: STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
    code: 'DANG_XAC_MINH',
    name: 'Đang xác minh',
    order: 5,
    metadata: BOTH_KINDS,
  },
  {
    type: STAY_DIRECTORY_TYPE.RESOLUTION_RESULT,
    code: 'CHUYEN_NOI_BO_PC02',
    name: 'Chuyển nội bộ PC02',
    order: 6,
    metadata: BOTH_KINDS,
  },

  // Kết luận rà soát
  {
    type: STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
    code: 'TIEP_TUC_TDC',
    name: 'Tiếp tục TĐC',
    order: 1,
  },
  {
    type: STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
    code: 'DE_XUAT_PHUC_HOI',
    name: 'Đề xuất phục hồi',
    order: 2,
  },
  {
    type: STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
    code: 'DE_XUAT_DINH_CHI',
    name: 'Đề xuất đình chỉ',
    order: 3,
  },
  {
    type: STAY_DIRECTORY_TYPE.REVIEW_CONCLUSION,
    code: 'KHAC',
    name: 'Khác',
    order: 4,
  },
];
