import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { today } from '@/lib/dates';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterReview } from '@/locales/stayRegisterReview.vi';
import { ReviewDialog, type ReviewDialogProps, type ReviewRow } from '../components/ReviewDialog';

/**
 * S-08, AC-52, AC-53: "Ghi nhận rà soát" for one entry or for the rows ticked on the list. The date starts at today, the
 * period at "Tháng"; what is missing is said next to its cell before anything is sent; for several rows the dialog says
 * "Đã ghi nhận rà soát N bản ghi" and lists each row that was refused with its reason.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const T = stayRegisterReview.dialog;
const ONE: ReviewRow = { id: 'e-1', code: 'TDC-2026-00001', updatedAt: '2026-12-10T01:00:00.000Z' };
const rowsOf = (count: number): ReviewRow[] =>
  Array.from({ length: count }, (_, n) => ({
    id: `e-${n + 1}`,
    code: `TDC-2026-${String(n + 1).padStart(5, '0')}`,
    updatedAt: `2026-12-10T01:00:0${n % 10}.000Z`,
  }));

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

function open(target: ReviewDialogProps['target']) {
  const props = { onClose: vi.fn(), onReload: vi.fn(), onDone: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ReviewDialog target={target} {...props} />
    </QueryClientProvider>,
  );
  return props;
}

async function pickConclusion() {
  fireEvent.click(await screen.findByTestId('review-conclusion-trigger'));
  fireEvent.click(await screen.findByTestId('review-conclusion-option-c1'));
}

describe('ReviewDialog', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
    vi.mocked(api.get).mockResolvedValue({ data: { data: [{ id: 'c1', name: 'Tiếp tục theo dõi' }, { id: 'c2', name: 'Đề nghị phục hồi' }] } });
    vi.mocked(api.post).mockResolvedValue({ data: {} });
  });

  describe('one entry', () => {
    it('starts with today and the period "Tháng", and offers the conclusions of the directory', async () => {
      open({ kind: 'one', entry: ONE });
      expect(screen.getByTestId('review-reviewed-on')).toHaveValue(today());
      expect(screen.getByTestId('review-period-trigger')).toHaveTextContent(L.list.filters.reviewPeriods.MONTH);
      fireEvent.click(await screen.findByTestId('review-conclusion-trigger'));
      expect(await screen.findByTestId('review-conclusion-option-c1')).toHaveTextContent('Tiếp tục theo dõi');
      expect(api.get).toHaveBeenCalledWith('/directories', { params: expect.objectContaining({ type: 'STAY_REVIEW_CONCLUSION' }) });
    });

    it('asks for the conclusion next to its cell and for a date that exists, sending nothing', async () => {
      open({ kind: 'one', entry: ONE });
      fireEvent.change(screen.getByTestId('review-reviewed-on'), { target: { value: '' } });
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(screen.getByTestId('review-field-reviewedOn')).toHaveTextContent(T.required);
      expect(screen.getByTestId('review-field-conclusionId')).toHaveTextContent(T.required);
      expect(api.post).not.toHaveBeenCalled();
    });

    it('refuses a day after today next to the date, with the sentence of the server rule', async () => {
      open({ kind: 'one', entry: ONE });
      await pickConclusion();
      fireEvent.change(screen.getByTestId('review-reviewed-on'), { target: { value: '2999-01-01' } });
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(screen.getByTestId('review-field-reviewedOn')).toHaveTextContent(L.errors.STAY_REVIEW_DATE_IN_FUTURE);
      expect(api.post).not.toHaveBeenCalled();
    });

    it('sends the review with the stamp read, says it is saved, and reads the entry again only when closed', async () => {
      const props = open({ kind: 'one', entry: ONE });
      await pickConclusion();
      fireEvent.click(screen.getByTestId('review-period-trigger'));
      fireEvent.click(await screen.findByTestId('review-period-option-HALF_YEAR'));
      await userEvent.type(screen.getByTestId('review-content'), '  đã kiểm tra  ');
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/reviews', {
        reviewedOn: today(),
        period: 'HALF_YEAR',
        conclusionId: 'c1',
        content: 'đã kiểm tra',
        expectedUpdatedAt: ONE.updatedAt,
      });
      // One record is said by its number, as a larger selection is (SPEC L7).
      expect(await screen.findByTestId('review-dialog-done')).toHaveTextContent('Đã ghi nhận rà soát 1 bản ghi');
      expect(props.onDone).not.toHaveBeenCalled();
      await userEvent.click(screen.getByTestId('review-dialog-close'));
      expect(props.onDone).toHaveBeenCalledTimes(1);
    });

    it('puts a refusal of the server beside the cell it concerns', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(400, 'STAY_REVIEW_DATE_BEFORE_DECISION', [{ field: 'reviewedOn', decisionDate: '2026-12-01' }]));
      open({ kind: 'one', entry: ONE });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-field-reviewedOn')).toHaveTextContent(L.errors.STAY_REVIEW_DATE_BEFORE_DECISION);
      expect(screen.queryByTestId('review-dialog-error')).toBeNull();
    });

    it('a second person\'s change meanwhile (409) offers to read the entry again', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
      const props = open({ kind: 'one', entry: ONE });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      const error = await screen.findByTestId('review-dialog-error');
      expect(error).toHaveTextContent(L.errors.STAY_ENTRY_CHANGED);
      await userEvent.click(within(error).getByRole('button', { name: T.reload }));
      expect(props.onReload).toHaveBeenCalledTimes(1);
    });

    it('does not send twice while the first is on its way', async () => {
      vi.mocked(api.post).mockReturnValue(new Promise(() => undefined));
      open({ kind: 'one', entry: ONE });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(screen.getByTestId('review-dialog-confirm')).toBeDisabled();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(api.post).toHaveBeenCalledTimes(1);
    });
  });

  describe('several rows of the list (AC-53)', () => {
    it('says what it does to the rows, and names their number in the title', async () => {
      open({ kind: 'many', rows: rowsOf(3) });
      expect(screen.getByText(T.titleMany(3))).toBeInTheDocument();
      expect(screen.getByText(T.manyRule)).toBeInTheDocument();
    });

    it('sends one review with the stamp of each row, and reads the list again as soon as the answer is in', async () => {
      vi.mocked(api.post).mockResolvedValue({
        data: { reviewed: rowsOf(3).map((r) => ({ id: r.id, code: r.code })), refused: [] },
      });
      const props = open({ kind: 'many', rows: rowsOf(3) });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      expect(api.post).toHaveBeenCalledWith('/stay-register/reviews/bulk', {
        reviewedOn: today(),
        period: 'MONTH',
        conclusionId: 'c1',
        content: '',
        items: rowsOf(3).map((r) => ({ id: r.id, expectedUpdatedAt: r.updatedAt })),
      });
      expect(await screen.findByTestId('review-dialog-done')).toHaveTextContent('Đã ghi nhận rà soát 3 bản ghi');
      expect(props.onDone).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('review-dialog-refused')).toBeNull();
    });

    it('says before anything is saved which rows will be written and which will not, and why (AC-53)', async () => {
      const rows: ReviewRow[] = rowsOf(3).map((row, at) => ({
        ...row,
        status: (['ACTIVE', 'RESTORED', 'EXPIRED'] as const)[at],
      }));
      open({ kind: 'many', rows });
      const list = screen.getByTestId('review-eligibility');
      expect(list).toHaveTextContent(T.willWrite(1, 2));
      expect(list).toHaveTextContent(`${rows[0].code}: ${T.written}`);
      expect(list).toHaveTextContent(`${rows[1].code}: ${T.notWritten(T.ended(L.status.RESTORED))}`);
      expect(list).toHaveTextContent(`${rows[2].code}: ${T.notWritten(T.ended(L.status.EXPIRED))}`);
      expect(api.post).not.toHaveBeenCalled();
    });

    it('says in the result in which state a refused row has ended', async () => {
      const rows = rowsOf(1);
      vi.mocked(api.post).mockResolvedValue({
        data: { reviewed: [], refused: [{ id: 'e-1', code: 'STAY_REVIEW_ENTRY_ENDED', details: [{ status: 'RESTORED' }] }] },
      });
      open({ kind: 'many', rows });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-dialog-refused-row')).toHaveTextContent(
        `${rows[0].code}: ${T.ended(L.status.RESTORED)}`,
      );
    });

    it('lists the rows that were refused with their reasons, and the others are told done', async () => {
      const rows = rowsOf(4);
      vi.mocked(api.post).mockResolvedValue({
        data: {
          reviewed: [rows[0], rows[1]].map((r) => ({ id: r.id, code: r.code })),
          refused: [
            { id: rows[2].id, code: 'STAY_REVIEW_ENTRY_ENDED', details: [] },
            { id: rows[3].id, code: 'STAY_REVIEW_DATE_BEFORE_DECISION', details: [] },
          ],
        },
      });
      const props = open({ kind: 'many', rows });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-dialog-done')).toHaveTextContent('Đã ghi nhận rà soát 2 bản ghi');
      const refused = screen.getAllByTestId('review-dialog-refused-row');
      expect(refused).toHaveLength(2);
      expect(refused[0]).toHaveTextContent(`${rows[2].code}: ${L.errors.STAY_REVIEW_ENTRY_ENDED}`);
      expect(refused[1]).toHaveTextContent(`${rows[3].code}: ${L.errors.STAY_REVIEW_DATE_BEFORE_DECISION}`);
      expect(screen.getByTestId('review-dialog-reviewed')).toHaveTextContent(rows[0].code);
      expect(props.onDone).toHaveBeenCalledTimes(1);
      // Closing a result does not read again a second time.
      await userEvent.click(screen.getByTestId('review-dialog-close'));
      expect(props.onClose).toHaveBeenCalledTimes(1);
      expect(props.onDone).toHaveBeenCalledTimes(1);
    });

    it('when no row could be done it says so and does not read the list again', async () => {
      const rows = rowsOf(2);
      vi.mocked(api.post).mockResolvedValue({
        data: { reviewed: [], refused: rows.map((r) => ({ id: r.id, code: 'STAY_ENTRY_NOT_FOUND', details: [] })) },
      });
      const props = open({ kind: 'many', rows });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-dialog-done')).toHaveTextContent(T.nothingDone);
      expect(props.onDone).not.toHaveBeenCalled();
    });

    it('sends a larger selection in turns of at most 100 rows and adds the answers up', async () => {
      const rows = rowsOf(150);
      vi.mocked(api.post).mockImplementation((_url, body) => {
        const items = (body as { items: { id: string }[] }).items;
        return Promise.resolve({ data: { reviewed: items.map((item) => ({ id: item.id, code: item.id })), refused: [] } });
      });
      open({ kind: 'many', rows });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-dialog-done')).toHaveTextContent('Đã ghi nhận rà soát 150 bản ghi');
      expect(vi.mocked(api.post).mock.calls.map(([, body]) => (body as { items: unknown[] }).items.length)).toEqual([100, 50]);
    });

    it('when a later turn fails the rows of the turns before it are told done, the rest are said not sent, and the list is read again', async () => {
      const rows = rowsOf(150);
      vi.mocked(api.post)
        .mockImplementationOnce((_url, body) => {
          const items = (body as { items: { id: string }[] }).items;
          return Promise.resolve({ data: { reviewed: items.map((item) => ({ id: item.id, code: item.id })), refused: [] } });
        })
        .mockRejectedValueOnce(refusal(500, 'STAY_BULK_ITEM_FAILED'));
      const props = open({ kind: 'many', rows });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-dialog-done')).toHaveTextContent('Đã ghi nhận rà soát 100 bản ghi');
      expect(screen.getByTestId('review-dialog-stopped')).toHaveTextContent(T.stopped(50));
      expect(props.onDone).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('review-dialog-error')).toBeNull();
      // Closing the result does not read the list a second time.
      await userEvent.click(screen.getByTestId('review-dialog-close'));
      expect(props.onClose).toHaveBeenCalledTimes(1);
      expect(props.onDone).toHaveBeenCalledTimes(1);
    });

    it('a failure of the first turn writes nothing: the error stays in the form and nothing is read again', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(500, 'STAY_BULK_ITEM_FAILED'));
      const props = open({ kind: 'many', rows: rowsOf(150) });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-dialog-error')).toBeInTheDocument();
      expect(screen.queryByTestId('review-dialog-stopped')).toBeNull();
      expect(props.onDone).not.toHaveBeenCalled();
    });

    it('a refusal of the review itself (a conclusion no longer in the directory) is said beside its cell and no row is listed', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(400, 'STAY_DIRECTORY_ENTRY_UNKNOWN', [{ field: 'conclusionId' }]));
      const props = open({ kind: 'many', rows: rowsOf(2) });
      await pickConclusion();
      await userEvent.click(screen.getByTestId('review-dialog-confirm'));
      expect(await screen.findByTestId('review-field-conclusionId')).toHaveTextContent(L.errors.STAY_DIRECTORY_ENTRY_UNKNOWN);
      expect(screen.queryByTestId('review-dialog-result')).toBeNull();
      expect(props.onDone).not.toHaveBeenCalled();
    });
  });
});
