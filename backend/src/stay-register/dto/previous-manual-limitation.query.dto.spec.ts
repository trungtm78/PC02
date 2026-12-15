import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PreviousManualLimitationQueryDto } from './previous-manual-limitation.query.dto';

const errorsOf = async (query: object) =>
  (
    await validate(plainToInstance(PreviousManualLimitationQueryDto, query))
  ).map((e) => e.property);

describe('PreviousManualLimitationQueryDto', () => {
  it('takes a register with an incident, or with a case', async () => {
    expect(
      await errorsOf({ register: 'SUSPENSION', incidentId: 'inc-1' }),
    ).toEqual([]);
    expect(
      await errorsOf({ register: 'DISCONTINUATION', caseId: 'case-1' }),
    ).toEqual([]);
  });

  it.each([
    [{ incidentId: 'inc-1' }, 'register'],
    [{ register: 'OTHER', incidentId: 'inc-1' }, 'register'],
    [{ register: 'SUSPENSION', incidentId: '' }, 'incidentId'],
    [{ register: 'SUSPENSION', caseId: 'x'.repeat(65) }, 'caseId'],
  ])('refuses %j', async (query, property) => {
    expect(await errorsOf(query)).toEqual([property]);
  });
});
