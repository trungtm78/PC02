import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { RecogniseExpiryDialog, type RecogniseExpiryDialogProps } from '../components/RecogniseExpiryDialog';

/**
 * S-11 (L6): "Ghi nhận hết thời hiệu". AC-41: the number and day are required next to their cells (the day neither
 * after today nor before the suspension decision), the reason is required only when the limitation cannot be computed.
 * AC-42, AC-43, AC-90: the three kinds of entry end differently and the dialog says how: an incident goes to the result
 * chosen; a case not under legal actions is discontinued (a link to the continuing entry); a case under legal actions is
 * handed the draft action; an entry with no record ends alone.
 */
vi.mock('@/lib/api', () => ({ api: { post: vi.fn() } }));

// The type-to-search boxes scroll their highlighted row into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();

const BASE = {
  id: 'e-1',
  code: 'TDC-2019-0007',
  decisionDate: '2019-03-03T00:00:00.000Z',
  updatedAt: '2026-12-10T01:00:00.000Z',
} as const;
const INCIDENT_ENTRY = { ...BASE, recordKind: 'INCIDENT', incidentId: 'inc-1', caseId: null };
const CASE_ENTRY = { ...BASE, recordKind: 'CASE', incidentId: null, caseId: 'case-1' };
const UNLINKED_ENTRY = { ...BASE, recordKind: 'INCIDENT', incidentId: null, caseId: null };

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

function renderDialog(
  entry: Record<string, unknown> = INCIDENT_ENTRY,
  extra: Partial<RecogniseExpiryDialogProps> = {},
) {
  const props = { onClose: vi.fn(), onReload: vi.fn(), onDone: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RecogniseExpiryDialog
          entry={entry as unknown as RecogniseExpiryDialogProps['entry']}
          needsReason={false}
          {...props}
          {...extra}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...props, ...extra };
}

async function fill(number = 'QD-15', day = '2026-12-01') {
  await userEvent.type(screen.getByTestId('expiry-decision-number'), number);
  fireEvent.change(screen.getByTestId('expiry-decision-date'), { target: { value: day } });
}

const answer = (body: Record<string, unknown>) => vi.mocked(api.post).mockResolvedValue({ data: body });

