/** The columns of the suspension register (AC-02), declared once: the two kinds of record differ in three of them. */
import { Link } from 'react-router-dom';
import { DateCell, SummaryCell, type ColumnDef } from '@/components/shared/ListPageShell';
import { A11Y_FOCUS_RING } from '@/constants/styles';
import { hoTen } from '@/lib/hoTen';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_LABEL } from '@/shared/enums/status-labels';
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

const column = (key: keyof typeof L.list.columns, width: string, render: Column['render']): Column => ({
  key,
  header: L.list.columns[key],
  width,
  cellClassName: CELL,
  render,
});

export function suspensionColumns(recordKind: StayRecordKind): Column[] {
  const ofCases = recordKind === StayRecordKind.CASE;
  const paths = STAY_PATHS[StayRegisterKind.SUSPENSION];
  return [
    column('code', '10rem', (r) => (
      <Link
        to={paths.view(r.id)}
        aria-label={L.list.open(r.code)}
        className={`font-medium text-blue-700 hover:underline ${A11Y_FOCUS_RING}`}
      >
        {r.code}
      </Link>
    )),
    column('crime', '12rem', (r) => (r.crime ? L.list.crime(r.crime.articleNo, r.crime.name) : NONE)),
    column('crimeAbbreviation', '8rem', (r) => text(r.crimeAbbreviation)),
    column('content', '18rem', (r) => <SummaryCell value={r.content} />),
    column('receivedOn', '8rem', (r) => <DateCell value={r.receivedOn} />),
    column('occurredOn', '8rem', (r) => <DateCell value={r.occurredOn} />),
    column('severity', '9rem', (r) => (r.severity ? CAP_DO_TOI_PHAM_LABEL[r.severity] : NONE)),
    ...(ofCases
      ? [
          column('accusedCount', '6rem', (r) => (
            <span data-testid="stay-accused-count" className="tabular-nums">
              {r._count.accused}
            </span>
          )),
          column('prosecutionDecision', '9rem', (r) =>
            decision(r.prosecutionDecisionNumber, r.prosecutionDecisionDate),
          ),
        ]
      : [
          column('assignmentDecision', '9rem', (r) =>
            decision(r.assignmentDecisionNumber, r.assignmentDecisionDate),
          ),
        ]),
    column('suspensionDecision', '9rem', (r) => decision(r.decisionNumber, r.decisionDate)),
    column('legalBasis', '16rem', (r) => legalBasis(r.legalBasisClause, r.legalBasisContent)),
    column('limitationEndsOn', '8rem', (r) => <DateCell value={r.limitationEndsOn} />),
    column('fileStatus', '10rem', (r) => text(r.fileStatus?.name)),
    column('resolutionResult', '12rem', (r) => text(r.resolutionResult?.name)),
    column('custodyTeam', '10rem', (r) => text(r.assignedTeam?.name)),
    column('custodyOfficer', '11rem', (r) => text(hoTen(r.custodyOfficer, r.custodyOfficerName ?? undefined))),
    column('lastReview', '8rem', (r) => <DateCell value={r.reviews[0]?.reviewedOn} />),
    column('status', '9rem', (r) => L.status[r.status]),
    column('note', '14rem', (r) => <SummaryCell value={r.note} />),
  ];
}
