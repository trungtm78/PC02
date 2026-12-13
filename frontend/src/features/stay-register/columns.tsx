/**
 * The columns of the suspension register (AC-02), declared once: the two kinds of record differ in three of them.
 * Every column but the code can be hidden (AC-03). The first click on a header sorts ascending (SDC-01-05).
 */
import { Link } from 'react-router-dom';
import { DateCell, SummaryCell, type ColumnDef } from '@/components/shared/ListPageShell';
import { A11Y_FOCUS_RING } from '@/constants/styles';
import { hoTen } from '@/lib/hoTen';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_LABEL } from '@/shared/enums/status-labels';
import { AccusedCountCell } from './components/AccusedCountCell';
import { LimitationCell } from './components/LimitationCell';
import { STAY_PATHS } from './menu';
import type { StayListItem } from './types';

const CELL = 'px-3 py-3 align-top';
const NONE = '—';

const text = (value: string | null | undefined) => value || NONE;

/** "Số, ngày" of a decision, one above the other. */
function decision(number: string | null, date: string | null) {
  if (!number && !date) return NONE;
  return (
    <div className="flex flex-col gap-0.5">
      {number && <span>{number}</span>}
      {date && <DateCell value={date} />}
    </div>
  );
}

/** "Điểm, khoản, điều" and its content. */
function legalBasis(clause: string | null, content: string | null) {
  if (!clause && !content) return NONE;
  return (
    <div className="flex flex-col gap-0.5">
      {clause && <span className="font-medium">{clause}</span>}
      {content && <SummaryCell value={content} />}
    </div>
  );
}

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

export function suspensionColumns(recordKind: StayRecordKind): Column[] {
  const ofCases = recordKind === StayRecordKind.CASE;
  const paths = STAY_PATHS[StayRegisterKind.SUSPENSION];
  return [
    column('code', '10rem', { sortKey: 'code', timKiem: 'ma' }, (r) => (
      <Link
        to={paths.view(r.id)}
        aria-label={L.list.open(r.code)}
        className={`font-medium text-blue-700 hover:underline ${A11Y_FOCUS_RING}`}
      >
        {r.code}
      </Link>
    )),
    column('crime', '12rem', { timKiem: 'dieuLuat' }, (r) =>
      r.crime ? L.list.crime(r.crime.articleNo, r.crime.name) : NONE,
    ),
    column('crimeAbbreviation', '8rem', { timKiem: 'toiDanh' }, (r) => text(r.crimeAbbreviation)),
    column('content', '18rem', { timKiem: 'noiDung' }, (r) => <SummaryCell value={r.content} />),
    column('receivedOn', '8rem', { sortKey: 'receivedOn', timKiem: 'ngayTiepNhan' }, (r) => (
      <DateCell value={r.receivedOn} />
    )),
    column('occurredOn', '8rem', { sortKey: 'occurredOn', timKiem: 'ngayXayRa' }, (r) => (
      <DateCell value={r.occurredOn} />
    )),
    column('severity', '9rem', { sortKey: 'severity', timKiem: 'phanLoai' }, (r) =>
      r.severity ? CAP_DO_TOI_PHAM_LABEL[r.severity] : NONE,
    ),
    ...(ofCases
      ? [
          column('accusedCount', '6rem', { timKiem: 'biCan' }, (r) => <AccusedCountCell entry={r} />),
          column(
            'prosecutionDecision',
            '9rem',
            { sortKey: 'prosecutionDecisionDate', timKiem: ['soQDKhoiTo', 'ngayQDKhoiTo'] },
            (r) => decision(r.prosecutionDecisionNumber, r.prosecutionDecisionDate),
          ),
        ]
      : [
          column(
            'assignmentDecision',
            '9rem',
            { sortKey: 'assignmentDecisionDate', timKiem: ['soQDPhanCong', 'ngayQDPhanCong'] },
            (r) => decision(r.assignmentDecisionNumber, r.assignmentDecisionDate),
          ),
        ]),
    column('suspensionDecision', '9rem', { sortKey: 'decisionDate', timKiem: ['soQuyetDinh', 'ngayQuyetDinh'] }, (r) =>
      decision(r.decisionNumber, r.decisionDate),
    ),
    column('legalBasis', '16rem', { timKiem: ['canCuDieuLuat', 'canCuNoiDung'] }, (r) =>
      legalBasis(r.legalBasisClause, r.legalBasisContent),
    ),
    column('limitationEndsOn', '12rem', { sortKey: 'limitationEndsOn', timKiem: 'thoiHieu' }, (r) => (
      <LimitationCell row={r} />
    )),
    column('fileStatus', '10rem', { timKiem: 'tinhTrangHoSo' }, (r) => text(r.fileStatus?.name)),
    column('resolutionResult', '12rem', { timKiem: 'ketQuaGiaiQuyet' }, (r) => text(r.resolutionResult?.name)),
    column('custodyTeam', '10rem', { timKiem: 'donViLuuGiu' }, (r) => text(r.assignedTeam?.name)),
    column('custodyOfficer', '11rem', { timKiem: ['canBoQuanLy', 'canBoGhiTay'] }, (r) =>
      text(hoTen(r.custodyOfficer, r.custodyOfficerName ?? undefined)),
    ),
    column('lastReview', '8rem', {}, (r) => <DateCell value={r.reviews[0]?.reviewedOn} />),
    column('status', '9rem', { sortKey: 'status', timKiem: 'trangThai' }, (r) => L.status[r.status]),
    column('note', '14rem', { timKiem: 'ghiChu' }, (r) => <SummaryCell value={r.note} />),
  ];
}
