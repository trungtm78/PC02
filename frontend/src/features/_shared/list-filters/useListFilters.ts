import { useCallback, useMemo, useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { filterProblem, type FilterInput, type ListFilterRegistry } from './registry';

/**
 * v0.62 PR1a — Filter state hook with URL round-trip.
 *
 * Pattern: draft + applied.
 *   - `draft`: in-memory state user is editing.
 *   - `applied`: state synced to URL (parent observes for refetch).
 *
 * apply() flushes draft → URL → applied. reset() clears both.
 *
 * Cả hai đều XOÁ `{prefix}_page` khỏi địa chỉ trang, tức đưa danh sách về trang 1. Khoá
 * trang CÓ TIỀN TỐ như mọi khoá khác của trang danh sách (`petitions_page`), nên xoá khoá
 * trống `page` là xoá một thứ không tồn tại. Không làm
 * vậy thì cán bộ đang ở trang 5 mà đặt thêm bộ lọc sẽ thấy BẢNG TRỐNG — kết quả mới
 * chỉ còn 2 trang. Bảng trống không giải thích gì, nên người dùng kết luận sai rằng
 * không còn hồ sơ nào. Ô tìm kiếm và chip trạng thái đã về trang 1 từ trước; đây là
 * chỗ duy nhất còn lệch.
 *
 * A `multiFkSelect` field holds several values: one key per value in the address (`x_don_vi=a&x_don_vi=b`).
 *
 * URL prefix isolates multiple filters on same route (e.g. Comprehensive).
 * Uses stable `searchParams` reference from react-router to avoid
 * useEffect infinite loops (early v0.62 bug).
 */

interface UseListFiltersArgs<TValue extends object> {
  prefix: string;
  registry: ListFilterRegistry<TValue>;
}

export interface UseListFiltersResult<TValue> {
  draft: TValue;
  applied: TValue;
  setField: <K extends keyof TValue & string>(key: K, value: FilterInput) => void;
  apply: () => void;
  reset: () => void;
  hasUnappliedChanges: boolean;
}

/** A value as the list of its address keys; absent, empty and an empty list are all none. */
const valuesOf = (value: FilterInput | undefined): string[] => (value ? ([] as string[]).concat(value) : []);

export function useListFilters<TValue extends object>({
  prefix,
  registry,
}: UseListFiltersArgs<TValue>): UseListFiltersResult<TValue> {
  const [searchParams, setSearchParams] = useSearchParams();

  const applied = useMemo(() => {
    const value = {} as Record<string, FilterInput>;
    for (const field of registry.all()) {
      const raw = searchParams.getAll(`${prefix}_${field.urlKey}`).filter((v) => v !== '');
      if (raw.length) value[field.key] = field.type === 'multiFkSelect' ? raw : raw[0];
    }
    return value as TValue;
  }, [searchParams, registry, prefix]);

  const [draft, setDraft] = useState<TValue>(applied);

  useEffect(() => {
    setDraft(applied);
  }, [applied]);

  const setField = useCallback(
    <K extends keyof TValue & string>(key: K, value: FilterInput) => {
      setDraft((prev) => ({ ...prev, [key]: value }) as TValue);
    },
    [],
  );

  const apply = useCallback(() => {
    if (filterProblem(draft)) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const field of registry.all()) {
          const k = `${prefix}_${field.urlKey}`;
          next.delete(k);
          for (const value of valuesOf((draft as Record<string, FilterInput | undefined>)[field.key])) {
            next.append(k, value);
          }
        }
        next.delete(`${prefix}_page`);
        return next;
      },
      { replace: true },
    );
  }, [draft, registry, prefix, setSearchParams]);

  const reset = useCallback(() => {
    setDraft({} as TValue);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const field of registry.all()) {
          next.delete(`${prefix}_${field.urlKey}`);
        }
        next.delete(`${prefix}_page`);
        return next;
      },
      { replace: true },
    );
  }, [registry, prefix, setSearchParams]);

  const hasUnappliedChanges = useMemo(() => {
    for (const field of registry.all()) {
      const a = (applied as Record<string, FilterInput | undefined>)[field.key];
      const d = (draft as Record<string, FilterInput | undefined>)[field.key];
      if (JSON.stringify(valuesOf(a)) !== JSON.stringify(valuesOf(d))) return true;
    }
    return false;
  }, [registry, applied, draft]);

  return { draft, applied, setField, apply, reset, hasUnappliedChanges };
}
