import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateCrimeDefaultSeverityDto } from './update-crime-default-severity.dto';

async function errorsOf(body: unknown) {
  const dto = plainToInstance(UpdateCrimeDefaultSeverityDto, body);
  return validate(dto);
}

describe('UpdateCrimeDefaultSeverityDto', () => {
  it.each([
    'IT_NGHIEM_TRONG',
    'NGHIEM_TRONG',
    'RAT_NGHIEM_TRONG',
    'DAC_BIET_NGHIEM_TRONG',
  ])('accepts the gravity %s', async (value) => {
    expect(await errorsOf({ defaultSeverity: value })).toHaveLength(0);
  });

  it('accepts null: clearing the default is a valid edit', async () => {
    expect(await errorsOf({ defaultSeverity: null })).toHaveLength(0);
  });

  it('rejects a body that does not carry the key at all', async () => {
    const errors = await errorsOf({});
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('defaultSeverity');
  });

  it('rejects a value outside the gravity set, including an empty string', async () => {
    expect(await errorsOf({ defaultSeverity: 'NANG' })).toHaveLength(1);
    expect(await errorsOf({ defaultSeverity: '' })).toHaveLength(1);
  });
});
