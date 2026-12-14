import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PreviewLimitationDto } from './preview-limitation.dto';

const errorsOf = async (body: object) =>
  (await validate(plainToInstance(PreviewLimitationDto, body))).map(
    (e) => e.property,
  );

describe('PreviewLimitationDto', () => {
  it('takes any of the three cells, or none', async () => {
    expect(await errorsOf({})).toEqual([]);
    expect(
      await errorsOf({
        severity: 'NGHIEM_TRONG',
        occurredOn: '2018-03-08',
        receivedOn: null,
      }),
    ).toEqual([]);
  });

  it.each([
    [{ severity: 'XX' }, 'severity'],
    [{ occurredOn: '2018-02-30' }, 'occurredOn'],
    [{ receivedOn: '2018-03-08T10:00:00Z' }, 'receivedOn'],
  ])('refuses %j', async (body, property) => {
    expect(await errorsOf(body)).toEqual([property]);
  });
});
