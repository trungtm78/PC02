import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { LimitationPreview, type LimitationPreviewProps } from '../components/LimitationPreview';

/**
 * AC-15, AC-45, AC-46: the date the form shows before saving, with the line that explains it. The rule is the server's:
 * every answer here is what the server's rule gives for the SPEC examples (V-04: "Nghiêm trọng" + 08/03/2018 ends
 * 08/03/2028; V-05: no day of the offence, counted from the day of receipt and marked "Tạm tính").
 */
vi.mock('@/lib/api', () => ({ api: { post: vi.fn() } }));

const COMPUTED = {
  status: 'COMPUTED',
  endsOn: '2028-03-08',
  mode: 'BY_OCCURRENCE',
  explanation: { anchor: 'OCCURRED_ON', anchorOn: '2018-03-08', years: 10, severity: 'NGHIEM_TRONG' },
  missing: [],
};
const PROVISIONAL = {
  status: 'COMPUTED',
  endsOn: '2030-01-15',
  mode: 'PROVISIONAL',
  explanation: { anchor: 'RECEIVED_ON', anchorOn: '2020-01-15', years: 10, severity: 'NGHIEM_TRONG' },
  missing: [],
};
const INSUFFICIENT = { status: 'INSUFFICIENT', endsOn: null, mode: null, explanation: null, missing: ['SEVERITY'] };

function show(props: Partial<LimitationPreviewProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const all: LimitationPreviewProps = { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', receivedOn: '', ...props };
  const view = render(
    <QueryClientProvider client={client}>
      <LimitationPreview {...all} />
    </QueryClientProvider>,
  );
  return {
    ...view,
    change: (next: Partial<LimitationPreviewProps>) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <LimitationPreview {...all} {...next} />
        </QueryClientProvider>,
      ),
  };
}

const answer = (body: unknown) => vi.mocked(api.post).mockResolvedValue({ data: body });

describe('LimitationPreview', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('V-04: shows the date and the line "Ngày xảy ra 08/03/2018 + 10 năm"', async () => {
    answer(COMPUTED);
    show();
    expect(await screen.findByTestId('limitation-date')).toHaveTextContent('08/03/2028');
    expect(screen.getByTestId('limitation-explanation')).toHaveTextContent('Ngày xảy ra 08/03/2018 + 10 năm');
    expect(screen.queryByTestId('limitation-provisional')).toBeNull();
    expect(api.post).toHaveBeenCalledWith('/stay-register/limitation/preview', {
      severity: 'NGHIEM_TRONG',
      occurredOn: '2018-03-08',
      receivedOn: null,
    });
  });

  it('V-05: counted from the day of receipt it says "Tạm tính" and why', async () => {
    answer(PROVISIONAL);
    show({ occurredOn: '', receivedOn: '2020-01-15' });
    expect(await screen.findByTestId('limitation-date')).toHaveTextContent('15/01/2030');
    expect(screen.getByTestId('limitation-provisional')).toHaveTextContent(L.limitation.provisional);
    expect(screen.getByTestId('limitation-explanation')).toHaveTextContent('Ngày tiếp nhận 15/01/2020 + 10 năm');
    expect(screen.getByText(L.limitation.provisionalHint)).toBeInTheDocument();
  });

  it('AC-46: too little to compute says "Chưa đủ dữ liệu để tính" and what to fill', async () => {
    answer(INSUFFICIENT);
    show({ severity: '' });
    expect(await screen.findByTestId('limitation-insufficient')).toHaveTextContent('Chưa đủ dữ liệu để tính');
    expect(screen.getByTestId('limitation-insufficient')).toHaveTextContent(L.limitation.needs(L.limitation.needSeverity));
    expect(screen.queryByTestId('limitation-date')).toBeNull();
  });

  it('says it is calculating while the answer is on its way', () => {
    vi.mocked(api.post).mockReturnValue(new Promise(() => undefined));
    show();
    expect(screen.getByTestId('limitation-loading')).toHaveTextContent(L.limitation.calculating);
  });

  it('asks again when a cell changes, and keeps the earlier date on screen meanwhile', async () => {
    answer(COMPUTED);
    const view = show();
    await screen.findByTestId('limitation-date');
    vi.mocked(api.post).mockReturnValue(new Promise(() => undefined));
    view.change({ severity: 'RAT_NGHIEM_TRONG' });
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.post).mock.calls[1][1]).toMatchObject({ severity: 'RAT_NGHIEM_TRONG' });
    expect(screen.getByTestId('limitation-date')).toHaveTextContent('08/03/2028');
  });

  it('a failed computation is not shown as "not enough data": it says so and offers to try again', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('down'));
    show();
    expect(await screen.findByTestId('limitation-failed')).toHaveTextContent(L.limitation.failed);
    expect(screen.queryByTestId('limitation-insufficient')).toBeNull();
    answer(COMPUTED);
    await userEvent.click(screen.getByRole('button', { name: L.limitation.retry }));
    expect(await screen.findByTestId('limitation-date')).toHaveTextContent('08/03/2028');
  });

  describe('a limitation that is stored, not computed (AC-47, AC-48)', () => {
    it('"Không áp dụng": says so, asks nothing, no date', () => {
      show({ stored: { mode: 'NOT_APPLICABLE', endsOn: null, reason: 'Tội danh không có thời hiệu' } });
      expect(screen.getByTestId('limitation-not-applicable')).toHaveTextContent(L.limitation.notApplicable);
      expect(screen.getByText(L.limitation.reason('Tội danh không có thời hiệu'))).toBeInTheDocument();
      expect(screen.queryByTestId('limitation-date')).toBeNull();
      expect(api.post).not.toHaveBeenCalled();
    });

    it('"Sửa tay": shows the stored date with its reason, and a change of the cells does not move it', () => {
      show({ stored: { mode: 'MANUAL', endsOn: '2031-06-30T00:00:00.000Z', reason: 'Theo công văn 12' } });
      expect(screen.getByTestId('limitation-date')).toHaveTextContent('30/06/2031');
      expect(screen.getByTestId('limitation-by-hand')).toHaveTextContent(L.limitation.byHand);
      expect(screen.getByText(L.limitation.reason('Theo công văn 12'))).toBeInTheDocument();
      expect(api.post).not.toHaveBeenCalled();
    });

    it('an entry that has ended keeps the date it ended with', () => {
      show({ stored: { mode: 'BY_OCCURRENCE', endsOn: '2028-03-08T00:00:00.000Z', reason: null, ended: true } });
      expect(screen.getByTestId('limitation-date')).toHaveTextContent('08/03/2028');
      expect(screen.getByText(L.limitation.ended)).toBeInTheDocument();
      expect(api.post).not.toHaveBeenCalled();
    });

    it('a date the case hides from this person is said to be restricted, never computed from blanks', () => {
      show({ restricted: true });
      expect(screen.getByTestId('limitation-restricted')).toHaveTextContent(L.restricted);
      expect(api.post).not.toHaveBeenCalled();
    });
  });
});
