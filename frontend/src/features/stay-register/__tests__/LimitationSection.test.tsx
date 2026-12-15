import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayDiscontinuation } from '@/locales/stayDiscontinuation.vi';
import { LimitationSection } from '../components/LimitationSection';
import type { StayEntryDetail } from '../types';

/**
 * The limitation block of an entry's form says where the entry stands, in the words and the colour of its row of the
 * list (BR-10, J-01 step 3); the discontinuation register says it in words alone (BR-29, AC-97).
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@/hooks/usePermission', () => ({ usePermission: () => ({ permissions: [] }) }));

const detail = (over: Partial<StayEntryDetail>) =>
  ({
    id: 'e-1',
    status: 'ACTIVE',
    limitationEndsOn: '2027-02-14',
    limitationMode: 'MANUAL',
    limitationAdjustReason: null,
    alert: null,
    limitationState: null,
    ...over,
  }) as unknown as StayEntryDetail;

function show(entry: StayEntryDetail, dirty = false) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LimitationSection
        register="SUSPENSION"
        detail={entry}
        form={{ severity: '', occurredOn: '', receivedOn: '' }}
        masked={[]}
        dirty={dirty}
        onReload={vi.fn()}
        onChanged={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

const RED = { level: 'RED' as const, timeLeft: { kind: 'REMAINING' as const, months: 2, days: 3 } };

describe('LimitationSection: where the stored entry stands', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
  });

  it('says the level and the time left, marked with the level for its colour', () => {
    show(detail({ alert: RED }));
    const badge = screen.getByText('Đỏ · còn 2 tháng 3 ngày');
    expect(badge).toHaveAttribute('data-level', 'RED');
  });

  it('says nothing of it while something typed is not saved: the date may no longer be the stored one', () => {
    show(detail({ alert: RED }), true);
    expect(screen.queryByText('Đỏ · còn 2 tháng 3 ngày')).toBeNull();
  });

  it('of the discontinuation register: "Còn thời hiệu tới …" without a level', () => {
    show(detail({ limitationState: 'RUNNING' }));
    const said = screen.getByText(stayDiscontinuation.list.limitation.running('14/02/2027'));
    expect(said).toHaveAttribute('data-state', 'RUNNING');
    expect(said).not.toHaveAttribute('data-level');
  });
});
