import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import {
  PreviousManualLimitationHint,
  type PreviousManualLimitationHintProps,
} from '../components/PreviousManualLimitationHint';

/**
 * AC-123: when a record is suspended again and the time before its limitation was set by hand, the dialog says so, and
 * puts nothing in the cell: the limitation of the new entry stays the one the rule computes. The server answers the hint
 * only to who reads that earlier entry and its limitation (BR-18), so "no hint" is also what a person who may not read it
 * gets: the component draws nothing and never guesses.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const BY_HAND = {
  previousManualLimitation: {
    entryId: 'e1',
    code: 'TDC-2026-00001',
    endsOn: '1999-09-09',
    mode: 'MANUAL',
    reason: 'Theo ý kiến của Viện kiểm sát',
  },
};
const NOT_APPLICABLE = {
  previousManualLimitation: {
    entryId: 'e1',
    code: 'TDC-2026-00001',
    endsOn: null,
    mode: 'NOT_APPLICABLE',
    reason: 'Hồ sơ không áp dụng thời hiệu',
  },
};
const NONE = { previousManualLimitation: null };

function show(props: Partial<PreviousManualLimitationHintProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const all: PreviousManualLimitationHintProps = {
    register: StayRegisterKind.SUSPENSION,
    incidentId: 'inc-1',
    ...props,
  };
  return render(
    <QueryClientProvider client={client}>
      <PreviousManualLimitationHint {...all} />
    </QueryClientProvider>,
  );
}

const answer = (body: unknown) => vi.mocked(api.get).mockResolvedValue({ data: body });

describe('PreviousManualLimitationHint (AC-123)', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
  });

  it('says the date and the reason of the limitation set by hand the time before, and that this one is computed by the rule', async () => {
    answer(BY_HAND);
    show();
    const hint = await screen.findByTestId('previous-manual-limitation');
    expect(hint).toHaveTextContent(L.limitation.previousManual.byHand('09/09/1999', 'Theo ý kiến của Viện kiểm sát'));
    expect(hint).toHaveTextContent(L.limitation.previousManual.byRule);
  });

  it('says it for a limitation marked "not applicable" without inventing a date', async () => {
    answer(NOT_APPLICABLE);
    show();
    const hint = await screen.findByTestId('previous-manual-limitation');
    expect(hint).toHaveTextContent(L.limitation.previousManual.notApplicable('Hồ sơ không áp dụng thời hiệu'));
    expect(hint).not.toHaveTextContent('Invalid');
  });

  it('draws nothing when the time before was not set by hand, or the server answers no hint to this person', async () => {
    answer(NONE);
    show();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('previous-manual-limitation')).not.toBeInTheDocument();
  });

  it('draws nothing, and does not raise a warning, when the answer fails: it is a suggestion, never a blocker', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('network'));
    show();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('previous-manual-limitation')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks the register and the record it is opened on: an incident, or a case', async () => {
    answer(NONE);
    show({ incidentId: 'inc-1' });
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', {
        params: { register: 'SUSPENSION', incidentId: 'inc-1' },
      }),
    );
    vi.mocked(api.get).mockClear();
    show({ incidentId: undefined, caseId: 'case-1' });
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', {
        params: { register: 'SUSPENSION', caseId: 'case-1' },
      }),
    );
  });

  it('asks nothing for a record that has no id yet', async () => {
    show({ incidentId: undefined, caseId: undefined });
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByTestId('previous-manual-limitation')).not.toBeInTheDocument();
  });
});
