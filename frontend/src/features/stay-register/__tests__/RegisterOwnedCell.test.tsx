import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { stayRegisterOwned as L } from '@/locales/stayRegisterOwned.vi';
import { RegisterOwnedCell } from '../components/RegisterOwnedCell';
import { registerOwnedOverrides } from '../components/registerOwnedOverrides';

vi.mock('@/hooks/useCatalog', () => ({
  useCatalog: () => ({
    options: [
      { code: 'BAT_KHA_KHANG', label: 'Bất khả kháng' },
      { code: 'CHUA_CO_KET_QUA_GIAM_DINH', label: 'Chưa có kết quả giám định' },
    ],
    isLoading: false,
  }),
}));

/** A cell the register writes (AC-R06): the value under its caption, nothing to type in, and a word that says why. */
describe('RegisterOwnedCell', () => {
  it('shows the value as text, with no input to type in, and says the register writes it', () => {
    render(<RegisterOwnedCell field="soQuyetDinhTamDinhChi" label="Số quyết định" kind="text" value="12/QĐ-TĐC" />);
    expect(screen.getByTestId('field-soQuyetDinhTamDinhChi')).toHaveTextContent('12/QĐ-TĐC');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByTestId('register-owned-soQuyetDinhTamDinhChi')).toHaveTextContent(L.cellHint);
    expect(screen.getByText('Số quyết định')).toBeInTheDocument();
  });

  it('shows a day as dd/mm/yyyy', () => {
    render(<RegisterOwnedCell field="ngayTamDinhChi" label="Ngày" kind="date" value="2026-03-10" />);
    expect(screen.getByTestId('field-ngayTamDinhChi')).toHaveTextContent('10/03/2026');
  });

  it('shows a date it cannot read as it was written, so that nothing the case holds is hidden', () => {
    render(<RegisterOwnedCell field="ngayTamDinhChi" label="Ngày" kind="date" value="198X" />);
    expect(screen.getByTestId('field-ngayTamDinhChi')).toHaveTextContent('198X');
  });

  it('says there is no value with a dash, for a null, an empty text and an empty list', () => {
    render(
      <>
        <RegisterOwnedCell field="a" label="A" kind="text" value={null} />
        <RegisterOwnedCell field="b" label="B" kind="date" value="" />
        <RegisterOwnedCell field="c" label="C" kind="reasons" value={[]} catalogKey="LY_DO" />
      </>,
    );
    for (const field of ['a', 'b', 'c']) expect(screen.getByTestId(`field-${field}`)).toHaveTextContent(L.empty);
  });

  it('names the reasons by the words of their catalog and shows a code the catalog does not know as it is', () => {
    render(
      <RegisterOwnedCell field="lyDo" label="Lý do" kind="reasons" value={['BAT_KHA_KHANG', 'MA_CU']} catalogKey="LY_DO" />,
    );
    expect(screen.getByTestId('field-lyDo')).toHaveTextContent('Bất khả kháng; MA_CU');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('registerOwnedOverrides', () => {
  it('draws each item as a read-only cell of its kind, with the catalog the item names', () => {
    const items = [
      { field: 'so', kind: 'text' },
      { field: 'ngay', kind: 'date' },
      { field: 'lyDo', kind: 'multiselect', source: 'LY_DO' },
    ];
    const values: Record<string, unknown> = { so: '5/QĐ', ngay: '2026-04-20', lyDo: ['CHUA_CO_KET_QUA_GIAM_DINH'] };
    const draw = registerOwnedOverrides(items, (field) => values[field]);
    expect(Object.keys(draw)).toEqual(['so', 'ngay', 'lyDo']);
    render(<>{items.map((item) => <div key={item.field}>{draw[item.field](`Nhãn ${item.field}`)}</div>)}</>);
    expect(screen.getByTestId('field-so')).toHaveTextContent('5/QĐ');
    expect(screen.getByTestId('field-ngay')).toHaveTextContent('20/04/2026');
    expect(screen.getByTestId('field-lyDo')).toHaveTextContent('Chưa có kết quả giám định');
  });
});
