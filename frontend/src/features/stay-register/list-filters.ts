/**
 * The filter panel of the suspension register list (AC-06), and what of it is sent to the server.
 *
 * The keys of the panel are those of `ListStayEntriesQueryDto`. Not here: the kind of record (the two tabs are that
 * filter; a second control writing the same choice would be two answers to "which one is in force"). The two review
 * criteria are here: "Quá kỳ rà soát" (yes/no) and the period of the latest review. Every choice is a type-to-search
 * box (BR-23).
 *
 * The server answers 400 to a value it does not know, so `stayFilterQuery` sends only what it takes: a hand-edited or
 * old address narrows less, it never turns the list into a failure.
 */
import {
  createListFilterRegistry,
  type FilterField,
  type ListFilterRegistry,
} from '@/features/_shared/list-filters/registry';
import { stayDiscontinuation as D } from '@/locales/stayDiscontinuation.vi';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StayAlertLevel, StayEntryStatus, StayReviewPeriod, StaySource } from '@/shared/enums/generated';
import { CAP_DO_TOI_PHAM_OPTIONS } from '@/shared/enums/status-labels';
import { STAY_CARD_DIMENSIONS, STAY_LIMITATION_STATES, type StayListFilters } from './types';

const SEVERAL = [
  'status',
  'alertLevel',
  'limitationState',
  'severity',
  'crimeId',
  'assignedTeamId',
  'custodyOfficerId',
  'fileStatusId',
  'resolutionResultId',
  'source',
  'importBatchId',
  'alertRun',
  'lastReviewPeriod',
] as const;
const RANGES = ['decisionDate', 'limitationEnds'] as const;
const YES_NO = [
  'linked',
  'limitationUncomputed',
  'missingDecision',
  'missingInfo',
  'officerMissing',
  'noTeam',
  'reviewOverdue',
] as const;

type Several = (typeof SEVERAL)[number];
export type StayDateRange = (typeof RANGES)[number];

/** The panel as it holds it: the values of a list, days `YYYY-MM-DD`, `'true'` / `'false'`. */
export type StayFilterValue = Partial<Record<Several, string[]>> &
  Partial<Record<`${StayDateRange}From` | `${StayDateRange}To` | (typeof YES_NO)[number], string>>;

const MAX_VALUES = 200;
const MAX_ID_LENGTH = 64;

const F = L.list.filters;
/** The label of each box: the discontinuation register's own box is worded in its own file. */
const LABELS = { ...F.labels, limitationState: D.filters.limitationState };

const wordsOf = <T extends string>(codes: Record<string, T>, words: Record<T, string>) =>
  Object.values(codes).map((value) => ({ value, label: words[value] }));

/** The criteria whose values are a fixed set of codes. */
const CODES: Partial<Record<Several, { value: string; label: string }[]>> = {
  status: wordsOf(StayEntryStatus, L.status),
  alertLevel: wordsOf(StayAlertLevel, F.alertLevels),
  limitationState: STAY_LIMITATION_STATES.map((value) => ({ value, label: D.filters.limitationStates[value] })),
  severity: [...CAP_DO_TOI_PHAM_OPTIONS],
  source: wordsOf(StaySource, F.sources),
  lastReviewPeriod: wordsOf(StayReviewPeriod, F.reviewPeriods),
};

const yesNo = (yes: string, no: string) => [
  { value: 'true', label: yes },
  { value: 'false', label: no },
];

type Field = FilterField<StayFilterValue>;

const field = (key: Field['key'], type: Field['type'], urlKey: string, testid: string, options?: Field['options']) => ({
  key,
  label: LABELS[key],
  type,
  urlKey,
  testid,
  options,
});

const several = (key: Several, urlKey: string, testid: string) =>
  field(key, 'multiFkSelect', urlKey, testid, CODES[key]);

