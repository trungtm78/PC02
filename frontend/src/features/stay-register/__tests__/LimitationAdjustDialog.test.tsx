import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { LimitationAdjustDialog, type LimitationAdjustDialogProps } from '../components/LimitationAdjustDialog';

/**
 * AC-47, AC-48 (BR-09): "Sửa tay" and "Không áp dụng" need a reason (and the day, for "Sửa tay"), said next to the
 * cell before anything is sent; "Tính lại theo quy tắc" says what the date goes back to. A second person's change
 * meanwhile (409) offers to read the entry again; what the server refuses is said in words.
 */
vi.mock('@/lib/api', () => ({ api: { post: vi.fn() } }));

const ENTRY = {
  id: 'e-1',
  updatedAt: '2026-12-10T01:00:00.000Z',
  limitationEndsOn: '2028-03-08T00:00:00.000Z',
  severity: 'NGHIEM_TRONG',
  occurredOn: '2018-03-08T00:00:00.000Z',
  receivedOn: null,
} as LimitationAdjustDialogProps['entry'];

const refusal = (status: number, code: string, details: Record<string, unknown>[] = []) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { success: false, error: { code, message: code, details } } },
  });

function open(command: LimitationAdjustDialogProps['command']) {
  const props = { onClose: vi.fn(), onReload: vi.fn(), onDone: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LimitationAdjustDialog command={command} entry={ENTRY} {...props} />
    </QueryClientProvider>,
  );
  return props;
}

describe('LimitationAdjustDialog', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: {} });
  });

  describe('Sửa tay', () => {
    it('refuses an empty day and an empty reason next to their cells, sending nothing', async () => {
      open('MANUAL');
      await userEvent.clear(screen.getByTestId('limitation-adjust-ends-on'));
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(screen.getByTestId('limitation-adjust-field-endsOn')).toHaveTextContent(L.limitation.adjust.required);
      expect(screen.getByTestId('limitation-adjust-field-reason')).toHaveTextContent(L.limitation.adjust.required);
      expect(api.post).not.toHaveBeenCalled();
    });

    it('starts from the day stored, and sends the day, the reason and the stamp read', async () => {
      open('MANUAL');
      expect(screen.getByTestId('limitation-adjust-ends-on')).toHaveValue('2028-03-08');
      fireEvent.change(screen.getByTestId('limitation-adjust-ends-on'), { target: { value: '2031-06-30' } });
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), 'Theo công văn 12');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/limitation/manual', {
        endsOn: '2031-06-30',
        reason: 'Theo công văn 12',
        expectedUpdatedAt: ENTRY.updatedAt,
      });
    });

    it('says it is saved, and reads the entry again only when closed', async () => {
      const props = open('MANUAL');
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), 'Theo công văn 12');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(await screen.findByTestId('limitation-adjust-done')).toHaveTextContent(L.limitation.adjust.done.MANUAL);
      expect(props.onDone).not.toHaveBeenCalled();
      await userEvent.click(screen.getByTestId('limitation-adjust-close'));
      expect(props.onDone).toHaveBeenCalledTimes(1);
    });

    it('does not send twice while the first is on its way', async () => {
      vi.mocked(api.post).mockReturnValue(new Promise(() => undefined));
      open('MANUAL');
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), 'x');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(screen.getByTestId('limitation-adjust-confirm')).toBeDisabled();
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(api.post).toHaveBeenCalledTimes(1);
    });
  });

  describe('Không áp dụng', () => {
    it('names what follows, needs a reason, and sends only the reason and the stamp', async () => {
      open('NOT_APPLICABLE');
      expect(screen.getByText(L.limitation.adjust.notApplicableWarning)).toBeInTheDocument();
      expect(screen.queryByTestId('limitation-adjust-ends-on')).toBeNull();
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(screen.getByTestId('limitation-adjust-field-reason')).toHaveTextContent(L.limitation.adjust.required);
      expect(api.post).not.toHaveBeenCalled();
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), 'Tội danh không có thời hiệu');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/limitation/not-applicable', {
        reason: 'Tội danh không có thời hiệu',
        expectedUpdatedAt: ENTRY.updatedAt,
      });
    });
  });

  describe('Tính lại theo quy tắc', () => {
    it('shows the date the rule gives before it is confirmed, and asks for no reason', async () => {
      vi.mocked(api.post).mockImplementation((url: string) =>
        Promise.resolve({
          data: url.endsWith('/preview')
            ? {
                status: 'COMPUTED',
                endsOn: '2028-03-08',
                mode: 'BY_OCCURRENCE',
                explanation: { anchor: 'OCCURRED_ON', anchorOn: '2018-03-08', years: 10, severity: 'NGHIEM_TRONG' },
                missing: [],
              }
            : {},
        }),
      );
      open('RECOMPUTE');
      expect(screen.getByText(L.limitation.adjust.recomputeWarning)).toBeInTheDocument();
      expect(await screen.findByTestId('limitation-date')).toHaveTextContent('08/03/2028');
      expect(screen.queryByTestId('limitation-adjust-reason')).toBeNull();
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      await waitFor(() =>
        expect(api.post).toHaveBeenCalledWith('/stay-register/entries/e-1/limitation/recompute', {
          expectedUpdatedAt: ENTRY.updatedAt,
        }),
      );
    });
  });

  describe('what the server refuses', () => {
    it('puts a missing reason next to its cell', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(400, 'STAY_REQUIRED_FIELD_MISSING', [{ field: 'reason' }]));
      open('MANUAL');
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), ' ');
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), 'x');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(await screen.findByTestId('limitation-adjust-field-reason')).toHaveTextContent(L.limitation.adjust.required);
    });

    it('a change by someone else meanwhile (409) offers to read the entry again and keeps what was typed', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_ENTRY_CHANGED'));
      const props = open('MANUAL');
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), 'Giữ nguyên chữ này');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(await screen.findByTestId('limitation-adjust-error')).toHaveTextContent(L.errors.STAY_ENTRY_CHANGED);
      expect(screen.getByTestId('limitation-adjust-reason')).toHaveValue('Giữ nguyên chữ này');
      await userEvent.click(screen.getByRole('button', { name: L.limitation.adjust.reload }));
      expect(props.onReload).toHaveBeenCalledTimes(1);
    });

    it('an entry that ended meanwhile is said in words, never as a code', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(409, 'STAY_LIMITATION_ENTRY_ENDED'));
      open('NOT_APPLICABLE');
      await userEvent.type(screen.getByTestId('limitation-adjust-reason'), 'x');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      const error = await screen.findByTestId('limitation-adjust-error');
      expect(error).toHaveTextContent(L.errors.STAY_LIMITATION_ENTRY_ENDED);
      expect(error).not.toHaveTextContent('STAY_');
    });

    it('a refusal for the right (403) is explained, not a blank screen', async () => {
      vi.mocked(api.post).mockRejectedValue(refusal(403, 'FORBIDDEN'));
      open('RECOMPUTE');
      await userEvent.click(screen.getByTestId('limitation-adjust-confirm'));
      expect(await screen.findByTestId('limitation-adjust-error')).toHaveTextContent(L.forbidden);
    });
  });

  it('closing before saving hands nothing back', async () => {
    const props = open('MANUAL');
    await userEvent.click(screen.getByRole('button', { name: L.limitation.adjust.cancel }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onDone).not.toHaveBeenCalled();
  });
});
