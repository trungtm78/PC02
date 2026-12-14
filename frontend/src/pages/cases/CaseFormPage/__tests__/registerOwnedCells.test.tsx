/**
 * AC-R06, BR-21: the cells of the case form that the registers write (decision number and date, reasons, basis,
 * restoration, limitation) are read-only, with the note that says so; the cells beside them, and the "Vụ việc TĐC" tab
 * (columns of the case itself that no register writes), stay editable.
 */
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { stayRegisterOwned as L } from '@/locales/stayRegisterOwned.vi';
import { LEGACY_FORM_LAYOUT, type LegacyTabId } from '@/features/cases/legacy-form-layout.def';
import { CASE_REGISTER_OWNED_FIELDS } from '@/features/stay-register/registerOwnedFields';
import { LegacyTabBody } from '../LegacyTabBody';
import { INITIAL_FORM_DATA, type CaseFormData } from '../types';

vi.mock('@/components/CrimeSelect', () => ({ CrimeSelect: ({ label }: { label: string }) => <div>{label}</div> }));
vi.mock('@/components/FKSelect', () => ({ FKSelect: ({ label }: { label: string }) => <div>{label}</div> }));

const HELD: CaseFormData = {
  ...INITIAL_FORM_DATA,
  soQuyetDinhTamDinhChi: '12/QĐ-TĐC',
  ngayTamDinhChi: '2026-03-10',
  canCuTamDinhChiVuAn: 'Điều 229 khoản 1',
  lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'],
  ngayHetThoiHieu: '2031-03-10',
  soQuyetDinhPhucHoi: '5/QĐ-PH',
  ngayPhucHoi: '2026-04-20',
  canCuPhucHoiVuAn: 'Điều 235',
  soQDDinhChiVuAn: '33/QĐ-ĐC',
  ngayDinhChiVuAn: '2026-05-05',
  tdcKhacPhucBienBan: 'a report',
  soQDTamDinhChiNguonTin: '07/QĐ-NT',
};

function Host({ tabId, caseId }: { tabId: LegacyTabId; caseId?: string }) {
  const [formData, setFormData] = useState<CaseFormData>(HELD);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <LegacyTabBody
          tabId={tabId}
          formData={formData}
          setFormData={setFormData}
          errors={errors}
          setErrors={setErrors}
          caseId={caseId}
        />
        <output data-testid="held-remedy">{formData.tdcKhacPhucBienBan}</output>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const ownedOf = (tab: LegacyTabId) =>
  LEGACY_FORM_LAYOUT[tab].filter((item) => CASE_REGISTER_OWNED_FIELDS.has(item.field));

describe('case form: the cells of the register', () => {
  it.each(['case', 'case-tdc'] as const)('draws every cell the register writes on tab %s read-only, with its value', (tab) => {
    render(<Host tabId={tab} caseId="case-1" />);
    const owned = ownedOf(tab);
    expect(owned.length).toBeGreaterThan(0);
    for (const item of owned) {
      const cell = screen.getByTestId(`field-${item.field}`);
      expect(cell.tagName, item.field).toBe('DIV');
      expect(within(cell).queryByRole('textbox'), item.field).toBeNull();
      expect(within(cell).queryByRole('checkbox'), item.field).toBeNull();
      expect(cell).toHaveAttribute('aria-readonly', 'true');
    }
    // No control of the tab is bound to one of those cells.
    for (const control of screen.getAllByRole('textbox'))
      for (const item of owned) expect(control.getAttribute('data-testid')).not.toBe(`field-${item.field}`);
  });

  it('shows the decisions the case holds, days as dd/mm/yyyy', () => {
    render(<Host tabId="case-tdc" caseId="case-1" />);
    expect(screen.getByTestId('field-soQuyetDinhTamDinhChi')).toHaveTextContent('12/QĐ-TĐC');
    expect(screen.getByTestId('field-ngayTamDinhChi')).toHaveTextContent('10/03/2026');
    expect(screen.getByTestId('field-canCuTamDinhChiVuAn')).toHaveTextContent('Điều 229 khoản 1');
    expect(screen.getByTestId('field-ngayHetThoiHieu')).toHaveTextContent('10/03/2031');
    expect(screen.getByTestId('field-soQuyetDinhPhucHoi')).toHaveTextContent('5/QĐ-PH');
    expect(screen.getByTestId('field-ngayPhucHoi')).toHaveTextContent('20/04/2026');
    expect(screen.getByTestId('field-canCuPhucHoiVuAn')).toHaveTextContent('Điều 235');
    expect(screen.getByTestId('field-lyDoTamDinhChiVuAn')).toHaveTextContent('Chưa có kết quả giám định');
  });

  it('shows the discontinuance decision on the "Vụ án" tab', () => {
    render(<Host tabId="case" caseId="case-1" />);
    expect(screen.getByTestId('field-soQDDinhChiVuAn')).toHaveTextContent('33/QĐ-ĐC');
    expect(screen.getByTestId('field-ngayDinhChiVuAn')).toHaveTextContent('05/05/2026');
  });

  it('says on the tab that the register writes them, and keeps the cells beside them editable', () => {
    render(<Host tabId="case-tdc" caseId="case-1" />);
    expect(screen.getByTestId('register-owned-notice')).toHaveTextContent(L.notice.text);
    const remedy = screen.getByTestId('field-tdcKhacPhucBienBan') as HTMLTextAreaElement;
    fireEvent.change(remedy, { target: { value: 'a new report' } });
    expect(screen.getByTestId('held-remedy')).toHaveTextContent('a new report');
  });

  it('draws the cells and the note while the case is being created too (nothing to link to yet)', () => {
    render(<Host tabId="case-tdc" />);
    expect(screen.getByTestId('register-owned-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('register-owned-link')).toBeNull();
    expect(screen.getByTestId('field-soQuyetDinhTamDinhChi').tagName).toBe('DIV');
  });

  it('leaves the "Vụ việc TĐC" tab as it was: those columns belong to the case, no register writes them', () => {
    render(<Host tabId="incident-tdc" caseId="case-1" />);
    expect(screen.queryByTestId('register-owned-notice')).toBeNull();
    const cell = screen.getByTestId('field-soQDTamDinhChiNguonTin') as HTMLInputElement;
    expect(cell.tagName).toBe('INPUT');
    expect(cell.value).toBe('07/QĐ-NT');
  });

  it('puts no note on a tab with no cell of the register', () => {
    render(<Host tabId="evidence" caseId="case-1" />);
    expect(screen.queryByTestId('register-owned-notice')).toBeNull();
  });
});
