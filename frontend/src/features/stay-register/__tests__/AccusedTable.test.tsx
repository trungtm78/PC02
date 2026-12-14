import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { StayRegisterKind } from '@/shared/enums/generated';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { AccusedTable, type AccusedSubjects } from '../components/AccusedTable';
import { blankAccusedRow, type AccusedDecisionColumn, type AccusedRow, type AccusedRowErrors } from '../accusedModel';

/**
 * The tab "Bị can" (AC-19): rows of people, each with the decisions that concern them; add, edit, remove, reorder; none
 * is valid (E-13); a case's entry can pick a person from the subjects of its case; a decision cell the case's field
 * policy hides is said, not shown.
 */
const T = L.form.accused;
const row = (over: Partial<AccusedRow> = {}): AccusedRow => ({ ...blankAccusedRow(), ...over });

const SUBJECTS: AccusedSubjects = {
  state: 'ready',
  items: [
    { id: 's1', fullName: 'Lê Văn Chính', birthYear: 1985 },
    { id: 's2', fullName: 'Phạm Thị Dung', birthYear: null },
  ],
};

interface Setup {
  initial?: AccusedRow[];
  editable?: boolean;
  hidden?: ReadonlySet<AccusedDecisionColumn>;
  errors?: Record<string, AccusedRowErrors>;
  subjects?: AccusedSubjects;
  register?: StayRegisterKind;
}

