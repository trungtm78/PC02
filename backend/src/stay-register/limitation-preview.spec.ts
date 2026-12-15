import { CapDoToiPham } from '@prisma/client';
import { previewLimitation, type LimitationYears } from './limitation';

/** The default table of the settings (SPEC BR-08): 5 / 10 / 15 / 20 years. */
const YEARS: LimitationYears = {
  [CapDoToiPham.IT_NGHIEM_TRONG]: 5,
  [CapDoToiPham.NGHIEM_TRONG]: 10,
  [CapDoToiPham.RAT_NGHIEM_TRONG]: 15,
  [CapDoToiPham.DAC_BIET_NGHIEM_TRONG]: 20,
};

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('previewLimitation: what the form shows before anything is saved', () => {
  // V-04 of the approved examples: "Nghiêm trọng, ngày xảy ra 08/03/2018" gives 08/03/2028.
  it('V-04: computes from the day of the offence and says which day and how many years', () => {
    expect(
      previewLimitation({
        severity: CapDoToiPham.NGHIEM_TRONG,
        occurredOn: day('2018-03-08'),
        receivedOn: day('2018-05-01'),
        years: YEARS,
      }),
    ).toEqual({
      status: 'COMPUTED',
      endsOn: '2028-03-08',
      mode: 'BY_OCCURRENCE',
      explanation: {
        anchor: 'OCCURRED_ON',
        anchorOn: '2018-03-08',
        years: 10,
        severity: CapDoToiPham.NGHIEM_TRONG,
      },
      missing: [],
    });
  });

  // V-05: no day of the offence, a day of receipt: counted from it and marked provisional.
  it('V-05: counts from the day of receipt and marks the result provisional', () => {
    const preview = previewLimitation({
      severity: CapDoToiPham.NGHIEM_TRONG,
      occurredOn: null,
      receivedOn: day('2020-02-29'),
      years: YEARS,
    });
    expect(preview).toMatchObject({
      status: 'COMPUTED',
      endsOn: '2030-02-28',
      mode: 'PROVISIONAL',
      explanation: { anchor: 'RECEIVED_ON', anchorOn: '2020-02-29', years: 10 },
    });
  });

  it.each([
    ['no classification', null, day('2018-03-08'), ['SEVERITY']],
    ['no day at all', CapDoToiPham.NGHIEM_TRONG, null, ['DATES']],
    ['neither', null, null, ['SEVERITY', 'DATES']],
  ])('says what is missing when %s', (_name, severity, on, missing) => {
    expect(
      previewLimitation({
        severity,
        occurredOn: on,
        receivedOn: null,
        years: YEARS,
      }),
    ).toEqual({
      status: 'INSUFFICIENT',
      endsOn: null,
      mode: null,
      explanation: null,
      missing,
    });
  });

  it('uses the years of the settings it is given, not a copy of the defaults', () => {
    const preview = previewLimitation({
      severity: CapDoToiPham.NGHIEM_TRONG,
      occurredOn: day('2018-03-08'),
      receivedOn: null,
      years: { ...YEARS, [CapDoToiPham.NGHIEM_TRONG]: 12 },
    });
    expect(preview.endsOn).toBe('2030-03-08');
  });
});
