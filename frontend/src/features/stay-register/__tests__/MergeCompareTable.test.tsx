// AC-68: the comparison shows the two entries cell by cell. A cell that holds an id is compared by what it points at, and a
// reason by its words, never "chosen" or a code.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MergeCompareTable } from '../components/MergeCompareTable';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayMergeCell, StayMergeComparison } from '../types';

const comparison = (cells: StayMergeCell[]): StayMergeComparison => ({
  record: { kind: 'CASE', id: 'R', code: 'VA-1' },
  source: { id: 'S', code: 'TDC-2026-00002', updatedAt: '2026-12-01T00:00:00.000Z' },
  target: { id: 'T', code: 'TDC-2026-00001', updatedAt: '2026-12-01T00:00:00.000Z' },
  cells,
  accused: [],
});

const show = (cells: StayMergeCell[]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MergeCompareTable comparison={comparison(cells)} register="SUSPENSION" />
    </QueryClientProvider>,
  );

const text = (side: 'source' | 'target', field: string) => screen.getByTestId(`merge-${side}-${field}`).textContent;

describe('the comparison of a merge', () => {
  it('names the crime, the catalogue entries, the unit and the officer on each side', () => {
    show([
      {
        field: 'crimeId',
        outcome: 'KEEP',
        source: 'c-1',
        target: 'c-2',
        sourceRef: { name: 'Tội trộm cắp tài sản', articleNo: 173 },
        targetRef: { name: 'Tội cướp tài sản', articleNo: 168 },
      },
      { field: 'fileStatusId', outcome: 'FILL', source: 'd-1', target: null, sourceRef: { name: 'Kiểm diện' }, targetRef: null },
      { field: 'custodyOfficerId', outcome: 'SAME', source: 'u-1', target: 'u-1', sourceRef: { name: 'Nguyễn Văn An' }, targetRef: { name: 'Nguyễn Văn An' } },
    ]);
    expect(text('source', 'crimeId')).toBe(L.list.crime(173, 'Tội trộm cắp tài sản'));
    expect(text('target', 'crimeId')).toBe(L.list.crime(168, 'Tội cướp tài sản'));
    expect(text('source', 'fileStatusId')).toBe('Kiểm diện');
    expect(text('target', 'fileStatusId')).toBe(L.attachRecord.compare.empty);
    expect(text('target', 'custodyOfficerId')).toBe('Nguyễn Văn An');
  });

  it('words the reasons, never their codes', () => {
    show([{ field: 'reasonCodes', outcome: 'FILL', source: ['CHUA_XAC_DINH_BI_CAN'], target: [] }]);
    expect(text('source', 'reasonCodes')).toBe('Chưa xác định được bị can (Đ.229.1.a)');
  });

  it('says a value the person may not read is restricted, whatever name came with it', () => {
    show([{ field: 'custodyOfficerId', outcome: 'HIDDEN', source: 'u-1', target: null, sourceRef: { name: 'Nguyễn Văn An' }, targetRef: null }]);
    expect(text('target', 'custodyOfficerId')).toBe(L.attachRecord.compare.restricted);
  });
});