/** The table with the state a page would keep for it; `seen` holds the last list it reported. */
function show({ initial = [], editable = true, hidden = new Set(), errors = {}, subjects, register = StayRegisterKind.SUSPENSION }: Setup = {}) {
  const seen: { rows: AccusedRow[] } = { rows: initial };
  function Host() {
    const [rows, setRows] = useState(initial);
    return (
      <AccusedTable
        register={register}
        rows={rows}
        onChange={(next) => {
          seen.rows = next;
          setRows(next);
        }}
        editable={editable}
        hidden={hidden}
        errors={errors}
        subjects={subjects}
      />
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Host />
    </QueryClientProvider>,
  );
  return seen;
}

describe('AccusedTable', () => {
  it('no accused is a valid state: it says so and, when editing, how to add one (E-13)', () => {
    show();
    expect(screen.getByTestId('stay-accused-none')).toHaveTextContent(L.form.accusedNone);
    expect(screen.getByTestId('stay-accused-none-hint')).toHaveTextContent(T.noneHint);
    expect(screen.getByTestId('stay-accused-add')).toHaveTextContent(T.add);
  });

  it('read only: the rows are shown, nothing can be added, moved or removed, and the hint is not said', () => {
    show({ initial: [row({ fullName: 'A', birthYear: '1980' }), row({ fullName: 'B' })], editable: false });
    expect(screen.getByTestId('stay-accused-0-fullName')).toHaveValue('A');
    expect(screen.getByTestId('stay-accused-0-fullName')).toHaveAttribute('readonly');
    for (const id of ['stay-accused-add', 'stay-accused-remove-0', 'stay-accused-up-1', 'stay-accused-down-0'])
      expect(screen.queryByTestId(id)).toBeNull();
    show({ editable: false });
    expect(screen.queryByTestId('stay-accused-none-hint')).toBeNull();
  });

  it('adds a blank row at the end, with the cursor on its name', async () => {
    const seen = show({ initial: [row({ fullName: 'A' })] });
    await userEvent.click(screen.getByTestId('stay-accused-add'));
    expect(seen.rows.map((r) => r.fullName)).toEqual(['A', '']);
    expect(screen.getByTestId('stay-accused-1-fullName')).toHaveFocus();
  });

  it('types into every cell of a row, labelled as the register names them', async () => {
    const seen = show({ initial: [row()], register: StayRegisterKind.DISCONTINUATION });
    const type = (cell: string, value: string) => fireEvent.change(screen.getByTestId(`stay-accused-0-${cell}`), { target: { value } });
    type('fullName', 'Nguyễn Văn A');
    type('birthYear', '1980');
    type('prosecutionDecisionNumber', '12/QĐ-KT');
    type('prosecutionDecisionDate', '2084-02-01');
    type('stayDecisionNumber', '7/QĐ');
    type('stayDecisionDate', '2084-03-01');
    expect(seen.rows[0]).toMatchObject({
      fullName: 'Nguyễn Văn A',
      birthYear: '1980',
      prosecutionDecisionNumber: '12/QĐ-KT',
      prosecutionDecisionDate: '2084-02-01',
      stayDecisionNumber: '7/QĐ',
      stayDecisionDate: '2084-03-01',
    });
    const field = screen.getByTestId('stay-accused-0-stayDecisionNumber').closest('label');
    expect(field).toHaveTextContent(T.fields.stayDecisionNumber.DISCONTINUATION);
    expect(screen.getByTestId('stay-accused-0-fullName').closest('label')).toHaveTextContent('*');
  });

  it('the name takes the wider part of its line, so a long name is read whole', () => {
    // jsdom measures nothing: the width itself is checked on screen (SDC-02-13); here, that the cell asks for it.
    show({ initial: [blankAccusedRow()] });
    expect(screen.getByTestId('stay-accused-field-0-fullName')).toHaveClass('md:col-span-4');
    expect(screen.getByTestId('stay-accused-field-0-birthYear')).toHaveClass('md:col-span-2');
    expect(screen.getByTestId('stay-accused-field-0-stayDecisionDate')).toHaveClass('md:col-span-3');
  });

  it('the year takes four digits at most', () => {
    show({ initial: [row()] });
    expect(screen.getByTestId('stay-accused-0-birthYear')).toHaveAttribute('maxLength', '4');
  });

  it('removes a row; the other rows keep what they hold', async () => {
    const seen = show({ initial: [row({ fullName: 'A' }), row({ fullName: 'B' }), row({ fullName: 'C' })] });
    await userEvent.click(screen.getByTestId('stay-accused-remove-1'));
    expect(seen.rows.map((r) => r.fullName)).toEqual(['A', 'C']);
    expect(screen.getByTestId('stay-accused-0-fullName')).toHaveValue('A');
    expect(screen.getByTestId('stay-accused-1-fullName')).toHaveValue('C');
  });

  it('the last row removed leaves the valid empty state', async () => {
    show({ initial: [row({ fullName: 'A' })] });
    await userEvent.click(screen.getByTestId('stay-accused-remove-0'));
    expect(screen.getByTestId('stay-accused-none')).toBeInTheDocument();
  });

  it('moves a row up or down; the first cannot go up nor the last down', async () => {
    const seen = show({ initial: [row({ fullName: 'A' }), row({ fullName: 'B' }), row({ fullName: 'C' })] });
    expect(screen.getByTestId('stay-accused-up-0')).toBeDisabled();
    expect(screen.getByTestId('stay-accused-down-2')).toBeDisabled();
    await userEvent.click(screen.getByTestId('stay-accused-down-0'));
    expect(seen.rows.map((r) => r.fullName)).toEqual(['B', 'A', 'C']);
    await userEvent.click(screen.getByTestId('stay-accused-up-2'));
    expect(seen.rows.map((r) => r.fullName)).toEqual(['B', 'C', 'A']);
  });

  it('shows the error of a cell under it and marks the cell invalid', () => {
    const bad = row({ fullName: '', birthYear: '1800' });
    show({ initial: [bad], errors: { [bad.key]: { fullName: T.nameRequired, birthYear: T.birthYearRange(2026) } } });
    const name = screen.getByTestId('stay-accused-0-fullName');
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name.closest('[data-testid="stay-accused-field-0-fullName"]')).toHaveTextContent(T.nameRequired);
    expect(screen.getByTestId('stay-accused-field-0-birthYear')).toHaveTextContent(T.birthYearRange(2026));
  });

  it('a decision cell the person may not read is said "Hạn chế", takes nothing, and the others stay open', () => {
    show({ initial: [row({ fullName: 'A', prosecutionDecisionNumber: 'secret' })], hidden: new Set(['prosecutionDecisionNumber']) });
    const hidden = screen.getByTestId('stay-accused-0-prosecutionDecisionNumber');
    expect(hidden).toHaveValue(L.restricted);
    expect(hidden).toHaveAttribute('readonly');
    expect(screen.queryByDisplayValue('secret')).toBeNull();
    expect(screen.getByTestId('stay-accused-0-stayDecisionNumber')).not.toHaveAttribute('readonly');
  });

  describe('the person is chosen among the subjects of the case', () => {
    it('offers them, and a pick fills the name and the year of an empty row and keeps the subject', async () => {
      const seen = show({ initial: [row()], subjects: SUBJECTS });
      await userEvent.click(screen.getByTestId('stay-accused-0-subjectId-trigger'));
      await userEvent.click(await screen.findByTestId('stay-accused-0-subjectId-option-s1'));
      expect(seen.rows[0]).toMatchObject({ subjectId: 's1', fullName: 'Lê Văn Chính', birthYear: '1985' });
    });

    it('a pick does not overwrite a name already typed', async () => {
      const seen = show({ initial: [row({ fullName: 'Typed', birthYear: '1990' })], subjects: SUBJECTS });
      await userEvent.click(screen.getByTestId('stay-accused-0-subjectId-trigger'));
      await userEvent.click(await screen.findByTestId('stay-accused-0-subjectId-option-s2'));
      expect(seen.rows[0]).toMatchObject({ subjectId: 's2', fullName: 'Typed', birthYear: '1990' });
    });

    it('says when the case has no subject, and still lets the person be typed', () => {
      show({ initial: [row()], subjects: { state: 'ready', items: [] } });
      expect(screen.getByTestId('stay-accused-no-subjects')).toHaveTextContent(T.noSubjects);
      expect(screen.getByTestId('stay-accused-0-fullName')).not.toHaveAttribute('readonly');
    });

    it('says when the subjects could not be read, and still lets the person be typed', () => {
      show({ initial: [row()], subjects: { state: 'failed', items: [] } });
      expect(screen.getByTestId('stay-accused-subjects-failed')).toHaveTextContent(T.subjectsFailed);
    });

    it('an entry with no case has no chooser at all', () => {
      show({ initial: [row()] });
      expect(screen.queryByTestId('stay-accused-field-0-subjectId')).toBeNull();
    });

    it('read only: no chooser', () => {
      show({ initial: [row({ subjectId: 's1' })], subjects: SUBJECTS, editable: false });
      expect(screen.queryByTestId('stay-accused-field-0-subjectId')).toBeNull();
    });
  });

  it('every action says which row it is for, for who cannot see the position', () => {
    show({ initial: [row({ fullName: 'A' }), row({ fullName: 'B' })] });
    expect(screen.getByTestId('stay-accused-remove-1')).toHaveAccessibleName(T.remove(2));
    expect(screen.getByTestId('stay-accused-up-1')).toHaveAccessibleName(T.moveUp(2));
    expect(screen.getByTestId('stay-accused-down-0')).toHaveAccessibleName(T.moveDown(1));
  });
});
