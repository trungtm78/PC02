import { Prisma } from '@prisma/client';
import { getCatalogEntry } from '../catalog/catalog.registry';
import {
  CAP_DO_TOI_PHAM_LABEL,
  CASE_STATUS_LABEL,
  INCIDENT_STATUS_LABEL,
  KET_QUA_PHUC_HOI_VU_VIEC_LABEL,
} from '../common/constants/status-labels.constants';
import { escapeXlsxCell } from '../common/utils/xlsx-formula-escape.util';
import { hoTenCanBo } from '../common/xuat-danh-sach/dinh-dang';
import type { KhaiCotXuat } from '../common/xuat-danh-sach/xuat-danh-sach';
import { readValue } from '../common/xuat-danh-sach/xuat-day-du-model';
import {
  dayText,
  STAY_EXPORT_RESTRICTED,
  STATUS_LABEL_OF_EXPORT,
} from './xuat-danh-sach-so';

/**
 * The "Đầy đủ" Excel export of the two stay registers (SPEC AC-08): every field of an entry, its accused and its review
 * rows, for who holds `exportFull`. One sheet of entries, one of accused, one of reviews.
 *
 * Every column of the entry table is either exported below or named in `NOT_EXPORTED` with the reason: a column added
 * to the table later fails the spec until somebody decides (`xuat-so.spec.ts`). A cell the case's field policy hides from
 * the reader is the word the screen puts there, never a value; the stored copies of the cells (snapshots, search
 * shadows) are not columns of the file at all.
 */

/** What the export reads of an entry: the columns of the table named one by one, and the names behind its ids. */
export const FULL_ENTRY_SELECT = {
  id: true,
  code: true,
  register: true,
  recordKind: true,
  caseId: true,
  incidentId: true,
  source: true,
  sequenceNo: true,
  status: true,
  previousStatus: true,
  crimeAbbreviation: true,
  content: true,
  receivedOn: true,
  occurredOn: true,
  severity: true,
  assignmentDecisionNumber: true,
  assignmentDecisionDate: true,
  prosecutionDecisionNumber: true,
  prosecutionDecisionDate: true,
  decisionNumber: true,
  decisionDate: true,
  reasonCodes: true,
  legalBasisClause: true,
  legalBasisContent: true,
  limitationEndsOn: true,
  limitationMode: true,
  limitationAdjustReason: true,
  custodyOfficerName: true,
  missingInfo: true,
  missingDecision: true,
  officerUnassigned: true,
  divergesFromRecord: true,
  everLinked: true,
  expiryConfirmed: true,
  note: true,
  restoreDecisionNumber: true,
  restoreDecisionDate: true,
  restoreBasis: true,
  restoreResult: true,
  expiryDecisionNumber: true,
  expiryDecisionDate: true,
  expiryResult: true,
  expiryReason: true,
  endedAt: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  crime: { select: { articleNo: true, name: true } },
  fileStatus: { select: { name: true } },
  resolutionResult: { select: { name: true } },
  assignedTeam: { select: { name: true } },
  custodyOfficer: {
    select: { firstName: true, lastName: true, username: true },
  },
  incident: { select: { code: true } },
  case: { select: { caseCode: true } },
  createdBy: { select: { firstName: true, lastName: true, username: true } },
  mergedInto: { select: { code: true } },
  previousEntry: { select: { code: true } },
  accused: { orderBy: { position: 'asc' } },
  reviews: {
    orderBy: [{ reviewedOn: 'asc' }, { createdAt: 'asc' }],
    select: {
      reviewedOn: true,
      period: true,
      content: true,
      correctsReviewId: true,
      createdAt: true,
      id: true,
      conclusion: { select: { name: true } },
      createdBy: {
        select: { firstName: true, lastName: true, username: true },
      },
    },
  },
} satisfies Prisma.StayEntrySelect;

export type StayFullPayload = Prisma.StayEntryGetPayload<{
  select: typeof FULL_ENTRY_SELECT;
}>;

/** A row of the "Đầy đủ" file: the entry as the reader may see it, with what is hidden of it. */
export type StayFullRow = StayFullPayload & { maskedCells: string[] };

/**
 * Columns of the entry table the file does not carry, each with why. Ids and keys of links are shown as the names or
 * codes they stand for; the rest is bookkeeping of the server, or a stored copy that can hold a value the reader may not
 * see.
 */
