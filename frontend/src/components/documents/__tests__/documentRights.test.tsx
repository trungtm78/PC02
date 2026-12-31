/** Files of a record: what is offered by permission, refused is not failed, and files refused as they are chosen. */
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { authStore, type AuthUser } from '@/stores/auth.store';
import { EntityDocumentsTab } from '../EntityDocumentsTab';

const get = vi.fn();
const post = vi.fn();
vi.mock('@/lib/api', () => ({ api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }));
vi.mock('@/hooks/useCatalog', () => ({
  useCatalog: () => ({
    options: [{ code: 'VAN_BAN', label: 'Văn bản' }, { code: 'KET_QUA_DON_VI_XU_LY', label: 'Kết quả' }],
  }),
}));

const signIn = (...permissions: string[]) =>
  authStore.setProfile({
    id: 'u1', email: 'a@b.c', username: 'u', role: 'OFFICER', canDispatch: false, teams: [], primaryTeam: null, permissions,
  } as unknown as AuthUser);
const answer = (status: number) => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError('x', 'ERR', config, null, {
    status, statusText: '', headers: {}, config, data: { error: { code: 'FORBIDDEN', message: 'Insufficient permissions', details: [] } },
  });
};
const file = { id: 'd1', title: 'Biên bản', documentType: 'VAN_BAN', uploadedBy: { lastName: 'Trần', firstName: 'B' } };

beforeEach(() => {
  sessionStorage.clear();
  get.mockReset().mockResolvedValue({ data: { data: [file] } });
  post.mockReset().mockResolvedValue({ data: {} });
});

it.each(['case', 'petition'] as const)('BH-12, BH-40: a refusal on a %s says so, with no retry and no upload', async (kind) => {
  signIn('read:Petition', 'write:Document');
  get.mockRejectedValue(answer(403));
  render(<EntityDocumentsTab entityKind={kind} entityId="x" />);
  expect(await screen.findByTestId('documents-refused')).toHaveTextContent('không gồm xem tài liệu');
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText(/Insufficient/)).toBeNull();
});

it('a server that is down is a failure, which can be retried', async () => {
  signIn('read:Document', 'write:Document');
  get.mockRejectedValue(answer(500));
  render(<EntityDocumentsTab entityKind="case" entityId="x" />);
  expect(await screen.findByTestId('documents-load-failed')).toBeInTheDocument();
});

it('reading alone offers neither upload nor delete; the uploader is named', async () => {
  signIn('read:Document');
  render(<EntityDocumentsTab entityKind="case" entityId="x" />);
  expect(await screen.findByText(/Trần B tải lên/)).toBeInTheDocument();
  expect(screen.queryByTestId('btn-mo-tai-len')).toBeNull();
  expect(screen.queryByTitle('Xóa')).toBeNull();
});

it('whoever only reports adds result files to a petition, and nothing to a case', async () => {
  signIn('reportResult:Petition');
  const { unmount } = render(<EntityDocumentsTab entityKind="petition" entityId="x" />);
  fireEvent.click(await screen.findByTestId('btn-mo-tai-len'));
  expect([...screen.getByTestId<HTMLSelectElement>('doc-type-select').options].map((o) => o.value)).toEqual(['KET_QUA_DON_VI_XU_LY']);
  unmount();
  render(<EntityDocumentsTab entityKind="case" entityId="x" />);
  await screen.findByText('Biên bản');
  expect(screen.queryByTestId('btn-mo-tai-len')).toBeNull();
});

it('BH-52: a wrong kind and a too large file are said when chosen; the good one goes under its own name', async () => {
  signIn('read:Document', 'write:Document');
  render(<EntityDocumentsTab entityKind="case" entityId="x" />);
  fireEvent.click(await screen.findByTestId('btn-mo-tai-len'));
  const big = new File(['x'], 'lớn.pdf');
  Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [big, new File(['x'], 'lạ.exe'), new File(['x'], 'Biên bản.pdf')] },
  });
  expect(screen.getByTestId('loi-tai-len')).toHaveTextContent('lớn.pdf: tệp lớn hơn 10 MB; lạ.exe: loại tệp không được hỗ trợ');
  fireEvent.click(screen.getByTestId('btn-tai-len'));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect((post.mock.calls[0][1] as FormData).get('title')).toBe('Biên bản');
});
