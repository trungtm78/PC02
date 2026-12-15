import { smartMatch } from '@/components/fk-match';
import type { CapDoToiPham } from '@/shared/enums/generated';

// Logic thuần cho CrimeSelect — tách để TDD.
// Quy tắc: có search → tìm trên TOÀN BỘ (bỏ lọc PC02); không search → showAll ? tất cả : chỉ PC02.

export interface CrimeOption {
  id: string;
  code: string;
  name: string;
  pc02Relevant: boolean;
  articleNo: number;
  /** The usual gravity of the article, suggested on a record when the article is chosen (BR-22); null = none set. */
  defaultSeverity?: CapDoToiPham | null;
  /** The abbreviated crime name the register's "Tội danh (viết tắt)" cell is filled with (AC-14). */
  abbreviation?: string;
}

/** How the box names an article; the search reads this same text, so "Điều 173" finds what it shows. */
export function crimeLabel(c: CrimeOption): string {
  return `Điều ${c.articleNo} · ${c.name}`;
}

function byArticle(a: CrimeOption, b: CrimeOption): number {
  return a.articleNo - b.articleNo;
}

export function visibleCrimes(
  all: CrimeOption[],
  opts: { search: string; showAll: boolean },
): CrimeOption[] {
  const q = opts.search.trim();
  if (q) {
    return all.filter((c) => smartMatch(crimeLabel(c), q) || smartMatch(c.code, q)).sort(byArticle);
  }
  const base = opts.showAll ? all : all.filter((c) => c.pc02Relevant);
  return [...base].sort(byArticle);
}
