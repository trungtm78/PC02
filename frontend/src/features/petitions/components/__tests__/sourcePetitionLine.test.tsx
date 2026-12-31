// BH-36: a case or an incident made from a petition showed an empty "source petition".
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { CaseProvenancePicker } from '@/pages/cases/CaseFormPage/CaseProvenancePicker';
import { SourcePetitionLine } from '../SourcePetitionLine';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));
const get = vi.mocked(api.get);

const show = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const refuse = (status: number) =>
  get.mockRejectedValue(Object.assign(new Error(), { isAxiosError: true, response: { status, data: {} } }));

beforeEach(() => vi.clearAllMocks());

describe('the source petition of a record', () => {
  it('is named as the lists do, with a way to open it', async () => {
    get.mockResolvedValue({ data: { data: { stt: '2027-692', senderName: 'Sender', receivedDate: '2026-12-31T00:00:00Z' } } });
    show(<SourcePetitionLine petitionId="p1" />);
    await waitFor(() => expect(screen.getByTestId('source-petition')).toHaveTextContent('27-692, Sender, 31/12/2026'));
    expect(screen.getByRole('link', { name: 'Mở đơn gốc' })).toHaveAttribute('href', '/petitions/p1');
  });

  it.each([
    [403, 'bạn không xem được'],
    [404, 'đã bị xoá'],
    [500, 'Chưa tải được'],
  ])('answered %i, it says why it is not shown', async (status, words) => {
    refuse(status);
    show(<SourcePetitionLine petitionId="p1" />);
    await waitFor(() => expect(screen.getByTestId('source-petition')).toHaveTextContent(words));
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('the case form shows the petition the case took, which the list of free petitions no longer has', async () => {
    get.mockImplementation((url: string) =>
      Promise.resolve({ data: { data: url === '/petitions/p1' ? { stt: '2027-692', senderName: 'Sender' } : [] } }),
    );
    show(
      <CaseProvenancePicker
        provenance="FROM_PETITION" linkedPetitionId="p1" linkedIncidentId="" sourceDocumentNote=""
        expectedPetitionUpdatedAt="" expectedIncidentUpdatedAt="" errors={{}} update={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('source-petition')).toHaveTextContent('27-692, Sender'));
  });
});
