import {
  StayAlertLevel,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
} from '@prisma/client';
import { CAP_DO_TOI_PHAM_LABEL } from '../common/constants/status-labels.constants';
import { escapeXlsxCell } from '../common/utils/xlsx-formula-escape.util';
import { hoTenCanBo } from '../common/xuat-danh-sach/dinh-dang';
import type { KhaiCotXuat } from '../common/xuat-danh-sach/xuat-danh-sach';
import type { AlertAssessment } from './alert-level';
import type { StayListItem } from './stay-entry-query.service';

/**
 * The columns of the "Danh sách" Excel export of the two stay registers (SPEC AC-08): the columns of the list, in its
 * words, one `key` for one column of `frontend/src/features/stay-register/columns.tsx` (a gate compares the two sets), so
 * "the columns shown" means one thing on both sides.
 *
 * A row is read as the list shows it: after the case's field policy has blanked what the reader may not see, a hidden
 * cell is the word the screen puts there ("Hạn chế"), never an empty cell. Text a spreadsheet would run (`=`, `+`, `-`,
 * `@`) is escaped.
 */

/** A row of the list as the export reads it: the list's columns, what is hidden of them, and the alert of BR-10. */
export type StayExportRow = StayListItem & {
  /** The cells (names of the columns of the entry) the case's field policy hides from the reader. */
  maskedCells: string[];
  alert: AlertAssessment | null;
};

/** What the screen shows in a cell the reader may not see (`stayRegister.vi.ts`, `restricted`). */
export const STAY_EXPORT_RESTRICTED = 'Hạn chế';

/** "Trạng thái" as the list words it. */
export const STATUS_LABEL_OF_EXPORT: Record<StayEntryStatus, string> = {
  [StayEntryStatus.ACTIVE]: 'Đang hiệu lực',
  [StayEntryStatus.RESTORED]: 'Đã phục hồi',
  [StayEntryStatus.EXPIRED]: 'Hết thời hiệu',
  [StayEntryStatus.MOVED_TO_DISCONTINUATION]: 'Chuyển đình chỉ',
  [StayEntryStatus.MERGED]: 'Đã gộp',
  [StayEntryStatus.RECONCILED]: 'Đóng do đối soát',
};

const ALERT_LABEL: Record<StayAlertLevel, string> = {
  [StayAlertLevel.NONE]: '',
  [StayAlertLevel.GREEN]: 'Xanh',
  [StayAlertLevel.YELLOW]: 'Vàng',
  [StayAlertLevel.RED]: 'Đỏ',
  [StayAlertLevel.EXPIRED]: 'Đã hết thời hiệu',
};

/** "còn 2 tháng 3 ngày", "hôm nay là ngày cuối", "Đã hết 12 ngày": as `LimitationCell` words the level. */
function alertWords({ level, timeLeft }: AlertAssessment): string {
  if (timeLeft.kind === 'OVERDUE') return `Đã hết ${timeLeft.days} ngày`;
  const left =
    timeLeft.months || timeLeft.days
      ? `còn ${[
          timeLeft.months ? `${timeLeft.months} tháng` : '',
          timeLeft.days ? `${timeLeft.days} ngày` : '',
        ]
          .filter(Boolean)
          .join(' ')}`
      : 'hôm nay là ngày cuối';
  return `${ALERT_LABEL[level]} · ${left}`;
}

/** A day as dd/mm/yyyy, as the screen writes it (the cells are calendar days or instants read in Việt Nam). */
export const dayText = (value: Date | string | null | undefined): string =>
  value
    ? new Date(value).toLocaleDateString('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
      })
    : '';

const text = (value: string | null | undefined): string =>
  escapeXlsxCell(value ?? '');

/** `read`, or the word of a hidden cell when the policy hides `cell` (or any of `cells`) from the reader. */
const unlessHidden =
  (cells: string | readonly string[], read: (row: StayExportRow) => string) =>
  (row: StayExportRow): string =>
    ([] as string[])
      .concat(cells)
      .every((cell) => row.maskedCells.includes(cell))
      ? STAY_EXPORT_RESTRICTED
      : read(row);

/** "number ↵ date" of a decision, each half hidden on its own. */
function decision(
  row: StayExportRow,
  [numberCell, dateCell]: [string, string],
  number: string | null,
  date: Date | null,
): string {
  const parts = [
    row.maskedCells.includes(numberCell)
      ? STAY_EXPORT_RESTRICTED
      : text(number),
    row.maskedCells.includes(dateCell) ? STAY_EXPORT_RESTRICTED : dayText(date),
  ];
  return parts.filter((part) => part !== '').join('\n');
}

function limitation(row: StayExportRow): string {
  if (row.limitationMode === StayLimitationMode.NOT_APPLICABLE)
    return 'Không áp dụng';
  if (!row.limitationEndsOn) return 'Chưa đủ dữ liệu';
  const words = [
    dayText(row.limitationEndsOn),
    row.alert && row.alert.level !== StayAlertLevel.NONE
      ? alertWords(row.alert)
      : '',
    row.limitationMode === StayLimitationMode.PROVISIONAL ? 'Tạm tính' : '',
  ];
  return words.filter((part) => part !== '').join('\n');
}

const officerOf = (row: StayExportRow): string =>
  text(hoTenCanBo(row.custodyOfficer) || row.custodyOfficerName);

/** The one column of the list that reads differently in the discontinuation register: the decision of that register. */
const DECISION_TITLE: Record<StayRegisterKind, string> = {
  [StayRegisterKind.SUSPENSION]: 'QĐ TĐC',
  [StayRegisterKind.DISCONTINUATION]: 'QĐ đình chỉ',
};

