import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { StayRecordKind } from '@/shared/enums/generated';
import { discontinuationColumns, suspensionColumns } from '../columns';
import type { StayListItem } from '../types';

// AC-103: an entry in force whose record has left the state of the register "hiện cờ" — this is the name of the flag.
const FLAG = 'Lệch với hồ sơ gốc';

const row = (over: Partial<StayListItem>) => ({ id: 'e-1', status: 'ACTIVE', maskedCells: [], divergesFromRecord: false, ...over }) as StayListItem;

const statusCell = (columns: ReturnType<typeof suspensionColumns>, entry: StayListItem) =>
  render(<MemoryRouter>{columns.find((c) => c.key === 'status')!.render(entry)}</MemoryRouter>);

describe('the status cell of the registers', () => {
  it.each([
    ['Sổ tạm đình chỉ, Vụ việc', suspensionColumns(StayRecordKind.INCIDENT)],
    ['Sổ tạm đình chỉ, Vụ án', suspensionColumns(StayRecordKind.CASE)],
    ['Sổ đình chỉ', discontinuationColumns()],
  ])('flags an entry that no longer matches its record (%s)', (_name, columns) => {
    statusCell(columns, row({ divergesFromRecord: true }));
    expect(screen.getByText(FLAG)).toBeInTheDocument();
  });

  it('flags nothing on an entry that matches its record', () => {
    statusCell(suspensionColumns(StayRecordKind.INCIDENT), row({}));
    expect(screen.queryByText(FLAG)).not.toBeInTheDocument();
  });
});

// AC-54: the list itself says which entry is overdue for its review, beside "Rà soát gần nhất".
describe('the latest review cell of the registers', () => {
  const reviewCell = (entry: StayListItem) =>
    render(<MemoryRouter>{suspensionColumns(StayRecordKind.INCIDENT).find((c) => c.key === 'lastReview')!.render(entry)}</MemoryRouter>);

  it.each([
    ['never reviewed', []],
    ['reviewed long ago', [{ reviewedOn: '2026-09-10' }]],
  ])('flags an entry overdue for its review, %s', (_name, reviews) => {
    reviewCell(row({ reviews, reviewOverdue: true }));
    expect(screen.getByText('Quá kỳ rà soát')).toBeInTheDocument();
  });

  it('flags nothing on an entry reviewed in time', () => {
    reviewCell(row({ reviews: [{ reviewedOn: '2026-12-10' }], reviewOverdue: false }));
    expect(screen.queryByText('Quá kỳ rà soát')).not.toBeInTheDocument();
  });
});
