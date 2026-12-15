import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Filters } from '../Filters';
import { createListFilterRegistry } from '../registry';

interface CaseFilterValue {
  fromDate?: string;
  toDate?: string;
  unit?: string;
  source?: string;
}

function makeRegistry() {
  const reg = createListFilterRegistry<CaseFilterValue>();
  reg.registerMany([
    {
      key: 'fromDate',
      label: 'Từ ngày',
      type: 'date',
      urlKey: 'from_date',
      testid: 'filter-from-date',
    },
    {
      key: 'toDate',
      label: 'Đến ngày',
      type: 'date',
      urlKey: 'to_date',
      testid: 'filter-to-date',
    },
    {
      key: 'unit',
      label: 'Đơn vị',
      type: 'text',
      urlKey: 'unit',
      testid: 'filter-unit',
    },
    {
      key: 'source',
      label: 'Nguồn tin',
      type: 'enumSelect',
      urlKey: 'source',
      testid: 'filter-source',
      options: [
        { value: 'TO_GIAC', label: 'Tố giác' },
        { value: 'TIN_BAO', label: 'Tin báo' },
      ],
    },
  ]);
  return reg;
}

// FKSelect scrolls the highlighted option into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();

describe('Filters', () => {
  it('renders one input per registry field with testid', () => {
    render(
      <Filters
        registry={makeRegistry()}
        value={{}}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
      />,
    );
    expect(screen.getByTestId('filter-from-date')).toBeInTheDocument();
    expect(screen.getByTestId('filter-to-date')).toBeInTheDocument();
    expect(screen.getByTestId('filter-unit')).toBeInTheDocument();
    expect(screen.getByTestId('filter-source')).toBeInTheDocument();
  });

  it('shows current value bound to input', () => {
    render(
      <Filters
        registry={makeRegistry()}
        value={{ unit: 'PC02', fromDate: '2026-01-01' }}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
      />,
    );
    expect((screen.getByTestId('filter-unit') as HTMLInputElement).value).toBe('PC02');
    expect((screen.getByTestId('filter-from-date') as HTMLInputElement).value).toBe('2026-01-01');
  });

  it('typing in text input calls onChange(key, value)', () => {
    const onChange = vi.fn();
    render(
      <Filters
        registry={makeRegistry()}
        value={{}}
        onChange={onChange}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
      />,
    );
    fireEvent.change(screen.getByTestId('filter-unit'), { target: { value: 'X' } });
    expect(onChange).toHaveBeenCalledWith('unit', 'X');
  });

  it('enumSelect renders <select> with options', () => {
    render(
      <Filters
        registry={makeRegistry()}
        value={{}}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
      />,
    );
    const select = screen.getByTestId('filter-source') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.options.length).toBeGreaterThanOrEqual(3); // "" placeholder + 2 enums
  });

  it('Áp dụng button calls onApply', () => {
    const onApply = vi.fn();
    render(
      <Filters
        registry={makeRegistry()}
        value={{}}
        onChange={vi.fn()}
        onApply={onApply}
        onReset={vi.fn()}
        hasUnappliedChanges={true}
      />,
    );
    fireEvent.click(screen.getByTestId('btn-apply-filters'));
    expect(onApply).toHaveBeenCalled();
  });

  it('Áp dụng button disabled when hasUnappliedChanges=false', () => {
    render(
      <Filters
        registry={makeRegistry()}
        value={{}}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
      />,
    );
    expect(screen.getByTestId('btn-apply-filters')).toBeDisabled();
  });

  it('Xóa lọc button calls onReset', () => {
    const onReset = vi.fn();
    render(
      <Filters
        registry={makeRegistry()}
        value={{ unit: 'X' }}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={onReset}
        hasUnappliedChanges={false}
      />,
    );
    fireEvent.click(screen.getByTestId('btn-clear-filters'));
    expect(onReset).toHaveBeenCalled();
  });
});

