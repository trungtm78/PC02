import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { caseDetailReads as T } from '@/locales/caseDetailReads.vi';
import CaseDetailPage from '../CaseDetailPage';

/**
 * The accused of a case on its own screen. The header and "Thông tin pháp lý" count the people the case record holds
 * (never the hand-typed `subjectsCount` column, which is 0 on migrated records), and a read that was refused or failed
 * is said as such, never as "there are none".
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
Element.prototype.scrollIntoView = vi.fn();

const PEOPLE = [
  { id: 's1', fullName: 'Accused One', dateOfBirth: '1985-04-02T00:00:00.000Z', type: 'SUSPECT' },
  { id: 's2', fullName: 'Accused Two', dateOfBirth: null, type: 'SUSPECT' },
  { id: 'v1', fullName: 'Victim One', dateOfBirth: null, type: 'VICTIM' },
];

type ListAnswer = { rows: unknown[] } | { status: number };

function answerList(answer: ListAnswer) {
  if ('status' in answer) {
    return Promise.reject(Object.assign(new Error('request failed'), { isAxiosError: true, response: { status: answer.status } }));
  }
  return Promise.resolve({ data: { data: answer.rows, total: answer.rows.length } });
}

function serve(options: { subjects?: unknown[]; accused?: ListAnswer; victims?: ListAnswer; lawyers?: ListAnswer }) {
  const record = {
    id: 'c1', name: 'Synthetic case', caseCode: 'VA-1', status: 'DANG_DIEU_TRA', quyenGhi: true,
    updatedAt: '2026-12-10T01:00:00.000Z', subjectsCount: 0,
    ...(options.subjects && { subjects: options.subjects }),
  };
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url.startsWith('/subjects') && url.includes('type=SUSPECT')) return answerList(options.accused ?? { rows: [] });
    if (url.startsWith('/subjects') && url.includes('type=VICTIM')) return answerList(options.victims ?? { rows: [] });
    if (url.startsWith('/lawyers')) return answerList(options.lawyers ?? { rows: [] });
    if (url.endsWith('/capabilities')) {
      return Promise.resolve({ data: { data: { canEdit: true, canDispatch: false, caseAccessMode: 'INTERNAL', governed: false, enabled: false } } });
    }
    return Promise.resolve({ data: { data: url === '/cases/c1' ? record : [] } });
  });
}

async function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/cases/c1']}>
        <Routes>
          <Route path="/cases/:id" element={<CaseDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByTestId('detail-tabs');
}

const openTab = async (tab: 'defendants' | 'lawyers') => {
  fireEvent.click(screen.getByTestId(`tab-${tab}`));
  return screen.findByTestId(`tab-content-${tab}`);
};

afterEach(() => vi.clearAllMocks());

describe('the number of accused of a case', () => {
  it('counts the accused of the case record, in the header and in the legal information', async () => {
    serve({ subjects: PEOPLE });
    await renderPage();
    expect(screen.getByTestId('header-accused-count')).toHaveTextContent('2 người');
    expect(screen.getByTestId('legal-accused-count')).toHaveTextContent('2 người');
    expect(screen.getByTestId('tab-defendants')).toHaveTextContent('2');
  });

  it('says it is not known, not zero, when the record came without its people', async () => {
    serve({});
    await renderPage();
    expect(screen.getByTestId('header-accused-count')).toHaveTextContent(T.unknownCount);
    expect(screen.queryByText('0 người')).toBeNull();
  });

  it('keeps the count after a write that answers without the people of the case', async () => {
    serve({ subjects: PEOPLE });
    vi.mocked(api.put).mockResolvedValue({ data: { data: { id: 'c1', name: 'Synthetic case', status: 'DA_KET_LUAN' } } });
    await renderPage();
    fireEvent.click(screen.getByTestId('btn-update-progress'));
    fireEvent.change(await screen.findByTestId('select-progress-status'), { target: { value: 'DA_KET_LUAN' } });
    fireEvent.click(screen.getByTestId('btn-progress-save'));
    await waitFor(() => expect(screen.queryByTestId('select-progress-status')).toBeNull());
    expect(screen.getByTestId('header-accused-count')).toHaveTextContent('2 người');
  });

  it('follows the list once the tab has read it', async () => {
    serve({ subjects: PEOPLE, accused: { rows: [{ id: 's1', fullName: 'Accused One' }] } });
    await renderPage();
    await openTab('defendants');
    await waitFor(() => expect(screen.getByTestId('header-accused-count')).toHaveTextContent('1 người'));
  });
});

describe('the tab of the accused when the list cannot be read', () => {
  it('says the reader may not see the details, keeps the names the case record gives, and offers no change', async () => {
    serve({ subjects: PEOPLE, accused: { status: 403 }, victims: { status: 403 } });
    await renderPage();
    const tab = await openTab('defendants');
    expect(await within(tab).findByTestId('accused-refused')).toHaveTextContent(T.accused.refused);
    expect(tab).toHaveTextContent('Accused One');
    expect(tab).toHaveTextContent('Accused Two');
    expect(tab).toHaveTextContent('Victim One');
    expect(tab).not.toHaveTextContent('Chưa có bị can nào');
    expect(tab).not.toHaveTextContent('Tổng cộng: 0');
    expect(screen.queryByTestId('btn-add-defendant')).toBeNull();
    expect(screen.queryByTestId('btn-edit-defendant-s1')).toBeNull();
    expect(screen.getByTestId('header-accused-count')).toHaveTextContent('2 người');
  });

  it('says the load failed, and reads again on request', async () => {
    serve({ subjects: PEOPLE, accused: { status: 500 } });
    await renderPage();
    const tab = await openTab('defendants');
    expect(await within(tab).findByTestId('accused-failed')).toHaveTextContent(T.accused.failed);
    expect(tab).not.toHaveTextContent('Chưa có bị can nào');
    serve({ subjects: PEOPLE, accused: { rows: [{ id: 's1', fullName: 'Accused One' }] } });
    fireEvent.click(screen.getByTestId('accused-retry'));
    expect(await screen.findByTestId('defendant-card-s1')).toBeInTheDocument();
  });

  it('says the victims could not be loaded instead of leaving them out', async () => {
    serve({ subjects: PEOPLE, accused: { rows: [] }, victims: { status: 500 } });
    await renderPage();
    const tab = await openTab('defendants');
    expect(await within(tab).findByText(T.accused.victimsFailed)).toBeInTheDocument();
  });

  it('still says there are none when the list was read and is empty', async () => {
    serve({ subjects: [] });
    await renderPage();
    const tab = await openTab('defendants');
    expect(await within(tab).findByText('Chưa có bị can nào')).toBeInTheDocument();
  });
});

describe('the tab of the lawyers when the list cannot be read', () => {
  it.each([
    [403, T.lawyers.refused],
    [500, T.lawyers.failed],
  ])('after a %s does not say no lawyer was assigned', async (status, text) => {
    serve({ lawyers: { status } });
    await renderPage();
    const tab = await openTab('lawyers');
    expect(await within(tab).findByText(text)).toBeInTheDocument();
    expect(tab).not.toHaveTextContent('Chưa có luật sư nào được gán');
  });
});
