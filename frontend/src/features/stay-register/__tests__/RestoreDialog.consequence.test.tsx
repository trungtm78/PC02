import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { RestoreDialog } from '../components/RestoreDialog';

/**
 * "Phục hồi" of an entry about a case says what confirming will do to THIS case (QR-21): a case under legal actions only
 * gets a drafted action, any other goes back to investigation at once. Both are said only where which one it is cannot
 * be read.
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
afterEach(() => vi.clearAllMocks());

const ENTRY = {
  id: 'e-9',
  incidentId: null,
  caseId: 'case-1',
  recordKind: 'CASE' as const,
  register: 'DISCONTINUATION' as const,
  previousStatus: 'DANG_DIEU_TRA',
  decisionDate: '2026-03-03T00:00:00.000Z',
  updatedAt: '2026-12-10T01:00:00.000Z',
};

async function sentenceWhen(answer: Promise<unknown>) {
  vi.mocked(api.get).mockReturnValue(answer as never);
  const noop = () => undefined;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <RestoreDialog entry={ENTRY} onClose={noop} onRestored={noop} onOutdated={noop} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findByTestId('restore-case-sentence');
}

const governed = (value: boolean) => Promise.resolve({ data: { success: true, data: { governed: value, actions: [] } } });

describe('RestoreDialog: the consequence for this case', () => {
  it('a case under legal actions: confirming drafts an action, nothing changes yet', async () => {
    const sentence = await sentenceWhen(governed(true));
    await waitFor(() => expect(sentence).toHaveTextContent(D.restoreCase.sentenceGoverned));
    expect(sentence).not.toHaveTextContent(D.restoreCase.sentenceDirect);
  });

  it('a case not under them: confirming restores it at once', async () => {
    const sentence = await sentenceWhen(governed(false));
    await waitFor(() => expect(sentence).toHaveTextContent(D.restoreCase.sentenceDirect));
    expect(sentence).not.toHaveTextContent(D.restoreCase.sentenceGoverned);
  });

  it('when it cannot be read, both are said', async () => {
    const sentence = await sentenceWhen(Promise.reject(new Error('forbidden')));
    await waitFor(() => expect(sentence).toHaveTextContent(D.restoreCase.sentence));
  });
});
