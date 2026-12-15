// AC-103, E-04, BR-36: a suspended or discontinued record that has an entry in force in a register is not deleted, and the
// refusal leads to that entry. The server sends the code and, to a person who may read the register, the entry.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DeleteResourceModalProvider } from '../DeleteResourceModalProvider';
import { useDeleteResourceModal } from '../DeleteResourceModalContext';
import { api } from '@/lib/api';
import { stayRegister as L } from '@/locales/stayRegister.vi';

vi.mock('@/lib/api', () => ({ api: { delete: vi.fn() } }));
const mockApi = api as unknown as { delete: ReturnType<typeof vi.fn> };

function Opener() {
  const modal = useDeleteResourceModal();
  return (
    <button data-testid="open" onClick={() => modal.open({ resourceType: 'incidents', recordId: 'R1' })}>
      open
    </button>
  );
}

const refuse = (details: unknown[]) =>
  mockApi.delete.mockRejectedValue({
    isAxiosError: true,
    response: {
      status: 409,
      data: { success: false, error: { code: 'STAY_RECORD_HAS_ACTIVE_ENTRY', message: 'STAY_RECORD_HAS_ACTIVE_ENTRY', details } },
    },
  });

async function confirmDelete() {
  render(
    <MemoryRouter>
      <DeleteResourceModalProvider>
        <Opener />
      </DeleteResourceModalProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByTestId('open'));
  fireEvent.change(screen.getByTestId('input-ly-do-xoa'), { target: { value: 'Entered twice by mistake' } });
  fireEvent.click(screen.getByTestId('btn-confirm-delete'));
  return screen.findByRole('alert');
}

beforeEach(() => vi.clearAllMocks());

describe('deleting a record that has an entry in force in a register', () => {
  it.each([
    ['TDC-2026-00009', '/so-tam-dinh-chi/E9'],
    ['DC-2026-00004', '/so-dinh-chi/E9'],
  ])('words the refusal and leads to the entry %s', async (code, href) => {
    refuse([{ entryId: 'E9', code }]);
    const alert = await confirmDelete();
    expect(alert).toHaveTextContent(L.errors.STAY_RECORD_HAS_ACTIVE_ENTRY);
    expect(alert).toHaveTextContent('trạng thái Tiếp nhận');
    expect(screen.getByRole('link', { name: new RegExp(code) })).toHaveAttribute('href', href);
    expect(screen.getByTestId('delete-confirm-modal').textContent).not.toMatch(/STAY_|entryId|\{/);
  });

  it('offers no link to a person who may not read the register (BR-18)', async () => {
    refuse([]);
    const alert = await confirmDelete();
    expect(alert).toHaveTextContent(L.errors.STAY_RECORD_HAS_ACTIVE_ENTRY);
    expect(screen.queryByRole('link')).toBeNull();
    expect(alert.textContent).not.toMatch(/STAY_/);
  });

  it('closes the box when the link to the entry is followed', async () => {
    refuse([{ entryId: 'E9', code: 'TDC-2026-00009' }]);
    await confirmDelete();
    fireEvent.click(screen.getByRole('link', { name: /TDC-2026-00009/ }));
    expect(screen.queryByTestId('delete-confirm-modal')).toBeNull();
  });
});
