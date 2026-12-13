import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateIncidentDto } from './create-incident.dto';
import { UpdateIncidentDto } from './update-incident.dto';
import { QueryIncidentsDto } from './query-incidents.dto';

/**
 * Crime gravity class (`capDoToiPham`) and offence date (`ngayXayRa`) of an incident (AC-26, BR-22).
 * The global pipe runs with `forbidNonWhitelisted`, so a field a DTO does not declare turns the WHOLE save into a 400.
 */
const properties = (errors: { property: string }[]) =>
  errors.map((e) => e.property);

type DtoClass = new () => object;

describe.each<[string, DtoClass, Record<string, unknown>]>([
  ['CreateIncidentDto', CreateIncidentDto, { name: 'A valid incident name' }],
  ['UpdateIncidentDto', UpdateIncidentDto, {}],
])('%s: offence class and offence date', (_name, Dto, base) => {
  const check = (extra: Record<string, unknown>) =>
    validate(plainToInstance(Dto, { ...base, ...extra }));

  it.each([
    'IT_NGHIEM_TRONG',
    'NGHIEM_TRONG',
    'RAT_NGHIEM_TRONG',
    'DAC_BIET_NGHIEM_TRONG',
  ])('accepts the gravity class %s', async (capDoToiPham) => {
    expect(properties(await check({ capDoToiPham }))).not.toContain(
      'capDoToiPham',
    );
  });

  it('rejects a gravity class that is not one of the four', async () => {
    expect(properties(await check({ capDoToiPham: 'KHONG_CO' }))).toContain(
      'capDoToiPham',
    );
  });

  it('rejects an empty string for the class: an empty cell is sent as null, never as ""', async () => {
    expect(properties(await check({ capDoToiPham: '' }))).toContain(
      'capDoToiPham',
    );
  });

  it('accepts null for both fields: that is how a cell is cleared', async () => {
    const errors = await check({ capDoToiPham: null, ngayXayRa: null });
    expect(properties(errors)).not.toContain('capDoToiPham');
    expect(properties(errors)).not.toContain('ngayXayRa');
  });

  it('accepts an offence date that is a real day', async () => {
    expect(properties(await check({ ngayXayRa: '2018-03-08' }))).not.toContain(
      'ngayXayRa',
    );
  });

  it.each(['2026-02-31', 'hôm qua', '08/03/2018'])(
    'rejects the offence date %s: not a real ISO day',
    async (ngayXayRa) => {
      expect(properties(await check({ ngayXayRa }))).toContain('ngayXayRa');
    },
  );
});

describe('QueryIncidentsDto: filter by gravity class', () => {
  const check = (extra: Record<string, unknown>) =>
    validate(plainToInstance(QueryIncidentsDto, extra));

  it('accepts a class of the four', async () => {
    expect(
      properties(await check({ capDoToiPham: 'DAC_BIET_NGHIEM_TRONG' })),
    ).not.toContain('capDoToiPham');
  });

  it('rejects any other value: a stray code reaching Prisma is a 500, here it is a 400', async () => {
    expect(properties(await check({ capDoToiPham: 'ABC' }))).toContain(
      'capDoToiPham',
    );
  });
});