export const STAY_LIST_FILTERS = createListFilterRegistry<StayFilterValue>().registerMany([
  // Left empty, this box does not mean "all" as the others do: it says what the list then shows.
  { ...several('status', 'status', 'filter-status'), placeholder: F.statusDefault },
  several('alertLevel', 'canh_bao', 'filter-canh-bao'),
  several('severity', 'phan_loai', 'filter-phan-loai'),
  // The choices of the next five are read from the server by the screen (`dynamicOptions`).
  several('crimeId', 'dieu_luat', 'filter-dieu-luat'),
  several('assignedTeamId', 'don_vi', 'filter-don-vi'),
  several('custodyOfficerId', 'can_bo', 'filter-can-bo'),
  several('fileStatusId', 'tinh_trang', 'filter-tinh-trang'),
  several('resolutionResultId', 'ket_qua', 'filter-ket-qua'),
  several('source', 'nguon', 'filter-nguon'),
  several('importBatchId', 'luot_nhap', 'filter-luot-nhap'),
  // Only ever set by the link of a summary notice (AC-104): drawn when the address holds it.
  several('alertRun', 'dot_canh_bao', 'filter-dot-canh-bao'),
  several('lastReviewPeriod', 'ky_ra_soat', 'filter-ky-ra-soat'),
  field('decisionDateFrom', 'date', 'qd_tu', 'filter-qd-tu'),
  field('decisionDateTo', 'date', 'qd_den', 'filter-qd-den'),
  field('limitationEndsFrom', 'date', 'het_han_tu', 'filter-het-han-tu'),
  field('limitationEndsTo', 'date', 'het_han_den', 'filter-het-han-den'),
  field('linked', 'fkSelect', 'gan_ho_so', 'filter-gan-ho-so', yesNo(F.linkedYes, F.linkedNo)),
  field('limitationUncomputed', 'fkSelect', 'chua_tinh_thoi_hieu', 'filter-chua-tinh', yesNo(F.yes, F.no)),
  field('missingDecision', 'fkSelect', 'thieu_qd', 'filter-thieu-qd', yesNo(F.yes, F.no)),
  field('missingInfo', 'fkSelect', 'thieu_tt', 'filter-thieu-tt', yesNo(F.yes, F.no)),
  field('officerMissing', 'fkSelect', 'thieu_can_bo', 'filter-thieu-can-bo', yesNo(F.yes, F.no)),
  field('noTeam', 'fkSelect', 'chua_co_don_vi', 'filter-chua-co-don-vi', yesNo(F.yes, F.no)),
  field('reviewOverdue', 'fkSelect', 'qua_ky_ra_soat', 'filter-qua-ky-ra-soat', yesNo(F.yes, F.no)),
]);

/**
 * The panel of the discontinuation register (S-03): the boxes of the suspension register's, with the words of the
 * limitation in the place of the alert level, and without "Quá kỳ rà soát" — this register has neither a level nor a
 * review flag (BR-29). One list of fields, so a box added to the first is in the second.
 */
export const DISCONTINUATION_LIST_FILTERS = createListFilterRegistry<StayFilterValue>().registerMany(
  STAY_LIST_FILTERS.all().flatMap((box) => {
    if (box.key === 'alertLevel') return [several('limitationState', 'thoi_hieu', 'filter-thoi-hieu')];
    return box.key === 'reviewOverdue' || box.key === 'alertRun' ? [] : [box];
  }),
);

/** The boxes of a panel that a card replaces (`STAY_CARD_DIMENSIONS`). */
export const cardBoxesOf = (registry: ListFilterRegistry<StayFilterValue>) =>
  registry.all().filter((box) => (STAY_CARD_DIMENSIONS as readonly string[]).includes(box.key));

/**
 * The panel as it reads under `value`: the run of an import is listed whole, whatever status its entries have now
 * (AC-65), so an empty status box then means every status.
 */
export function panelUnder(registry: ListFilterRegistry<StayFilterValue>, value: StayFilterValue) {
  if (!value.importBatchId?.length) return registry;
  return createListFilterRegistry<StayFilterValue>().registerMany(
    registry.all().map((box) => (box.key === 'status' ? { ...box, placeholder: F.statusOfRun } : box)),
  );
}

/** A day of the calendar written `YYYY-MM-DD` (31/02 is not one). */
function isDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** The ranges whose first day is after their last one (QR-19): said at the boxes, never sent. */
export function reversedRanges(value: StayFilterValue): StayDateRange[] {
  return RANGES.filter((range) => {
    const from = value[`${range}From`];
    const to = value[`${range}To`];
    return isDay(from) && isDay(to) && from > to;
  });
}

/** The filters of `value` as the list takes them; a key left out is no filter. */
export function stayFilterQuery(value: StayFilterValue): StayListFilters {
  const query: Record<string, string | string[] | boolean> = {};
  for (const key of SEVERAL) {
    const known = CODES[key]?.map((o) => o.value);
    const chosen = [...new Set(value[key])]
      .filter((v) => (known ? known.includes(v) : v.length > 0 && v.length <= MAX_ID_LENGTH))
      .slice(0, MAX_VALUES);
    if (chosen.length) query[key] = chosen;
  }
  const reversed = reversedRanges(value);
  for (const range of RANGES) {
    if (reversed.includes(range)) continue;
    for (const bound of [`${range}From`, `${range}To`] as const) {
      const day = value[bound];
      if (isDay(day)) query[bound] = day;
    }
  }
  for (const key of YES_NO) {
    if (value[key] === 'true' || value[key] === 'false') query[key] = value[key] === 'true';
  }
  return query as StayListFilters;
}