export const NOT_EXPORTED: Readonly<Record<string, string>> = {
  incidentId: 'shown as the code of the record (column "Hồ sơ gốc")',
  caseId: 'shown as the code of the record (column "Hồ sơ gốc")',
  importBatchId: 'bookkeeping: the batch of an import',
  previousInvestigationPhase: 'bookkeeping of the status door',
  crimeId: 'shown as the article and name',
  fileStatusId: 'shown as the name',
  resolutionResultId: 'shown as the name',
  assignedTeamId: 'shown as the name of the team',
  custodyOfficerId: 'shown as the name of the officer',
  custodyOfficerName: 'shown with the officer (column "Cán bộ quản lý")',
  endSnapshot: 'stored copy: may hold a value the reader may not see',
  recordSnapshot: 'stored copy: may hold a value the reader may not see',
  mergeSnapshot: 'stored copy: may hold a value the reader may not see',
  previousEntryId: 'shown as the code of the entry',
  mergedIntoId: 'shown as the code of the entry',
  alertGeneration: 'bookkeeping of the alerts',
  alertedLevel: 'bookkeeping of the alerts',
  requestKey: 'bookkeeping against a save sent twice',
  archivedById: 'bookkeeping: who archived',
  createdById: 'shown as the name of the person',
  crimeAbbreviationBd: 'search shadow',
  contentBd: 'search shadow',
  assignmentDecisionNumberBd: 'search shadow',
  prosecutionDecisionNumberBd: 'search shadow',
  decisionNumberBd: 'search shadow',
  legalBasisClauseBd: 'search shadow',
  legalBasisContentBd: 'search shadow',
  custodyOfficerNameBd: 'search shadow',
  noteBd: 'search shadow',
  timKiemBd: 'search shadow',
};

const REGISTER_LABEL = {
  SUSPENSION: 'Sổ tạm đình chỉ',
  DISCONTINUATION: 'Sổ đình chỉ',
} as const;
const RECORD_KIND_LABEL = { INCIDENT: 'Vụ việc', CASE: 'Vụ án' } as const;
const SOURCE_LABEL = {
  MANUAL: 'Nhập tay',
  EXCEL: 'Nhập Excel',
  FROM_INCIDENT: 'Từ Vụ việc',
  FROM_CASE: 'Từ Vụ án',
  LEGACY: 'Dữ liệu cũ',
} as const;
const MODE_LABEL = {
  BY_OCCURRENCE: 'Tính từ ngày xảy ra',
  PROVISIONAL: 'Tạm tính',
  MANUAL: 'Sửa tay',
  NOT_APPLICABLE: 'Không áp dụng',
} as const;
const PERIOD_LABEL = {
  MONTH: 'Tháng',
  HALF_YEAR: '6 tháng',
  YEAR: 'Năm',
} as const;

/** The words of the catalogue of legal values `key`, by code. */
const catalogWords = (key: string): Record<string, string> => {
  const entry = getCatalogEntry(key);
  return Object.fromEntries(
    entry.kind === 'legal'
      ? entry.values.map(({ code, label }) => [code, label])
      : [],
  );
};

/**
 * The words of the codes the entry stores, by the kind of record it is about (a status, a reason or a result of a case
 * reads otherwise than of an incident).
 */
const CODE_WORDS = {
  CASE: {
    status: CASE_STATUS_LABEL as Record<string, string>,
    reason: catalogWords('LY_DO_TAM_DINH_CHI_VU_AN'),
    restoreResult: catalogWords('KET_QUA_PHUC_HOI_VU_AN'),
    // `expirationEvaluation` of the legal action `REVIEW_EXPIRY`; a case entry with no record holds what was typed.
    expiryResult: {
      EXPIRED_VERIFIED: 'Đã xác nhận hết thời hiệu',
    } as Record<string, string>,
  },
  INCIDENT: {
    status: INCIDENT_STATUS_LABEL as Record<string, string>,
    reason: catalogWords('LY_DO_TAM_DINH_CHI_VU_VIEC'),
    restoreResult: KET_QUA_PHUC_HOI_VU_VIEC_LABEL as Record<string, string>,
    // The expiry of an incident is recorded as the status the incident takes.
    expiryResult: INCIDENT_STATUS_LABEL as Record<string, string>,
  },
} as const;