describe('Filters — lựa chọn nạp động', () => {
  /**
   * Ô "Cán bộ nhập" lấy danh sách từ máy chủ, không khai cứng được trong registry.
   * Trước đây em giải quyết bằng cách dựng một thẻ lọc RIÊNG — sai, vì trang có hai mặt
   * lọc. Cách đúng là mở rộng chính primitive này.
   */
  it('lựa chọn truyền lúc render được dùng cho ô enumSelect', () => {
    const registry = createListFilterRegistry<{ officer?: string }>();
    registry.register({
      key: 'officer',
      label: 'Cán bộ nhập',
      type: 'enumSelect',
      urlKey: 'officer',
      testid: 'filter-officer',
    });

    render(
      <Filters
        registry={registry}
        value={{}}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
        dynamicOptions={{ officer: [{ value: 'u1', label: 'Trần Hoàng Duy' }] }}
      />,
    );

    expect(screen.getByRole('option', { name: 'Trần Hoàng Duy' })).toBeInTheDocument();
  });

  it('không truyền gì thì vẫn dùng lựa chọn khai sẵn trong registry', () => {
    const registry = createListFilterRegistry<{ loai?: string }>();
    registry.register({
      key: 'loai',
      label: 'Loại',
      type: 'enumSelect',
      urlKey: 'loai',
      testid: 'filter-loai',
      options: [{ value: 'a', label: 'Tố giác' }],
    });

    render(
      <Filters
        registry={registry}
        value={{}}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
      />,
    );

    expect(screen.getByRole('option', { name: 'Tố giác' })).toBeInTheDocument();
  });

  /**
   * 18/09/2026: ô "Tính theo" khai sẵn lựa chọn giá trị rỗng ("Theo cấu hình hệ thống"), ô "Cán bộ nhập"
   * nạp kèm "Tất cả" — Filters lại chèn thêm "— Tất cả —" → HAI dòng rỗng, cán bộ không biết chọn dòng
   * nào là "không lọc".
   */
  it('không chèn thêm dòng rỗng khi lựa chọn đã có giá trị rỗng', () => {
    render(
      <Filters
        registry={makeRegistry()}
        value={{}}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
        dynamicOptions={{ source: [{ value: '', label: 'Theo cấu hình hệ thống' }, { value: 'TO_GIAC', label: 'Tố giác' }] }}
      />,
    );
    const rong = [...(screen.getByTestId('filter-source') as HTMLSelectElement).options].filter((o) => o.value === '');
    expect(rong.map((o) => o.textContent)).toEqual(['Theo cấu hình hệ thống']);
  });

  it('lựa chọn không có giá trị rỗng thì vẫn có "— Tất cả —" để bỏ lọc', () => {
    render(
      <Filters registry={makeRegistry()} value={{}} onChange={vi.fn()} onApply={vi.fn()} onReset={vi.fn()} hasUnappliedChanges={false} />,
    );
    const rong = [...(screen.getByTestId('filter-source') as HTMLSelectElement).options].filter((o) => o.value === '');
    expect(rong.map((o) => o.textContent)).toEqual(['— Tất cả —']);
  });

  it('hành động phụ (vd Xuất Excel) nằm giữa Xóa lọc và Áp dụng', () => {
    render(
      <Filters
        registry={makeRegistry()}
        value={{}}
        onChange={vi.fn()}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges
        hanhDongPhu={<button type="button">Xuất Excel</button>}
      />,
    );
    const nut = screen.getAllByRole('button').map((b) => b.textContent);
    expect(nut.slice(-3)).toEqual(['Xóa lọc', 'Xuất Excel', 'Áp dụng']);
  });
});

