import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { AppSidebar } from '../AppSidebar';

vi.mock('@/hooks/useBadgeCounts', () => ({ useBadgeCounts: () => ({ counts: {}, refresh: vi.fn() }) }));
vi.mock('@/lib/features', () => ({
  useMenuSections: () => [
    {
      id: 'business',
      label: 'Nghiệp vụ chính',
      icon: FileText,
      items: [{ id: 'petitions-list', label: 'Danh sách đơn thư', icon: FileText, path: '/petitions', order: 1 }],
    },
  ],
}));

const type = (value: string) => {
  render(
    <MemoryRouter>
      <AppSidebar />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByTestId('sidebar-search'), { target: { value } });
};

/** BH-48: officers type without accents. */
describe('AppSidebar: searching the menu', () => {
  it.each(['don thu', 'ĐƠN THƯ', ' Đơn thư '])('finds "Danh sách đơn thư" by "%s"', (typed) => {
    type(typed);
    expect(screen.getByTestId('sidebar-search-petitions-list')).toBeInTheDocument();
  });

  it('says so when nothing has that name', () => {
    type('xyz');
    expect(screen.getByRole('status')).toHaveTextContent('Không có mục nào tên như "xyz"');
  });
});