/** The word of a stored code; a value with no word (typed by a person) stays as it is, escaped. */
const worded = (
  words: Readonly<Record<string, string>>,
  value: string | null,
): string =>
  value === null || value === undefined
    ? ''
    : (words[value] ?? escapeXlsxCell(value));

/** A column of the table that holds a code, printed by its word. */
const coded = (
  key: 'previousStatus' | 'restoreResult' | 'expiryResult',
  words: keyof (typeof CODE_WORDS)['CASE'],
  title: string,
  width = 24,
): FullColumn => ({
  key,
  title,
  width,
  read: (row) => worded(CODE_WORDS[row.recordKind][words], row[key]),
});

/** One column of the file: the key of the table column (or a name of its own for a shown link), what hides it. */
interface FullColumn {
  key: string;
  title: string;
  width: number;
  /** The cells of the case's field policy that hide it (default: its own key). */
  cells?: readonly string[];
  read: (row: StayFullRow) => string | number;
}

/** A stored value as the file writes it: a day as dd/mm/yyyy, the rest as the other exports do. */
const cellValue = (value: unknown): string | number =>
  value instanceof Date ? dayText(value) : readValue(value);

/** A column that prints the stored value of the table column `key` as it is. */
const plain = (
  key: Extract<keyof StayFullPayload, string>,
  title: string,
  width = 18,
): FullColumn => ({
  key,
  title,
  width,
  read: (row) => cellValue(row[key]),
});

const labelled = (
  key: 'register' | 'recordKind' | 'source' | 'status' | 'limitationMode',
  title: string,
  labels: Record<string, string>,
  width = 18,
): FullColumn => ({
  key,
  title,
  width,
  read: (row) => labels[row[key] as string] ?? '',
});

