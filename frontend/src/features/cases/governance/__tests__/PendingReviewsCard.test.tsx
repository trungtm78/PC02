import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { api } from '@/lib/api';
import { pendingReviews as T } from '@/locales/pendingReviews.vi';
import { PendingReviewsCard } from '../PendingReviewsCard';

/** QR-16, J-05 step 3: the reviewer sees the decisions that wait for them on the first screen, with their number. */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const show = () =>
  render(
    <MemoryRouter>
      <PendingReviewsCard />
    </MemoryRouter>,
  );
const answer = (total: number, items: unknown[]) =>
  vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: { total, items } } });

describe('PendingReviewsCard', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
  });

  it('says how many wait and opens each on the form of its action', async () => {
    answer(7, [
      { requestId: 'r1', caseId: 'c1', caseCode: 'VA-1', actionCode: 'SUSPEND_INITIAL', actionLabel: 'Tạm đình chỉ điều tra vụ án' },
      { requestId: 'r2', caseId: 'c2', caseCode: null, actionCode: 'VERIFY_PHASE', actionLabel: null },
    ]);
    show();
    expect(await screen.findByText(T.title(7))).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/cases/governance/pending-reviews');
    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', '/cases/c1/governance?tab=legal&action=r1');
    expect(links[0]).toHaveTextContent('Tạm đình chỉ điều tra vụ án · VA-1');
    expect(links[1]).toHaveTextContent(T.someAction);
    expect(screen.getByText(T.more(5))).toBeInTheDocument();
  });

  it('is not drawn when nothing waits', async () => {
    answer(0, []);
    const { container } = show();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('is not drawn for who may not read it', async () => {
    vi.mocked(api.get).mockRejectedValue({ isAxiosError: true, response: { status: 403 } });
    const { container } = show();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('a load that failed is not "nothing waits": it says so and can be tried again', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('boom'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(T.failed);
    answer(1, [{ requestId: 'r1', caseId: 'c1', caseCode: 'VA-1', actionCode: 'X', actionLabel: null }]);
    await userEvent.click(screen.getByRole('button', { name: T.retry }));
    expect(await screen.findByText(T.title(1))).toBeInTheDocument();
  });
});
