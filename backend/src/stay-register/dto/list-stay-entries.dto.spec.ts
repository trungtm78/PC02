import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListStayEntriesQueryDto } from './list-stay-entries.dto';

/**
 * The ValidationPipe layer of `GET /stay-register/entries` (AC-06, AC-07): the filters arrive as a query string, so a
 * single value, repeated keys and the text `true`/`false` must all come out as the service reads them, and a value the
 * list does not know is a 400 here, never a 500 from the database.
 */
const BASE = { register: 'SUSPENSION', recordKind: 'INCIDENT' };

async function parsed(query: Record<string, unknown>) {
  const dto = plainToInstance(ListStayEntriesQueryDto, { ...BASE, ...query });
  const errors = await validate(dto);
  return { dto, failed: errors.map((e) => e.property) };
}

describe('ListStayEntriesQueryDto', () => {
  it('takes the case id of the register link of a case (AC-35)', async () => {
    const { dto, failed } = await parsed({ caseId: 'case-1' });
    expect(failed).toEqual([]);
    expect(dto.caseId).toBe('case-1');
  });

  it('takes no filter at all: nothing is invented', async () => {
    const { dto, failed } = await parsed({});
    expect(failed).toEqual([]);
    expect(dto.status).toBeUndefined();
    expect(dto.sortBy).toBeUndefined();
    expect(dto.sortOrder).toBeUndefined();
  });

  it.each([
    ['status', 'RESTORED', ['RESTORED']],
    ['status', ['ACTIVE', 'EXPIRED'], ['ACTIVE', 'EXPIRED']],
    ['alertLevel', 'RED', ['RED']],
    ['alertLevel', ['GREEN', 'NONE'], ['GREEN', 'NONE']],
    ['severity', 'NGHIEM_TRONG', ['NGHIEM_TRONG']],
    ['source', ['EXCEL', 'LEGACY'], ['EXCEL', 'LEGACY']],
    ['crimeId', 'c1', ['c1']],
    ['assignedTeamId', ['t1', 't2'], ['t1', 't2']],
    ['custodyOfficerId', 'u1', ['u1']],
    ['fileStatusId', 'd1', ['d1']],
    ['resolutionResultId', 'd2', ['d2']],
    ['importBatchId', 'b1', ['b1']],
  ])(
    'the multi-value filter %s takes one value or repeated keys: %j',
    async (key, value, expected) => {
      const { dto, failed } = await parsed({ [key]: value });
      expect(failed).toEqual([]);
      expect((dto as unknown as Record<string, unknown>)[key]).toEqual(
        expected,
      );
    },
  );

  it.each([
    ['status', 'OPEN'],
    ['alertLevel', 'ORANGE'],
    ['severity', 'NHE'],
    ['source', 'EMAIL'],
    ['crimeId', ''],
    ['assignedTeamId', 'x'.repeat(65)],
  ])('refuses %s = %j', async (key, value) => {
    expect((await parsed({ [key]: value })).failed).toEqual([key]);
  });

  it('refuses more values than a filter can hold', async () => {
    const many = Array.from({ length: 201 }, (_, i) => `t${i}`);
    expect((await parsed({ assignedTeamId: many })).failed).toEqual([
      'assignedTeamId',
    ]);
    expect(
      (await parsed({ assignedTeamId: many.slice(0, 200) })).failed,
    ).toEqual([]);
  });

  it.each([
    'linked',
    'limitationUncomputed',
    'missingDecision',
    'missingInfo',
    'officerMissing',
    'noTeam',
    'archived',
  ])('the yes/no filter %s reads true and false, nothing else', async (key) => {
    expect(
      (await parsed({ [key]: 'true' })).dto[
        key as keyof ListStayEntriesQueryDto
      ],
    ).toBe(true);
    expect(
      (await parsed({ [key]: 'false' })).dto[
        key as keyof ListStayEntriesQueryDto
      ],
    ).toBe(false);
    expect((await parsed({ [key]: 'yes' })).failed).toEqual([key]);
  });

  it.each([
    'decisionDateFrom',
    'decisionDateTo',
    'limitationEndsFrom',
    'limitationEndsTo',
  ])('the date bound %s is a calendar day that exists', async (key) => {
    expect((await parsed({ [key]: '2027-02-28' })).failed).toEqual([]);
    for (const wrong of ['2027-02-29', '28/02/2027', '2027-02-28T10:00:00Z'])
      expect((await parsed({ [key]: wrong })).failed).toEqual([key]);
  });

  it.each([
    ['decisionDateFrom', 'decisionDateTo'],
    ['limitationEndsFrom', 'limitationEndsTo'],
  ])(
    'a range whose start %s is after its end %s is refused; one day, or one bound alone, is a range',
    async (from, to) => {
      expect(
        (await parsed({ [from]: '2027-03-02', [to]: '2027-03-01' })).failed,
      ).toEqual([to]);
      expect(
        (await parsed({ [from]: '2027-03-01', [to]: '2027-03-01' })).failed,
      ).toEqual([]);
      expect((await parsed({ [to]: '2027-03-01' })).failed).toEqual([]);
      expect((await parsed({ [from]: '2027-03-01' })).failed).toEqual([]);
    },
  );

  it('sorts by a column of the list only, in either direction', async () => {
    expect(
      (await parsed({ sortBy: 'decisionDate', sortOrder: 'desc' })).failed,
    ).toEqual([]);
    expect((await parsed({ sortBy: 'recordSnapshot' })).failed).toEqual([
      'sortBy',
    ]);
    expect((await parsed({ sortOrder: 'up' })).failed).toEqual(['sortOrder']);
  });
});
