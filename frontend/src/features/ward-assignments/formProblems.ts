/** What is wrong with block 1 before it is sent: each problem named by its field (`data-testid`), in screen order. Pure. */
import { wardAssignments as L } from '@/locales/wardAssignments.vi';
import { badBirthYearRows, type WardFormState } from './formModel';

const F = L.form.fields;

export interface FieldProblem {
  testId: string;
  message: string;
}

export interface ProblemContext {
  /** `submit`: everything a submission needs too. `save`: a draft may be incomplete, not wrong. */
  to: 'save' | 'submit';
  /** The person chooses the ward unit (it is not their own). */
  needsUnit: boolean;
  intake: boolean;
  /** Today in Viet Nam, `YYYY-MM-DD`. */
  today: string;
}

export const birthYearTestId = (row: number): string => `ward-subject-birth-${row}`;

export function fieldProblems(form: WardFormState, { to, needsUnit, intake, today }: ProblemContext): FieldProblem[] {
  const out: FieldProblem[] = [];
  const add = (wrong: boolean, testId: string, message: string) => {
    if (wrong) out.push({ testId, message });
  };
  const need = (missing: boolean, testId: string, label: string) => add(to === 'submit' && missing, testId, L.form.required(label));
  // Without a unit not even a draft can be kept.
  add(needsUnit && !form.assignedTeamId, 'ward-unit', L.form.required(F.unit));
  if (form.kind === 'REASSIGN') {
    need(!form.previousAssignmentId, intake ? 'ward-previous-code' : 'ward-previous', F.previous);
    need(!form.reassignReason.trim(), 'ward-reassign-reason', F.reassignReason);
  }
  need(!form.crimeId && !form.crimeOther.trim(), 'ward-crime', F.crime);
  need(!form.summary.trim(), 'ward-summary', F.summary);
  need(!form.content.trim(), 'ward-content', F.content);
  add(form.discoveredOn > today, 'ward-discovered-on', L.errors.WARD_DISCOVERED_IN_FUTURE);
  need(!form.place.trim(), 'ward-place', F.place);
  need(!form.subjectsUnknown && form.subjects.every((s) => !s.fullName?.trim()), 'ward-subjects', F.subjects);
  for (const row of badBirthYearRows(form)) add(true, birthYearTestId(row), L.form.subjects.badBirthYear(row));
  need(!form.proposedInvestigatorId, 'ward-proposed-investigator', F.proposedInvestigator);
  need(!form.entryOfficerName.trim(), 'ward-entry-officer', F.entryOfficerName);
  // The shared desk is nobody's own account: who entered the request is known by the name and the phone typed.
  need(intake && !form.entryOfficerPhone.trim(), 'ward-entry-phone', F.entryOfficerPhone);
  return out;
}
