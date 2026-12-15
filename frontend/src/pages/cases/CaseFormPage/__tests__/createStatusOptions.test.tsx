/**
 * Create form of a case: POST /cases refuses TAM_DINH_CHI / DINH_CHI (STAY_CASE_CREATE_STATUS_NOT_ALLOWED), so the
 * create form must neither offer them nor send them; the edit form is unchanged.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { HTMLAttributes } from 'react';
import { TabInfo } from '../tabs';
import { INITIAL_FORM_DATA } from '../types';
import { buildCreateCasePayload } from '../buildCreateCasePayload';
import { statusOptionsFor } from '../createStatusOptions';
import { stayRegister as stayRegisterVi } from '@/locales/stayRegister.vi';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(() => Promise.resolve({ data: { data: [] } })) } }));
vi.mock('@/lib/api-errors', () => ({ extractApiError: vi.fn(() => 'error') }));
vi.mock('@/lib/dates', () => ({ today: vi.fn(() => '2026-01-01') }));
vi.mock('@/hooks/useShortcut', () => ({ useShortcut: vi.fn() }));
vi.mock('@/components/form', () => ({
  FormInput: ({ label }: { label: string }) => <input aria-label={label} />,
  FormSelect: ({ label, options }: { label: string; options?: { value: string; label: string }[] }) => (
    <select aria-label={label}>
      {(options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
  FormTextarea: ({ label }: { label: string }) => <textarea aria-label={label} />,
  FormCurrency: ({ label }: { label: string }) => <input aria-label={label} />,
  FormPhone: ({ label }: { label: string }) => <input aria-label={label} />,
  FormInteger: ({ label }: { label: string }) => <input aria-label={label} />,
}));
vi.mock('@/components/inputs/CurrencyInput', () => ({ CurrencyInput: () => null }));
vi.mock('@/components/inputs/IntegerInput', () => ({ IntegerInput: () => null }));
vi.mock('@/components/shared', () => ({
  Card: ({ children, ...p }: HTMLAttributes<HTMLDivElement>) => <div {...p}>{children}</div>,
  CardHeader: ({ title }: { title: string }) => <h2>{title}</h2>,
  EmptyState: () => null,
  DataTable: () => null,
  ActionButtons: () => null,
  StatusBadge: () => null,
}));
vi.mock('@/components/FKSelect', () => ({
  FKSelect: ({ label }: { label: string }) => <select aria-label={label} />,
}));
vi.mock('@/components/ProvinceWardSelect', () => ({ ProvinceWardSelect: () => null }));
vi.mock('../CaseProvenancePicker', () => ({ CaseProvenancePicker: () => null }));
vi.mock('../LinkedIncidentCard', () => ({ LinkedIncidentCard: () => null }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: null, isLoading: false }),
}));

const STAY_STATUSES = ['TAM_DINH_CHI', 'DINH_CHI'];

function renderInfo(isCreateMode: boolean | undefined) {
  render(
    <TabInfo
      formData={{ ...INITIAL_FORM_DATA, caseCode: 'HS-2026-001' }}
      setFormData={vi.fn()}
      errors={{}}
      setErrors={vi.fn()}
      isCreateMode={isCreateMode}
    />,
  );
  return within(screen.getByLabelText('Trạng thái'));
}

describe('statusOptionsFor', () => {
  it('drops the two stay statuses when creating and keeps every other choice', () => {
    const all = statusOptionsFor(false).map((o) => o.value);
    const created = statusOptionsFor(true).map((o) => o.value);
    expect(all).toEqual(expect.arrayContaining(STAY_STATUSES));
    expect(created.some((v) => STAY_STATUSES.includes(v))).toBe(false);
    expect(created).toEqual(all.filter((v) => !STAY_STATUSES.includes(v)));
  });
});

describe('case form status choices', () => {
  it('create mode offers neither Tạm đình chỉ nor Đình chỉ', () => {
    const select = renderInfo(true);
    const values = select.getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(values).toContain('DANG_DIEU_TRA');
    for (const status of STAY_STATUSES) expect(values).not.toContain(status);
  });

  it('edit mode still offers both', () => {
    const select = renderInfo(false);
    const values = select.getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    for (const status of STAY_STATUSES) expect(values).toContain(status);
  });
});

describe('case create payload', () => {
  const base = { ...INITIAL_FORM_DATA, caseCode: 'HS-2026-001', caseTitle: 'x', caseProvenance: 'DIRECT_DISCOVERY' };

  it.each(STAY_STATUSES)('does not send %s when creating', (status) => {
    const payload = buildCreateCasePayload({ ...base, status }, { createMode: true });
    expect(payload.status).toBeUndefined();
  });

  it('sends any other status when creating', () => {
    expect(buildCreateCasePayload({ ...base, status: 'DANG_DIEU_TRA' }, { createMode: true }).status).toBe('DANG_DIEU_TRA');
  });

  it.each(STAY_STATUSES)('keeps %s when editing', (status) => {
    expect(buildCreateCasePayload({ ...base, status }).status).toBe(status);
  });
});

describe('refusal text', () => {
  it('has a sentence for the code POST /cases answers with', () => {
    expect(JSON.stringify(stayRegisterVi)).toContain('STAY_CASE_CREATE_STATUS_NOT_ALLOWED');
  });
});