const FULL_COLUMNS: readonly FullColumn[] = [
  plain('id', 'Mã định danh', 26),
  plain('code', 'Mã', 18),
  labelled('register', 'Sổ', REGISTER_LABEL),
  labelled('recordKind', 'Loại hồ sơ', RECORD_KIND_LABEL),
  labelled('source', 'Nguồn', SOURCE_LABEL),
  labelled('status', 'Trạng thái', STATUS_LABEL_OF_EXPORT),
  plain('sequenceNo', 'Lần thứ', 8),
  coded('previousStatus', 'status', 'Trạng thái trước', 20),
  {
    key: 'crime',
    title: 'Điều luật',
    width: 26,
    read: (row) =>
      row.crime
        ? escapeXlsxCell(`Điều ${row.crime.articleNo} · ${row.crime.name}`)
        : '',
  },
  plain('crimeAbbreviation', 'Tội danh'),
  plain('content', 'Nội dung', 60),
  plain('receivedOn', 'Ngày tiếp nhận', 14),
  plain('occurredOn', 'Ngày xảy ra', 14),
  {
    key: 'severity',
    title: 'Phân loại',
    width: 12,
    read: (row) => (row.severity ? CAP_DO_TOI_PHAM_LABEL[row.severity] : ''),
  },
  plain('assignmentDecisionNumber', 'Số QĐ phân công'),
  plain('assignmentDecisionDate', 'Ngày QĐ phân công', 14),
  plain('prosecutionDecisionNumber', 'Số QĐ khởi tố vụ án'),
  plain('prosecutionDecisionDate', 'Ngày QĐ khởi tố vụ án', 14),
  plain('decisionNumber', 'Số QĐ'),
  plain('decisionDate', 'Ngày QĐ', 14),
  {
    key: 'reasonCodes',
    title: 'Lý do',
    width: 30,
    read: (row) =>
      row.reasonCodes
        .map((code) => worded(CODE_WORDS[row.recordKind].reason, code))
        .join(', '),
  },
  plain('legalBasisClause', 'Căn cứ (điểm, khoản, điều)', 30),
  plain('legalBasisContent', 'Căn cứ (nội dung)', 40),
  plain('limitationEndsOn', 'Ngày hết thời hiệu', 14),
  labelled('limitationMode', 'Cách tính thời hiệu', MODE_LABEL),
  plain('limitationAdjustReason', 'Lý do sửa thời hiệu', 30),
  {
    key: 'fileStatus',
    title: 'Tình trạng hồ sơ',
    width: 22,
    cells: [],
    read: (row) => escapeXlsxCell(row.fileStatus?.name ?? ''),
  },
  {
    key: 'resolutionResult',
    title: 'Kết quả giải quyết',
    width: 24,
    cells: [],
    read: (row) => escapeXlsxCell(row.resolutionResult?.name ?? ''),
  },
  {
    key: 'assignedTeam',
    title: 'Đơn vị lưu giữ',
    width: 24,
    read: (row) => escapeXlsxCell(row.assignedTeam?.name ?? ''),
  },
  {
    key: 'custodyOfficer',
    title: 'Cán bộ quản lý',
    width: 24,
    cells: ['custodyOfficerId', 'custodyOfficer', 'custodyOfficerName'],
    read: (row) =>
      escapeXlsxCell(
        hoTenCanBo(row.custodyOfficer) || (row.custodyOfficerName ?? ''),
      ),
  },
  plain('missingInfo', 'Thiếu thông tin', 12),
  plain('missingDecision', 'Thiếu QĐ', 12),
  plain('officerUnassigned', 'Chưa gán cán bộ', 14),
  plain('divergesFromRecord', 'Lệch với hồ sơ gốc', 14),
  plain('everLinked', 'Đã từng gắn hồ sơ', 14),
  plain('expiryConfirmed', 'Đã xác nhận hết thời hiệu', 16),
  plain('note', 'Ghi chú', 40),
  plain('restoreDecisionNumber', 'Số QĐ phục hồi'),
  plain('restoreDecisionDate', 'Ngày QĐ phục hồi', 14),
  plain('restoreBasis', 'Căn cứ phục hồi', 30),
  coded('restoreResult', 'restoreResult', 'Kết quả phục hồi'),
  plain('expiryDecisionNumber', 'Số QĐ hết thời hiệu'),
  plain('expiryDecisionDate', 'Ngày QĐ hết thời hiệu', 14),
  coded('expiryResult', 'expiryResult', 'Kết quả hết thời hiệu'),
  plain('expiryReason', 'Lý do hết thời hiệu', 30),
  plain('endedAt', 'Kết thúc lúc', 16),
  plain('archivedAt', 'Lưu trữ lúc', 16),
  {
    key: 'sourceRecord',
    title: 'Hồ sơ gốc',
    width: 20,
    cells: ['sourceCode'],
    read: (row) =>
      escapeXlsxCell(row.incident?.code ?? row.case?.caseCode ?? ''),
  },
  {
    key: 'previousEntry',
    title: 'Bản ghi trước',
    width: 18,
    cells: [],
    read: (row) => row.previousEntry?.code ?? '',
  },
  {
    key: 'mergedInto',
    title: 'Gộp vào bản ghi',
    width: 18,
    cells: [],
    read: (row) => row.mergedInto?.code ?? '',
  },
  {
    key: 'createdBy',
    title: 'Người nhập',
    width: 22,
    cells: [],
    read: (row) => escapeXlsxCell(hoTenCanBo(row.createdBy)),
  },
  plain('createdAt', 'Tạo lúc', 16),
  plain('updatedAt', 'Sửa lúc', 16),
];

/** The keys of the table the file carries as a column of its own name (the spec checks the table is covered). */
export const EXPORTED_TABLE_COLUMNS: readonly string[] = FULL_COLUMNS.map(
  ({ key }) => key,
);

/** The cell names of the case's field policy a column hides under. */
const hidingCells = (column: FullColumn): readonly string[] =>
  column.cells ?? [column.key];

/** `read`, or the word of a hidden cell: only when every cell it is read from is hidden (a half still shows). */
export const KHAI_COT_XUAT_SO_DAY_DU: readonly KhaiCotXuat<StayFullRow>[] =
  FULL_COLUMNS.map((column) => ({
    key: column.key,
    tieuDe: column.title,
    rong: column.width,
    doc: (row) => {
      const cells = hidingCells(column);
      return cells.length > 0 &&
        cells.some((cell) => row.maskedCells.includes(cell))
        ? STAY_EXPORT_RESTRICTED
        : column.read(row);
    },
  }));

/** A row of the sheet of accused: the person, and which of its decision cells the reader may not see. */
export interface FullAccusedRow extends Record<string, unknown> {
  entryCode: string;
  fullName: string;
  birthYear: number | null;
  prosecutionDecisionNumber: string | null;
  prosecutionDecisionDate: Date | null;
  stayDecisionNumber: string | null;
  stayDecisionDate: Date | null;
  hidden: string[];
}

