import type { ReactNode } from 'react';
import { FKSelect } from '@/components/FKSelect';
import { MultiFKSelect } from '@/components/MultiFKSelect';
import {
  FILTER_PANEL,
  FILTER_GRID,
  BTN_PRIMARY,
  BTN_OUTLINE_SLATE,
  A11Y_FOCUS_RING,
  INPUT_BASE,
  LABEL_BASE,
} from '@/constants/styles';
import { filterProblem, type ListFilterRegistry, type FilterField, type FilterInput, type EnumOption } from './registry';

interface FiltersProps<TValue extends object> {
  registry: ListFilterRegistry<TValue>;
  value: TValue;
  onChange: <K extends keyof TValue & string>(key: K, value: FilterInput) => void;
  onApply: () => void;
  onReset: () => void;
  hasUnappliedChanges: boolean;
  /**
   * Lựa chọn nạp lúc chạy cho ô `enumSelect`, khoá theo `field.key`.
   *
   * Ô như "Cán bộ nhập" lấy danh sách từ máy chủ nên không khai cứng trong registry được.
   * Mở rộng chính primitive này thay vì dựng một mặt lọc thứ hai — hai mặt lọc trên một
   * màn hình thì không có cách nào đúng để trả lời "ô nào đang có hiệu lực".
   */
  dynamicOptions?: Record<string, EnumOption[]>;
  /** Nội dung phụ chèn dưới lưới ô lọc (vd chip khoảng thời gian). */
  children?: ReactNode;
  /**
   * Nút phụ đặt GIỮA "Xóa lọc" và "Áp dụng" — vd "Xuất Excel" theo đúng bộ lọc của bảng
   * (18/09/2026). Đặt ở đây để cán bộ lọc xong xuất luôn, không phải tìm nút ở chỗ khác.
   */
  hanhDongPhu?: ReactNode;
  /**
   * Fields of the registry NOT drawn right now. For a field that only means something while a feature is on (the alert
   * band of the processing flow): the registry stays one static list, the address keeps round-tripping the value, and
   * the box simply is not offered while it would do nothing.
   */
  hiddenKeys?: readonly string[];
}

/**
 * v0.62 PR1a — Smart filter panel.
 *
 * Reads filter registry → renders responsive 3-col (mobile: 1-col) grid.
 * Bind value/onChange directly to driver hook (useListFilters draft state).
 * Áp dụng + Xóa buttons at bottom-right.
 *
 * Per Claude eng review #7: reuse existing FILTER_PANEL + FILTER_GRID tokens.
 */
export function Filters<TValue extends object>({
  registry,
  value,
  onChange,
  onApply,
  onReset,
  hasUnappliedChanges,
  dynamicOptions,
  children,
  hanhDongPhu,
  hiddenKeys,
}: FiltersProps<TValue>) {
  const fields = hiddenKeys?.length ? registry.all().filter((field) => !hiddenKeys.includes(field.key)) : registry.all();
  const v = value as Record<string, FilterInput | undefined>;
  const problem = filterProblem(value);
  return (
    <div className={FILTER_PANEL}>
      <div className={FILTER_GRID}>
        {fields.map((field) => (
          <FieldInput
            key={field.key}
            field={field}
            value={v[field.key] ?? ''}
            onChange={(val) => onChange(field.key, val)}
            options={dynamicOptions?.[field.key] ?? field.options}
          />
        ))}
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700" data-testid="filter-problem">
          {problem}
        </p>
      )}
      {children}
      {/*
        `flex-wrap`: hàng này nay có thể mang tới bốn nút cộng một dòng chữ (màn Đơn thư), và
        nhãn dài thêm khi còn thay đổi chưa áp dụng ("Áp dụng & xuất Excel (mọi trường)"). Không
        cho xuống dòng thì màn hẹp bị tràn ra ngoài khung.
      */}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          data-testid="btn-clear-filters"
          className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
          onClick={onReset}
        >
          Xóa lọc
        </button>
        {hanhDongPhu}
        <button
          type="button"
          data-testid="btn-apply-filters"
          disabled={!hasUnappliedChanges || problem !== null}
          className={`${BTN_PRIMARY} ${A11Y_FOCUS_RING}`}
          onClick={onApply}
        >
          Áp dụng
        </button>
      </div>
    </div>
  );
}

interface FieldInputProps<TValue> {
  field: FilterField<TValue>;
  value: FilterInput;
  onChange: (value: FilterInput) => void;
  options?: EnumOption[];
}

function FieldInput<TValue>({ field, value: held, onChange, options }: FieldInputProps<TValue>) {
  if (field.type === 'multiFkSelect') {
    return (
      <MultiFKSelect
        label={field.label}
        values={([] as string[]).concat(held || [])}
        onChange={onChange}
        options={options ?? []}
        placeholder={field.placeholder ?? '— Tất cả —'}
        testId={field.testid}
      />
    );
  }
  // Every other type holds one text.
  const value = held as string;
  // Type-to-search box (BR-23): a closed set of values the person picks one of, not a plain drop-down. The empty value
  // is the box's own "clear" cross, so no "Tất cả" row is added.
  if (field.type === 'fkSelect') {
    return (
      <FKSelect
        label={field.label}
        value={value}
        onChange={onChange}
        options={options}
        directoryType={options ? undefined : field.directoryType}
        placeholder={field.placeholder ?? '— Tất cả —'}
        canCreate={false}
        testId={field.testid}
      />
    );
  }
  if (field.type === 'enumSelect') {
    return (
      <div>
        <label className={LABEL_BASE} htmlFor={`filter-${field.key}-input`}>
          {field.label}
        </label>
        <select
          id={`filter-${field.key}-input`}
          data-testid={field.testid}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={INPUT_BASE}
        >
          {/* Lựa chọn đã có dòng rỗng riêng ("Tất cả", "Theo cấu hình hệ thống") thì không chèn thêm —
              hai dòng rỗng làm cán bộ không biết dòng nào là "không lọc" (18/09/2026). */}
          {!(options ?? []).some((opt) => opt.value === '') && <option value="">— Tất cả —</option>}
          {(options ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    );
  }
  const inputType = field.type === 'date' ? 'date' : 'text';
  return (
    <div>
      <label className={LABEL_BASE} htmlFor={`filter-${field.key}-input`}>
        {field.label}
      </label>
      <input
        id={`filter-${field.key}-input`}
        data-testid={field.testid}
        type={inputType}
        value={value}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT_BASE}
      />
    </div>
  );
}