/** Which kind of record a column belongs to when it does not belong to both. */
const COLUMN_OF_KIND: Partial<Record<string, StayRecordKind>> = {
  accusedCount: StayRecordKind.CASE,
  prosecutionDecision: StayRecordKind.CASE,
  assignmentDecision: StayRecordKind.INCIDENT,
};

/**
 * The columns of the export, by the `key` of the column of the list. Declared once; `exportColumnsOf` picks the ones of
 * a register and a kind of record.
 */
export const KHAI_COT_XUAT_SO_TAM_DINH_CHI: readonly KhaiCotXuat<StayExportRow>[] =
  [
    { key: 'code', tieuDe: 'Mã', rong: 16, doc: (d) => d.code },
    {
      key: 'crime',
      tieuDe: 'Điều luật',
      rong: 24,
      doc: unlessHidden('crime', (d) =>
        d.crime ? text(`Điều ${d.crime.articleNo} · ${d.crime.name}`) : '',
      ),
    },
    {
      key: 'crimeAbbreviation',
      tieuDe: 'Tội danh',
      rong: 16,
      doc: unlessHidden('crimeAbbreviation', (d) => text(d.crimeAbbreviation)),
    },
    {
      key: 'content',
      tieuDe: 'Nội dung',
      rong: 60,
      doc: unlessHidden('content', (d) => text(d.content)),
    },
    {
      key: 'receivedOn',
      tieuDe: 'Ngày tiếp nhận',
      rong: 14,
      doc: (d) => dayText(d.receivedOn),
    },
    {
      key: 'occurredOn',
      tieuDe: 'Ngày xảy ra',
      rong: 14,
      doc: unlessHidden('occurredOn', (d) => dayText(d.occurredOn)),
    },
    {
      key: 'severity',
      tieuDe: 'Phân loại',
      rong: 16,
      doc: unlessHidden('severity', (d) =>
        d.severity ? CAP_DO_TOI_PHAM_LABEL[d.severity] : '',
      ),
    },
    {
      key: 'accusedCount',
      tieuDe: 'Số bị can',
      rong: 10,
      doc: (d) => d._count.accused,
    },
    {
      key: 'prosecutionDecision',
      tieuDe: 'QĐ khởi tố vụ án',
      rong: 20,
      doc: (d) =>
        decision(
          d,
          ['prosecutionDecisionNumber', 'prosecutionDecisionDate'],
          d.prosecutionDecisionNumber,
          d.prosecutionDecisionDate,
        ),
    },
    {
      key: 'assignmentDecision',
      tieuDe: 'QĐ phân công',
      rong: 20,
      doc: (d) =>
        decision(
          d,
          ['assignmentDecisionNumber', 'assignmentDecisionDate'],
          d.assignmentDecisionNumber,
          d.assignmentDecisionDate,
        ),
    },
    {
      key: 'suspensionDecision',
      tieuDe: DECISION_TITLE.SUSPENSION,
      rong: 20,
      doc: (d) =>
        decision(
          d,
          ['decisionNumber', 'decisionDate'],
          d.decisionNumber,
          d.decisionDate,
        ),
    },
    {
      key: 'legalBasis',
      tieuDe: 'Căn cứ',
      rong: 36,
      doc: (d) =>
        [
          d.maskedCells.includes('legalBasisClause')
            ? STAY_EXPORT_RESTRICTED
            : text(d.legalBasisClause),
          d.maskedCells.includes('legalBasisContent')
            ? STAY_EXPORT_RESTRICTED
            : text(d.legalBasisContent),
        ]
          .filter((part) => part !== '')
          .join('\n'),
    },
    {
      key: 'limitationEndsOn',
      tieuDe: 'Thời hiệu',
      rong: 26,
      doc: unlessHidden('limitationEndsOn', limitation),
    },
    {
      key: 'fileStatus',
      tieuDe: 'Tình trạng hồ sơ',
      rong: 20,
      doc: (d) => text(d.fileStatus?.name),
    },
    {
      key: 'resolutionResult',
      tieuDe: 'Kết quả giải quyết',
      rong: 24,
      doc: (d) => text(d.resolutionResult?.name),
    },
    {
      key: 'custodyTeam',
      tieuDe: 'Đơn vị lưu giữ',
      rong: 22,
      doc: unlessHidden('assignedTeamId', (d) => text(d.assignedTeam?.name)),
    },
    {
      key: 'custodyOfficer',
      tieuDe: 'Cán bộ quản lý',
      rong: 22,
      doc: unlessHidden('custodyOfficerId', officerOf),
    },
    {
      key: 'lastReview',
      tieuDe: 'Rà soát gần nhất',
      rong: 16,
      doc: (d) => dayText(d.reviews[0]?.reviewedOn),
    },
    {
      key: 'status',
      tieuDe: 'Trạng thái',
      rong: 18,
      doc: (d) => STATUS_LABEL_OF_EXPORT[d.status],
    },
    { key: 'note', tieuDe: 'Ghi chú', rong: 36, doc: (d) => text(d.note) },
  ];

/** The columns of a register and a kind of record, in the order of the list (a column the kind has not is not offered). */
export function exportColumnsOf(
  register: StayRegisterKind,
  recordKind: StayRecordKind,
): KhaiCotXuat<StayExportRow>[] {
  return KHAI_COT_XUAT_SO_TAM_DINH_CHI.filter(
    ({ key }) =>
      COLUMN_OF_KIND[key] === undefined || COLUMN_OF_KIND[key] === recordKind,
  ).map((column) =>
    column.key === 'suspensionDecision'
      ? { ...column, tieuDe: DECISION_TITLE[register] }
      : column,
  );
}
