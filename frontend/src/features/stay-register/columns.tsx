/**
 * The columns of the stay registers (AC-02, AC-10), declared once: the two kinds of record differ in three of them, and
 * the discontinuation register (cases only) words its decision as "QĐ đình chỉ". Every column but the code can be
 * hidden (AC-03). The first click on a header sorts ascending (SDC-01-05).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DateCell, SummaryCell, type ColumnDef } from '@/components/shared/ListPageShell';
import { A11Y_FOCUS_RING } from '@/constants/styles';
import { hoTen } from '@/lib/hoTen';
import { stayDiscontinuation } from '@/locales/stayDiscontinuation.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterLifecycle } from '@/locales/stayRegisterLifecycle.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_LABEL } from '@/shared/enums/status-labels';
import { AccusedCountCell } from './components/AccusedCountCell';
import { LimitationCell } from './components/LimitationCell';
import { STAY_PATHS } from './menu';
import { pendingActionLabel } from './pendingActionLabel';
import type { StayListItem } from './types';
import { unitName } from './unitName';

const CELL = 'px-3 py-3 align-top';
const NONE = '—';

const text = (value: string | null | undefined) => value || NONE;

const RESTRICTED = <span className="text-slate-500">{L.restricted}</span>;

/** `render`, or "Hạn chế" when the case's field policy hides the cell from this person: never an empty cell. */
const unlessHidden =
  (cell: string, render: (row: StayListItem) => ReactNode) =>
  (row: StayListItem): ReactNode =>
    row.maskedCells.includes(cell) ? RESTRICTED : render(row);

/** Two cells one above the other; a hidden one says so, once when both are. */
function pair(
  row: StayListItem,
  [firstCell, first]: [string, ReactNode],
  [secondCell, second]: [string, ReactNode],
) {
  const hidesFirst = row.maskedCells.includes(firstCell);
  const hidesSecond = row.maskedCells.includes(secondCell);
  if (hidesFirst && hidesSecond) return RESTRICTED;
  const top = hidesFirst ? RESTRICTED : first;
  const bottom = hidesSecond ? RESTRICTED : second;
  if (!top && !bottom) return NONE;
  return (
    <div className="flex flex-col gap-0.5">
      {top}
      {bottom}
    </div>
  );
}

/** "Số, ngày" of a decision. */
const decision = (
  row: StayListItem,
  cells: [string, string],
  number: string | null,
  date: string | null,
) => pair(row, [cells[0], number && <span>{number}</span>], [cells[1], date && <DateCell value={date} />]);

/** "Điểm, khoản, điều" and its content. */
const legalBasis = (row: StayListItem) =>
  pair(
    row,
    ['legalBasisClause', row.legalBasisClause && <span className="font-medium">{row.legalBasisClause}</span>],
    ['legalBasisContent', row.legalBasisContent && <SummaryCell value={row.legalBasisContent} />],
  );

type Column = ColumnDef<StayListItem>;

/** The server's sort key of a column (`STAY_SORT_FIELDS`) and the search tags over it (`TIM_KIEM_SO_TAM_DINH_CHI`). */
type Behaviour = Pick<Column, 'sortKey' | 'timKiem'>;

const column = (
  key: keyof typeof L.list.columns,
  width: string,
  behaviour: Behaviour,
  render: Column['render'],
): Column => ({
  key,
  header: L.list.columns[key],
  width,
  cellClassName: CELL,
  render,
  ...behaviour,
  ...(behaviour.sortKey && { sortFirst: 'asc' as const }),
  ...(key !== 'code' && { optional: 'show' as const }),
});

