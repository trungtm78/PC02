import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { ReviewList } from '../components/ReviewList';
import type { StayReviewItem } from '../review.api';

/**
 * AC-52, BR-13: a review row has no edit and no delete. The only action is "Đính chính", which adds a row naming the
 * wrong one; a row that was corrected is struck through and says "đã đính chính"; the row that corrects it is not itself
 * correctable.
 */
vi.mock('@/lib/api', () => ({ api: { post: vi.fn() } }));

const T = stayRegisterReview.list;
const PERSON = { id: 'u-1', firstName: 'An', lastName: 'Nguyễn', username: 'an' };
const row = (over: Partial<StayReviewItem>): StayReviewItem => ({
  id: 'r-1',
  entryId: 'e-1',
  reviewedOn: '2026-12-01T00:00:00.000Z',
  period: 'MONTH',
  conclusion: { id: 'c1', name: 'Tiếp tục theo dõi' },
  content: 'đã kiểm tra',
  correctsReviewId: null,
  createdBy: PERSON,
  createdAt: '2026-12-01T03:00:00.000Z',
  corrected: false,
  ...over,
});
const ENTRY = { entryId: 'e-1', updatedAt: '2026-12-10T01:00:00.000Z' };

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

function show(items: StayReviewItem[], correctable: typeof ENTRY | null = ENTRY) {
  const props = { onChanged: vi.fn(), onReload: vi.fn() };
  render(<ReviewList items={items} correctable={correctable} {...props} />);
  return props;
}

describe('ReviewList', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: {} });
  });

  it('says there is nothing yet', () => {
    show([]);
    expect(screen.getByTestId('review-list-empty')).toHaveTextContent(T.empty);
  });

  it('shows the date, the period, the conclusion, the content and who wrote it, in Vietnamese', () => {
    show([row({ period: 'HALF_YEAR' })]);
    const cells = within(screen.getByTestId('review-row')).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('01/12/2026');
    expect(cells[1]).toHaveTextContent(L.list.filters.reviewPeriods.HALF_YEAR);
    expect(cells[2]).toHaveTextContent('Tiếp tục theo dõi');
    expect(cells[3]).toHaveTextContent('đã kiểm tra');
    expect(cells[4]).toHaveTextContent('Nguyễn An');
  });

  it('offers "Đính chính" and nothing else on a row: no edit, no delete', () => {
    show([row({})]);
    const actions = within(screen.getByTestId('review-row')).getAllByRole('button');
    expect(actions).toHaveLength(1);
    expect(actions[0]).toHaveTextContent(T.correctAction);
  });

  it('a corrected row is struck through with "đã đính chính" and has no action; the correction has none either', () => {
    show([
      row({ id: 'r-2', correctsReviewId: 'r-1', conclusion: null, content: 'ghi nhầm bản ghi', corrected: false }),
      row({ id: 'r-1', corrected: true }),
    ]);
    const [correction, corrected] = screen.getAllByTestId('review-row');
    expect(corrected).toHaveAttribute('data-corrected', 'true');
    expect(within(corrected).getByTestId('review-corrected-note')).toHaveTextContent(T.corrected);
    expect(within(corrected).getAllByRole('cell')[0]).toHaveClass('line-through');
    expect(within(corrected).queryByRole('button')).toBeNull();
    expect(within(correction).getAllByRole('cell')[0]).toHaveTextContent(T.correction);
    expect(within(correction).getAllByRole('cell')[3]).toHaveTextContent('ghi nhầm bản ghi');
    expect(within(correction).queryByRole('button')).toBeNull();
  });

  it('offers no correction when the entry cannot take one (ended, or no right)', () => {
    show([row({})], null);
    expect(screen.queryByTestId('review-correct')).toBeNull();
  });

  it('asks for what is right next to its cell before sending anything', async () => {
    show([row({})]);
    await userEvent.click(screen.getByTestId('review-correct'));
    await userEvent.click(screen.getByTestId('review-correct-confirm'));
    expect(screen.getByTestId('review-correct-field')).toHaveTextContent(T.correctDialog.required);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('sends the correction with the stamp read, and tells the screen to read again', async () => {
    const props = show([row({})]);
    await userEvent.click(screen.getByTestId('review-correct'));
    await userEvent.type(screen.getByTestId('review-correct-content'), '  ghi nhầm bản ghi  ');
    await userEvent.click(screen.getByTestId('review-correct-confirm'));
    await vi.waitFor(() => expect(props.onChanged).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/reviews/r-1/correction', {
      content: 'ghi nhầm bản ghi',
      expectedUpdatedAt: ENTRY.updatedAt,
    });
    expect(screen.queryByTestId('review-correct-content')).toBeNull();
  });

  it('says why a correction was refused, and a stale stamp offers to read again', async () => {
    vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
    const props = show([row({})]);
    await userEvent.click(screen.getByTestId('review-correct'));
    await userEvent.type(screen.getByTestId('review-correct-content'), 'x');
    await userEvent.click(screen.getByTestId('review-correct-confirm'));
    const error = await screen.findByTestId('review-correct-error');
    expect(error).toHaveTextContent(L.errors.STAY_ENTRY_CHANGED);
    await userEvent.click(within(error).getByRole('button'));
    expect(props.onReload).toHaveBeenCalledTimes(1);
    expect(props.onChanged).not.toHaveBeenCalled();
  });
});