describe('RecogniseExpiryDialog', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('refuses an empty number, day and result next to their cells, sending nothing', async () => {
    renderDialog();
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    expect(screen.getByTestId('expiry-field-decisionNumber')).toHaveTextContent(L.recogniseExpiry.required);
    expect(screen.getByTestId('expiry-field-decisionDate')).toHaveTextContent(L.recogniseExpiry.required);
    expect(screen.getByTestId('expiry-field-result')).toHaveTextContent(L.recogniseExpiry.required);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('refuses a day after today and a day before the suspension decision', async () => {
    renderDialog(INCIDENT_ENTRY);
    await userEvent.type(screen.getByTestId('expiry-decision-number'), 'QD-1');
    fireEvent.change(screen.getByTestId('expiry-decision-date'), { target: { value: '2099-01-01' } });
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    expect(screen.getByTestId('expiry-field-decisionDate')).toHaveTextContent(L.recogniseExpiry.dateInFuture);
    fireEvent.change(screen.getByTestId('expiry-decision-date'), { target: { value: '2019-01-01' } });
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    expect(screen.getByTestId('expiry-field-decisionDate')).toHaveTextContent('03/03/2019');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('requires the reason only when the limitation cannot be computed', async () => {
    renderDialog(CASE_ENTRY, { needsReason: true });
    expect(screen.getByTestId('expiry-intro')).toHaveTextContent(L.recogniseExpiry.introUncomputable('TDC-2019-0007'));
    await fill();
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    expect(screen.getByTestId('expiry-field-reason')).toHaveTextContent(L.recogniseExpiry.required);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('asks for no result and no reason of a case whose limitation has run out', async () => {
    renderDialog(CASE_ENTRY);
    expect(screen.queryByTestId('expiry-field-result')).toBeNull();
    expect(screen.getByTestId('expiry-intro')).toHaveTextContent(L.recogniseExpiry.intro('TDC-2019-0007'));
    answer({ outcome: 'RECORDED', entry: { ...BASE, status: 'ENDED' }, recordStatus: null, continuation: null, action: null, applied: true });
    await fill();
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    const [, body] = vi.mocked(api.post).mock.calls[0];
    expect(body).not.toHaveProperty('result');
    expect(body).not.toHaveProperty('reason');
  });

  describe('an entry about an incident', () => {
    it('sends the number, day, result, reason and the stamp read, and says where the incident went', async () => {
      answer({
        outcome: 'RECORDED',
        entry: { ...BASE, status: 'ENDED' },
        recordStatus: 'TDC_HET_THOI_HIEU',
        continuation: null,
        action: null,
        applied: true,
      });
      renderDialog(INCIDENT_ENTRY);
      await fill('QD-15', '2026-12-01');
      await userEvent.click(screen.getByTestId('expiry-result-trigger'));
      await userEvent.click(screen.getByTestId('expiry-result-option-TDC_HET_THOI_HIEU'));
      await userEvent.type(screen.getByTestId('expiry-reason'), 'Theo công văn 12');
      await userEvent.click(screen.getByTestId('expiry-confirm'));
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/recognise-expiry', {
        expectedUpdatedAt: BASE.updatedAt,
        requestKey: expect.any(String),
        decisionNumber: 'QD-15',
        decisionDate: '2026-12-01',
        result: 'TDC_HET_THOI_HIEU',
        reason: 'Theo công văn 12',
      });
      expect(await screen.findByTestId('expiry-done')).toHaveTextContent('Đã ghi nhận hết thời hiệu');
      expect(screen.getByTestId('expiry-open-incident')).toHaveAttribute('href', '/vu-viec/inc-1');
    });

    it('offers the two results of an incident', async () => {
      renderDialog(INCIDENT_ENTRY);
      await userEvent.click(screen.getByTestId('expiry-result-trigger'));
      expect(screen.getByTestId('expiry-result-option-TDC_HET_THOI_HIEU')).toBeInTheDocument();
      expect(screen.getByTestId('expiry-result-option-TDC_HTH_KHONG_KT')).toBeInTheDocument();
    });
  });

  describe('an entry about a case', () => {
    it('links to the entry of the discontinuation register that continues a discontinued case', async () => {
      answer({
        outcome: 'RECORDED',
        entry: { ...BASE, status: 'ENDED' },
        recordStatus: null,
        continuation: { id: 'e-2', code: 'DC-2026-0003' },
        action: null,
        applied: true,
      });
      renderDialog(CASE_ENTRY);
      await fill();
      await userEvent.click(screen.getByTestId('expiry-confirm'));
      expect(await screen.findByTestId('expiry-done')).toHaveTextContent('DC-2026-0003');
      expect(screen.getByTestId('expiry-open-continuation')).toHaveAttribute('href', '/so-dinh-chi/e-2');
    });

    it('hands a case under legal actions the draft action, opened prefilled on the case', async () => {
      answer({
        outcome: 'ACTION_DRAFTED',
        entry: { ...BASE, status: 'ACTIVE' },
        recordStatus: null,
        continuation: null,
        action: { id: 'req-9', actionCode: 'REVIEW_EXPIRY' },
        applied: true,
      });
      renderDialog(CASE_ENTRY);
      await fill();
      await userEvent.click(screen.getByTestId('expiry-confirm'));
      expect(await screen.findByTestId('expiry-done')).toHaveTextContent(L.pending.actionNames.REVIEW_EXPIRY);
      expect(screen.getByTestId('expiry-open-action')).toHaveAttribute(
        'href',
        '/cases/case-1/governance?tab=legal&action=req-9',
      );
    });
  });

  it('ends an entry linked to no record by itself, with a result for an incident entry', async () => {
    answer({ outcome: 'RECORDED', entry: { ...BASE, status: 'ENDED' }, recordStatus: null, continuation: null, action: null, applied: true });
    renderDialog(UNLINKED_ENTRY);
    await fill();
    await userEvent.click(screen.getByTestId('expiry-result-trigger'));
    await userEvent.click(screen.getByTestId('expiry-result-option-TDC_HTH_KHONG_KT'));
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    expect(await screen.findByTestId('expiry-done')).toHaveTextContent(L.recogniseExpiry.doneEntry('TDC-2019-0007'));
    expect(screen.queryByTestId('expiry-open-incident')).toBeNull();
  });

  it('reads the entry again only when closed after a recording', async () => {
    answer({ outcome: 'RECORDED', entry: { ...BASE, status: 'ENDED' }, recordStatus: null, continuation: null, action: null, applied: true });
    const props = renderDialog(CASE_ENTRY);
    await fill();
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    await screen.findByTestId('expiry-done');
    expect(props.onDone).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('expiry-close'));
    expect(props.onDone).toHaveBeenCalledTimes(1);
  });

  describe('refusals', () => {
    it('says a limitation still running with its last day, and offers to read the entry again', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_EXPIRY_NOT_REACHED', [{ limitationEndsOn: '2087-06-01' }]));
      const props = renderDialog(CASE_ENTRY);
      await fill();
      await userEvent.click(screen.getByTestId('expiry-confirm'));
      expect(await screen.findByTestId('expiry-error')).toHaveTextContent('01/06/2087');
      await userEvent.click(screen.getByTestId('expiry-reload'));
      expect(props.onReload).toHaveBeenCalledTimes(1);
    });

    it('offers to read the entry again after a stale stamp', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
      renderDialog(CASE_ENTRY);
      await fill();
      await userEvent.click(screen.getByTestId('expiry-confirm'));
      expect(await screen.findByTestId('expiry-error')).toHaveTextContent(L.errors.STAY_ENTRY_CHANGED);
      expect(screen.getByTestId('expiry-reload')).toBeInTheDocument();
    });

    it('shows a refusal that names a cell next to that cell', async () => {
      vi.mocked(api.post).mockRejectedValue(
        refusal(400, 'STAY_RESTORE_DATE_BEFORE_DECISION', [{ field: 'expiryDecisionDate' }]),
      );
      renderDialog(CASE_ENTRY);
      await fill();
      await userEvent.click(screen.getByTestId('expiry-confirm'));
      expect(await screen.findByTestId('expiry-field-decisionDate')).toHaveTextContent(
        L.errors.STAY_RESTORE_DATE_BEFORE_DECISION,
      );
    });

    it('says an unreadable limitation in words', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(403, 'STAY_EXPIRY_LIMITATION_UNREADABLE'));
      renderDialog(CASE_ENTRY);
      await fill();
      await userEvent.click(screen.getByTestId('expiry-confirm'));
      expect(await screen.findByTestId('expiry-error')).toHaveTextContent(L.errors.STAY_EXPIRY_LIMITATION_UNREADABLE);
    });
  });

  it('does not send twice while the first is on its way', async () => {
    vi.mocked(api.post).mockReturnValue(new Promise(() => undefined));
    renderDialog(CASE_ENTRY);
    await fill();
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    expect(screen.getByTestId('expiry-confirm')).toBeDisabled();
    await userEvent.click(screen.getByTestId('expiry-confirm'));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('asks before throwing away what was typed', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const props = renderDialog(CASE_ENTRY);
    await userEvent.type(screen.getByTestId('expiry-decision-number'), 'QD-1');
    await userEvent.click(screen.getByTestId('expiry-cancel'));
    expect(window.confirm).toHaveBeenCalledWith(L.recogniseExpiry.discardConfirm);
    expect(props.onClose).not.toHaveBeenCalled();
    vi.mocked(window.confirm).mockReturnValue(true);
    await userEvent.click(screen.getByTestId('expiry-cancel'));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
