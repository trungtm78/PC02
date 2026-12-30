import { boDau } from '@/lib/bo-dau';

/** A team as `GET /teams/options` lists it (active teams only). */
export interface TeamChoice {
  name: string;
  parentId?: string | null;
  wardId?: string | null;
}

const CITY = '(?: cong an (?:tp|thanh pho) ho chi minh)?';
const DOI = /^doi (\d{1,2})(?: tt)?$/;
const TO_CONG_TAC = /^(?:to cong tac|to ct)(?: so)? (\d{1,2})$/;
const CO_SO = new RegExp(`^co so (\\d)(?: pc02${CITY})?$`);
const PC02_CO_SO = /^pc02 co so (\d)((?: [a-z]+)*)$/;
const NAMES_A_UNIT = /\b(?:doi|to|co so|phong|pc)\b/;

/**
 * The key of a unit's name. The SAME rules as the server's `normaliseUnitName` (`backend/src/petitions/processing-unit.ts`),
 * which is what really links a petition to its unit; `internalUnit.gate.test.ts` runs the server's own examples here.
 */
export function unitNameKey(name: string): string {
  const key = boDau(name.replace(/[\u2010-\u2015]/g, '-'))
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(bch|phong)\s+/, '')
    .replace(/\bhcm\b/g, 'ho chi minh')
    .replace(/[.,;:()\-/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const doi = DOI.exec(key);
  if (doi) return `doi ${Number(doi[1])}`;
  const to = TO_CONG_TAC.exec(key);
  if (to) return `to cong tac so ${Number(to[1])}`;
  const coSo = CO_SO.exec(key);
  if (coSo) return `co so ${coSo[1]}`;
  const pc02 = PC02_CO_SO.exec(key);
  if (pc02 && !NAMES_A_UNIT.test(pc02[2])) return `co so ${pc02[1]}`;
  return key;
}

/** The unit of PC02 a text names, or `null`: not the root team, not a ward's team, and not when two units share the name. */
export function findInternalUnit<T extends TeamChoice>(text: string, teams: readonly T[]): T | null {
  const key = unitNameKey(text);
  if (!key) return null;
  const found = teams.filter((t) => t.parentId != null && t.wardId == null && unitNameKey(t.name) === key);
  return found.length === 1 ? found[0] : null;
}
