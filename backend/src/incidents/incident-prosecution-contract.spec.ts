import type { Incident } from '@prisma/client';
import { incidentSourceToCase } from './incident-prosecution-contract';

describe('incidentSourceToCase: the offence date of the case', () => {
  const source = (over: Partial<Incident>) => over as Incident;

  it('takes the offence date column of the incident', () => {
    const made = incidentSourceToCase(
      source({
        ngayXayRa: new Date('2018-03-08'),
        fromDate: new Date('2018-01-01'),
      }),
    );
    expect(made.ngayXayRa).toEqual(new Date('2018-03-08'));
  });

  it('reads the older `fromDate` column while the incident has no offence date of its own', () => {
    const made = incidentSourceToCase(
      source({ ngayXayRa: null, fromDate: new Date('2018-01-01') }),
    );
    expect(made.ngayXayRa).toEqual(new Date('2018-01-01'));
  });
});