const ACCUSED_HIDDEN_BY: Record<string, string> = {
  prosecutionDecisionNumber: 'prosecutionDecisionNumber',
  prosecutionDecisionDate: 'prosecutionDecisionDate',
  stayDecisionNumber: 'decisionNumber',
  stayDecisionDate: 'decisionDate',
};

const accusedCell =
  (field: keyof typeof ACCUSED_HIDDEN_BY) =>
  (row: Record<string, unknown>): string | number => {
    const person = row as FullAccusedRow;
    if (person.hidden.includes(ACCUSED_HIDDEN_BY[field]))
      return STAY_EXPORT_RESTRICTED;
    return cellValue(person[field]);
  };

export const COT_BI_CAN: readonly KhaiCotXuat<Record<string, unknown>>[] = [
  {
    key: 'entryCode',
    tieuDe: 'Mã bản ghi',
    rong: 18,
    doc: (row) => String(row.entryCode),
  },
  {
    key: 'fullName',
    tieuDe: 'Họ tên bị can',
    rong: 28,
    doc: (row) => readValue(row.fullName),
  },
  {
    key: 'birthYear',
    tieuDe: 'Năm sinh',
    rong: 10,
    doc: (row) => readValue(row.birthYear),
  },
  {
    key: 'prosecutionDecisionNumber',
    tieuDe: 'Số QĐ khởi tố bị can',
    rong: 22,
    doc: accusedCell('prosecutionDecisionNumber'),
  },
  {
    key: 'prosecutionDecisionDate',
    tieuDe: 'Ngày QĐ khởi tố bị can',
    rong: 16,
    doc: accusedCell('prosecutionDecisionDate'),
  },
  {
    key: 'stayDecisionNumber',
    tieuDe: 'Số QĐ TĐC bị can',
    rong: 22,
    doc: accusedCell('stayDecisionNumber'),
  },
  {
    key: 'stayDecisionDate',
    tieuDe: 'Ngày QĐ TĐC bị can',
    rong: 16,
    doc: accusedCell('stayDecisionDate'),
  },
];

/** The accused of an entry for the sheet, each marked with the cells the reader may not see. */
export function accusedRowsOf(row: StayFullRow): FullAccusedRow[] {
  return row.accused.map((person) => ({
    entryCode: row.code,
    fullName: person.fullName,
    birthYear: person.birthYear,
    prosecutionDecisionNumber: person.prosecutionDecisionNumber,
    prosecutionDecisionDate: person.prosecutionDecisionDate,
    stayDecisionNumber: person.stayDecisionNumber,
    stayDecisionDate: person.stayDecisionDate,
    hidden: row.maskedCells,
  }));
}

const textOf = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export const COT_RA_SOAT: readonly KhaiCotXuat<Record<string, unknown>>[] = [
  {
    key: 'entryCode',
    tieuDe: 'Mã bản ghi',
    rong: 18,
    doc: (row) => String(row.entryCode),
  },
  {
    key: 'reviewedOn',
    tieuDe: 'Ngày rà soát',
    rong: 14,
    doc: (row) => dayText(row.reviewedOn as Date),
  },
  {
    key: 'period',
    tieuDe: 'Kỳ',
    rong: 10,
    doc: (row) => PERIOD_LABEL[row.period as keyof typeof PERIOD_LABEL] ?? '',
  },
  {
    key: 'conclusion',
    tieuDe: 'Kết luận',
    rong: 24,
    doc: (row) => escapeXlsxCell(textOf(row.conclusion)),
  },
  {
    key: 'content',
    tieuDe: 'Nội dung',
    rong: 50,
    doc: (row) => escapeXlsxCell(textOf(row.content)),
  },
  {
    key: 'correction',
    tieuDe: 'Đính chính',
    rong: 12,
    doc: (row) => (row.correction ? 'Có' : ''),
  },
  {
    key: 'by',
    tieuDe: 'Người ghi',
    rong: 22,
    doc: (row) => escapeXlsxCell(textOf(row.by)),
  },
];

/** The review rows of an entry for the sheet. */
export function reviewRowsOf(row: StayFullRow): Record<string, unknown>[] {
  return row.reviews.map((review) => ({
    entryCode: row.code,
    reviewedOn: review.reviewedOn,
    period: review.period,
    conclusion: review.conclusion?.name ?? '',
    content: review.content ?? '',
    correction: review.correctsReviewId !== null,
    by: hoTenCanBo(review.createdBy),
  }));
}
