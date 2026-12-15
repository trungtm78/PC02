import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CapDoToiPham } from '@/shared/enums/generated';
import type { CrimeOption } from '@/components/crime-select-utils';

interface CrimeApiRow {
  id: string;
  code: string;
  name: string;
  pc02Relevant: boolean;
  articleNo: number;
  defaultSeverity?: CapDoToiPham | null;
  abbreviation?: string;
}

// Tải TOÀN BỘ tội danh (limit cao để không truncate 316 điều). CrimeSelect lọc PC02/hiện-tất-cả
// và search ở client trên tập đầy đủ → search luôn bao phủ cả 316.
/** The query key of the full crime list; an edit of a default gravity invalidates it. */
export const CRIME_OPTIONS_KEY = ['crimes', 'all'] as const;

export function useCrimeOptions() {
  return useQuery({
    queryKey: CRIME_OPTIONS_KEY,
    queryFn: async (): Promise<CrimeOption[]> => {
      const res = await api.get('/crimes?pc02Only=false&isActive=true&limit=1000');
      const items: CrimeApiRow[] = res.data?.data ?? [];
      return items.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        pc02Relevant: c.pc02Relevant,
        articleNo: c.articleNo,
        defaultSeverity: c.defaultSeverity ?? null,
        abbreviation: c.abbreviation ?? '',
      }));
    },
    staleTime: 30 * 60 * 1000,
  });
}