describe('<Filters> hiddenKeys', () => {
  const props = { value: {}, onChange: vi.fn(), onApply: vi.fn(), onReset: vi.fn(), hasUnappliedChanges: false };

  it('does not draw a hidden field and keeps every other one', () => {
    render(<Filters<CaseFilterValue> registry={makeRegistry()} {...props} hiddenKeys={['source']} />);
    expect(screen.queryByTestId('filter-source')).toBeNull();
    expect(screen.getByTestId('filter-from-date')).toBeInTheDocument();
    expect(screen.getByTestId('filter-unit')).toBeInTheDocument();
  });

  it('draws every field when nothing is hidden', () => {
    render(<Filters<CaseFilterValue> registry={makeRegistry()} {...props} hiddenKeys={[]} />);
    expect(screen.getByTestId('filter-source')).toBeInTheDocument();
  });
});

describe('Filters — ô gõ-để-tìm (fkSelect)', () => {
  const registry = () => {
    const reg = createListFilterRegistry<{ cap?: string }>();
    reg.register({
      key: 'cap',
      label: 'Phân loại tội phạm',
      type: 'fkSelect',
      urlKey: 'cap',
      testid: 'filter-cap',
      options: [
        { value: 'NGHIEM_TRONG', label: 'Nghiêm trọng' },
        { value: 'DAC_BIET_NGHIEM_TRONG', label: 'Đặc biệt nghiêm trọng' },
      ],
    });
    return reg;
  };
  const renderFilters = (value: { cap?: string }, onChange = vi.fn()) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Filters
          registry={registry()}
          value={value}
          onChange={onChange}
          onApply={vi.fn()}
          onReset={vi.fn()}
          hasUnappliedChanges={false}
        />
      </QueryClientProvider>,
    );

  it('is a combobox, not a plain <select>', () => {
    const { container } = renderFilters({});
    expect(screen.getByRole('combobox', { name: 'Phân loại tội phạm' })).toBeInTheDocument();
    expect(container.querySelector('select')).toBeNull();
  });

  it('finds an option by typing it without accents and picking it reports the code', () => {
    const onChange = vi.fn();
    renderFilters({}, onChange);
    fireEvent.click(screen.getByTestId('filter-cap-trigger'));
    fireEvent.change(screen.getByTestId('filter-cap-search'), { target: { value: 'dac biet' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Đặc biệt nghiêm trọng']);
    fireEvent.click(screen.getByTestId('filter-cap-option-DAC_BIET_NGHIEM_TRONG'));
    expect(onChange).toHaveBeenCalledWith('cap', 'DAC_BIET_NGHIEM_TRONG');
  });

  it('shows the chosen label and clearing it reports the empty value', () => {
    const onChange = vi.fn();
    renderFilters({ cap: 'NGHIEM_TRONG' }, onChange);
    expect(screen.getByTestId('filter-cap-trigger')).toHaveTextContent('Nghiêm trọng');
    fireEvent.click(screen.getByTestId('filter-cap-clear'));
    expect(onChange).toHaveBeenCalledWith('cap', '');
  });
});

describe('<Filters> a field of several values', () => {
  interface Several {
    units?: string[];
  }
  const registry = createListFilterRegistry<Several>();
  registry.register({
    key: 'units',
    label: 'Đơn vị',
    type: 'multiFkSelect',
    urlKey: 'don_vi',
    testid: 'filter-units',
  });
  const options = { units: [{ value: 'a', label: 'Tổ 1' }, { value: 'b', label: 'Tổ 2' }] };

  it('is the type-to-find multi select: the chosen values as chips, a choice added to them', () => {
    const onChange = vi.fn();
    const { container } = render(
      <Filters<Several>
        registry={registry}
        value={{ units: ['a'] }}
        onChange={onChange}
        onApply={vi.fn()}
        onReset={vi.fn()}
        hasUnappliedChanges={false}
        dynamicOptions={options}
      />,
    );
    expect(screen.getByTestId('filter-units-chip-a')).toHaveTextContent('Tổ 1');
    fireEvent.click(screen.getByTestId('filter-units-trigger'));
    fireEvent.click(screen.getByTestId('filter-units-option-b'));
    expect(onChange).toHaveBeenCalledWith('units', ['a', 'b']);
    expect(container.querySelector('select')).toBeNull();
  });
});
