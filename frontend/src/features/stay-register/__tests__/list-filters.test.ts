import { describe, expect, it } from 'vitest';
import { StayEntryStatus, StayReviewPeriod, StaySource } from '@/shared/enums/generated';
import { STAY_LIST_FILTERS, reversedRanges, stayFilterQuery, type StayFilterValue } from '../list-filters';

const fields = STAY_LIST_FILTERS.all();
const field = (key: string) => fields.find((f) => f.key === key)!;

describe('the filter panel of the suspension list (AC-06)', () => {
  it('offers every criterion of AC-06 except the record kind (the tabs), the two review ones included', () => {
    expect(fields.map((f) => f.key)).toEqual([
      'status',
      'alertLevel',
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
      'decisionDateFrom',
      'decisionDateTo',
      'limitationEndsFrom',
      'limitationEndsTo',
      'linked',
      'limitationUncomputed',
      'missingDecision',
      'missingInfo',
      'officerMissing',
      'noTeam',
      'reviewOverdue',
    ]);
  });

  it('every choice box is a type-to-search box, several values for the criteria with a list (BR-23)', () => {
    expect(fields.filter((f) => f.type === 'multiFkSelect').map((f) => f.key)).toEqual([
      'status',
      'alertLevel',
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
    ]);
    expect(fields.filter((f) => f.type === 'date')).toHaveLength(4);
    expect(fields.filter((f) => f.type === 'fkSelect')).toHaveLength(7);
  });

  it('keeps its own keys in the address, none of those of the tab, page, tags or order', () => {
    const keys = fields.map((f) => f.urlKey);
    expect(new Set(keys).size).toBe(keys.length);
    for (const taken of ['loai', 'page', 'tk', 'sort', 'dir']) expect(keys).not.toContain(taken);
  });

  it('words the chosen values in Vietnamese, for every value of the enums', () => {
    expect(field('status').options?.map((o) => o.value)).toEqual(Object.values(StayEntryStatus));
    expect(field('source').options?.map((o) => o.value)).toEqual(Object.values(StaySource));
    expect(field('alertLevel').options?.map((o) => o.value)).toEqual(['NONE', 'GREEN', 'YELLOW', 'RED', 'EXPIRED']);
    expect(field('lastReviewPeriod').options?.map((o) => o.value)).toEqual(Object.values(StayReviewPeriod));
    expect(field('lastReviewPeriod').options?.map((o) => o.label)).toEqual(['Tháng', '6 tháng', 'Năm']);
    for (const f of fields) {
      for (const option of f.options ?? []) expect(option.label).not.toBe(option.value);
    }
  });
});

describe('the filters as the server takes them', () => {
  it('sends the values applied, yes and no as booleans', () => {
    const applied: StayFilterValue = {
      status: ['ACTIVE', 'RESTORED'],
      alertLevel: ['RED'],
      severity: ['NGHIEM_TRONG'],
      source: ['MANUAL'],
      crimeId: ['c1'],
      assignedTeamId: ['t1'],
      custodyOfficerId: ['u1'],
      fileStatusId: ['f1'],
      resolutionResultId: ['r1'],
      importBatchId: ['b1'],
      lastReviewPeriod: ['MONTH', 'YEAR'],
      decisionDateFrom: '2026-01-01',
      decisionDateTo: '2026-01-31',
      limitationEndsFrom: '2027-01-20',
      limitationEndsTo: '2027-02-14',
      linked: 'false',
      limitationUncomputed: 'true',
      missingDecision: 'true',
      missingInfo: 'false',
      officerMissing: 'true',
      noTeam: 'true',
      reviewOverdue: 'true',
    };
    expect(stayFilterQuery(applied)).toEqual({
      ...applied,
      linked: false,
      limitationUncomputed: true,
      missingDecision: true,
      missingInfo: false,
      officerMissing: true,
      noTeam: true,
      reviewOverdue: true,
    });
  });

  it('sends nothing for nothing chosen', () => {
    expect(stayFilterQuery({})).toEqual({});
    expect(stayFilterQuery({ status: [], crimeId: [], decisionDateFrom: '', linked: '' })).toEqual({});
  });

  /** The server answers 400 to a value it does not know: a hand-edited address must not turn the list into a failure. */
  it('drops what the server would refuse: unknown codes, impossible days, over-long ids, repeats, too many', () => {
    expect(
      stayFilterQuery({
        status: ['ACTIVE', 'BOGUS', 'ACTIVE'],
        severity: ['nope'],
        lastReviewPeriod: ['DECADE'],
        crimeId: ['x'.repeat(65), 'ok', 'ok'],
        decisionDateFrom: '2026-02-30',
        decisionDateTo: '05/05/2026',
        linked: 'yes',
      }),
    ).toEqual({ status: ['ACTIVE'], crimeId: ['ok'] });
    const many = Array.from({ length: 201 }, (_, n) => `t${n}`);
    expect(stayFilterQuery({ assignedTeamId: many }).assignedTeamId).toHaveLength(200);
  });

  it('a range that ends before it starts is named and not sent; equal days are a range of one day (QR-19)', () => {
    const reversed: StayFilterValue = {
      decisionDateFrom: '2026-03-02',
      decisionDateTo: '2026-03-01',
      limitationEndsFrom: '2027-02-14',
      limitationEndsTo: '2027-01-20',
    };
    expect(reversedRanges(reversed)).toEqual(['decisionDate', 'limitationEnds']);
    expect(stayFilterQuery(reversed)).toEqual({});
    const oneDay = { decisionDateFrom: '2026-03-01', decisionDateTo: '2026-03-01' };
    expect(reversedRanges(oneDay)).toEqual([]);
    expect(stayFilterQuery(oneDay)).toEqual(oneDay);
    expect(reversedRanges({ decisionDateFrom: '2026-03-02' })).toEqual([]);
  });
});
