import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StayRegisterKind } from '@/shared/enums/generated';
import { useRestoreUnpublished } from '../useRestoreUnpublished';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { get } }));

const answer = (governed: boolean) => ({
  data: { data: { governed, actions: [{ code: 'RESTORE_DISCONTINUED', reasons: ['ACTION_NOT_IN_PUBLISHED_RULE'] }] } },
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

const locked = () =>
  renderHook(() => useRestoreUnpublished({ caseId: 'c-1', register: StayRegisterKind.DISCONTINUATION }, true), { wrapper })
    .result;

describe('useRestoreUnpublished', () => {
  beforeEach(() => get.mockReset());

  it('locks "Phục hồi" of a case under legal actions whose restoring action is not published (AC-113)', async () => {
    get.mockResolvedValue(answer(true));
    const result = locked();
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('locks nothing for a case not taken over: the server restores it without a legal action', async () => {
    get.mockResolvedValue(answer(false));
    const result = locked();
    await waitFor(() => expect(get).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 20));
    expect(result.current).toBe(false);
  });
});