function stayColumns(register: StayRegisterKind, recordKind: StayRecordKind): Column[] {
  const ofCases = recordKind === StayRecordKind.CASE;
  const paths = STAY_PATHS[register];
  const columns: Column[] = [
    column('code', '10rem', { sortKey: 'code', timKiem: 'ma' }, (r) => (
      <Link
        to={paths.view(r.id)}
        aria-label={L.list.open(r.code)}
        className={`font-medium text-blue-700 hover:underline ${A11Y_FOCUS_RING}`}
      >
        {r.code}
      </Link>
    )),
    column(
      'crime',
      '12rem',
      { timKiem: 'dieuLuat' },
      unlessHidden('crime', (r) => (r.crime ? L.list.crime(r.crime.articleNo, r.crime.name) : NONE)),
    ),
    column(
      'crimeAbbreviation',
      '8rem',
      { timKiem: 'toiDanh' },
      unlessHidden('crimeAbbreviation', (r) => text(r.crimeAbbreviation)),
    ),
    column(
      'content',
      '18rem',
      { timKiem: 'noiDung' },
      unlessHidden('content', (r) => <SummaryCell value={r.content} />),
    ),
    column('receivedOn', '8rem', { sortKey: 'receivedOn', timKiem: 'ngayTiepNhan' }, (r) => (
      <DateCell value={r.receivedOn} />
    )),
    column(
      'occurredOn',
      '8rem',
      { sortKey: 'occurredOn', timKiem: 'ngayXayRa' },
      unlessHidden('occurredOn', (r) => <DateCell value={r.occurredOn} />),
    ),
    column(
      'severity',
      '9rem',
      { sortKey: 'severity', timKiem: 'phanLoai' },
      unlessHidden('severity', (r) => (r.severity ? CAP_DO_TOI_PHAM_LABEL[r.severity] : NONE)),
    ),
    ...(ofCases
      ? [
          column('accusedCount', '6rem', { timKiem: 'biCan' }, (r) => <AccusedCountCell entry={r} />),
          column(
            'prosecutionDecision',
            '9rem',
            { sortKey: 'prosecutionDecisionDate', timKiem: ['soQDKhoiTo', 'ngayQDKhoiTo'] },
            (r) =>
              decision(
                r,
                ['prosecutionDecisionNumber', 'prosecutionDecisionDate'],
                r.prosecutionDecisionNumber,
                r.prosecutionDecisionDate,
              ),
          ),
        ]
      : [
          column(
            'assignmentDecision',
            '9rem',
            { sortKey: 'assignmentDecisionDate', timKiem: ['soQDPhanCong', 'ngayQDPhanCong'] },
            (r) =>
              decision(
                r,
                ['assignmentDecisionNumber', 'assignmentDecisionDate'],
                r.assignmentDecisionNumber,
                r.assignmentDecisionDate,
              ),
          ),
        ]),
    column('suspensionDecision', '9rem', { sortKey: 'decisionDate', timKiem: ['soQuyetDinh', 'ngayQuyetDinh'] }, (r) =>
      decision(r, ['decisionNumber', 'decisionDate'], r.decisionNumber, r.decisionDate),
    ),
    column('legalBasis', '16rem', { timKiem: ['canCuDieuLuat', 'canCuNoiDung'] }, legalBasis),
    column(
      'limitationEndsOn',
      '12rem',
      { sortKey: 'limitationEndsOn', timKiem: 'thoiHieu' },
      unlessHidden('limitationEndsOn', (r) => <LimitationCell row={r} />),
    ),
    column('fileStatus', '10rem', { timKiem: 'tinhTrangHoSo' }, (r) => text(r.fileStatus?.name)),
    column('resolutionResult', '12rem', { timKiem: 'ketQuaGiaiQuyet' }, (r) => text(r.resolutionResult?.name)),
    column(
      'custodyTeam',
      '10rem',
      { timKiem: 'donViLuuGiu' },
      unlessHidden('assignedTeamId', (r) => text(unitName(r.assignedTeam))),
    ),
    column(
      'custodyOfficer',
      '11rem',
      { timKiem: ['canBoQuanLy', 'canBoGhiTay'] },
      unlessHidden('custodyOfficerId', (r) => text(hoTen(r.custodyOfficer, r.custodyOfficerName ?? undefined))),
    ),
    column('lastReview', '8rem', {}, (r) => (
      <div className="flex flex-col items-start gap-1">
        <DateCell value={r.reviews[0]?.reviewedOn} />
        {r.reviewOverdue && (
          <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-800">
            {L.list.cards.reviewOverdue}
          </span>
        )}
      </div>
    )),
    column('status', '9rem', { sortKey: 'status', timKiem: 'trangThai' }, (r) => (
      <div className="flex flex-col items-start gap-1">
        <span>{L.status[r.status]}</span>
        {r.pendingAction && (
          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-900">
            {pendingActionLabel(r.pendingAction)}
          </span>
        )}
        {r.divergesFromRecord && (
          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-900">
            {stayRegisterLifecycle.banner.flag}
          </span>
        )}
      </div>
    )),
    column('note', '14rem', { timKiem: 'ghiChu' }, (r) => <SummaryCell value={r.note} />),
  ];
  // The one column worded by the register: the decision that put the record in it.
  return register === StayRegisterKind.DISCONTINUATION
    ? columns.map((c) => (c.key === 'suspensionDecision' ? { ...c, header: stayDiscontinuation.list.decision } : c))
    : columns;
}

/** The columns of the suspension register: those of incidents or of cases, by the tab. */
export const suspensionColumns = (recordKind: StayRecordKind): Column[] =>
  stayColumns(StayRegisterKind.SUSPENSION, recordKind);

/** The columns of the discontinuation register: those of cases (only cases are discontinued, BR-01). */
export const discontinuationColumns = (): Column[] =>
  stayColumns(StayRegisterKind.DISCONTINUATION, StayRecordKind.CASE);
