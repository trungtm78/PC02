import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement } from 'react';
import { api } from '@/lib/api';
import type { DocumentNumberTemplate } from '../../types';
import { TemplateFormModal } from '../TemplateFormModal';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const noop = vi.fn().mockResolvedValue(undefined);

/** The modal reads the shared setting through react-query and links to the settings screen. */
function render(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const settingIs = (value: string | null) =>
  vi.mocked(api.get).mockResolvedValue({
    data: { data: value === null ? [] : [{ key: 'NAM_DANH_SO_BAT_DAU', value }] },
  } as never);

beforeEach(() => settingIs('15/12'));

describe('TemplateFormModal', () => {
  it('does not offer a custom documentType option', () => {
    render(
      <TemplateFormModal
        template={null}
        onClose={noop}
        onSave={noop}
        isSaving={false}
      />,
    );

    // The __custom__ sentinel option must not exist — backend rejects unknown documentTypes
    const customOption = screen.queryByRole('option', { name: /tùy chỉnh/i });
    expect(customOption).toBeNull();
  });

  it('shows all valid document type options', () => {
    render(
      <TemplateFormModal
        template={null}
        onClose={noop}
        onSave={noop}
        isSaving={false}
      />,
    );

    for (const type of ['INCIDENT', 'CASE', 'PETITION', 'PROPOSAL', 'DELEGATION', 'EVIDENCE']) {
      expect(screen.getByRole('option', { name: type })).toBeInTheDocument();
    }
  });
});


// The day the numbering year begins is ONE setting for every number (16/12/2026): the template form shows it, links to
// "Cấu hình hệ thống", and never sends a start day of its own.
const yearlyPetition = (counterConfig: DocumentNumberTemplate['counterConfig']): DocumentNumberTemplate => ({
  id: 't1',
  name: 'Số tiếp nhận đơn thư',
  documentType: 'PETITION',
  isActive: true,
  separator: '-',
  inputMode: 'AUTO',
  segments: [{ type: 'FORMULA', fn: 'FORMAT', source: 'NOW', pattern: 'YYYY' }, { type: 'COUNTER' }],
  counterConfig,
  createdAt: '',
  updatedAt: '',
  createdById: 'u',
});
const BASE = { resetPeriod: 'YEARLY' as const, minValue: 1, maxValue: 99999, padding: 1 };

describe('TemplateFormModal: the day the numbering year begins is the shared setting', () => {
  it('shows the setting and links to the settings screen; there is no field to type it', async () => {
    render(<TemplateFormModal template={null} onClose={noop} onSave={noop} isSaving={false} />);
    expect(await screen.findByText(/15\/12/)).toBeInTheDocument();
    expect(screen.getByTestId('year-start-settings-link')).toHaveAttribute('href', '/admin/settings');
    expect(screen.queryByTestId('year-start-day')).toBeNull();
  });

  it('without the setting it says the calendar year', async () => {
    settingIs(null);
    render(<TemplateFormModal template={null} onClose={noop} onSave={noop} isSaving={false} />);
    expect(await screen.findByText(/theo năm dương lịch/)).toBeInTheDocument();
  });

  it('a template that still carries yearStartsOn is saved without it', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <TemplateFormModal
        template={yearlyPetition({ ...BASE, yearStartsOn: { month: 12, day: 15 } })}
        onClose={noop}
        onSave={onSave}
        isSaving={false}
      />,
    );
    fireEvent.submit(document.getElementById('template-form')!);
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].counterConfig).toEqual(BASE);
  });

  it('only a yearly counter shows it', () => {
    render(<TemplateFormModal template={null} onClose={noop} onSave={noop} isSaving={false} />);
    fireEvent.change(screen.getByDisplayValue('Hàng năm'), { target: { value: 'MONTHLY' } });
    expect(screen.queryByTestId('year-start-info')).toBeNull();
  });
});
