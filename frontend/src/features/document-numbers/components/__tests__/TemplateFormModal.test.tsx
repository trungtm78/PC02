import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { DocumentNumberTemplate } from '../../types';
import { TemplateFormModal } from '../TemplateFormModal';

const noop = vi.fn().mockResolvedValue(undefined);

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


// The numbering year of the unit begins on 15/12 (hotfix 16/12/2026). The field is the way to change it from the
// screen, and setting 1/1 is the way back to the calendar year without a deploy.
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

describe('TemplateFormModal: the day the numbering year begins', () => {
  it('a new yearly template starts on 15/12', () => {
    render(<TemplateFormModal template={null} onClose={noop} onSave={noop} isSaving={false} />);
    expect(screen.getByTestId('year-start-day')).toHaveValue(15);
    expect(screen.getByTestId('year-start-month')).toHaveValue(12);
  });

  it('a template that has the key shows it, and saving untouched sends it back as it was', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <TemplateFormModal
        template={yearlyPetition({ ...BASE, yearStartsOn: { month: 12, day: 15 } })}
        onClose={noop}
        onSave={onSave}
        isSaving={false}
      />,
    );
    expect(screen.getByTestId('year-start-day')).toHaveValue(15);
    fireEvent.submit(document.getElementById('template-form')!);
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].counterConfig.yearStartsOn).toEqual({ month: 12, day: 15 });
  });

  it('a template without the key shows 1/1 and saving untouched does not add one', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<TemplateFormModal template={yearlyPetition(BASE)} onClose={noop} onSave={onSave} isSaving={false} />);
    expect(screen.getByTestId('year-start-day')).toHaveValue(1);
    expect(screen.getByTestId('year-start-month')).toHaveValue(1);
    fireEvent.submit(document.getElementById('template-form')!);
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].counterConfig.yearStartsOn).toBeUndefined();
  });

  it('setting 1/1 is saved (the way back to the calendar year)', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <TemplateFormModal
        template={yearlyPetition({ ...BASE, yearStartsOn: { month: 12, day: 15 } })}
        onClose={noop}
        onSave={onSave}
        isSaving={false}
      />,
    );
    fireEvent.change(screen.getByTestId('year-start-day'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('year-start-month'), { target: { value: '1' } });
    fireEvent.submit(document.getElementById('template-form')!);
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].counterConfig.yearStartsOn).toEqual({ month: 1, day: 1 });
  });

  it('29/02 is refused before anything is sent', () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<TemplateFormModal template={null} onClose={noop} onSave={onSave} isSaving={false} />);
    fireEvent.change(screen.getByTestId('year-start-day'), { target: { value: '29' } });
    fireEvent.change(screen.getByTestId('year-start-month'), { target: { value: '2' } });
    expect(screen.getByTestId('year-start-error')).toBeInTheDocument();
    fireEvent.submit(document.getElementById('template-form')!);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('only a yearly counter has the field', () => {
    render(<TemplateFormModal template={null} onClose={noop} onSave={noop} isSaving={false} />);
    fireEvent.change(screen.getByDisplayValue('Hàng năm'), { target: { value: 'MONTHLY' } });
    expect(screen.queryByTestId('year-start-field')).toBeNull();
  });
});
