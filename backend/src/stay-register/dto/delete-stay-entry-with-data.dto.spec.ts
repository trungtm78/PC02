import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { DeleteStayEntryWithDataDto } from './delete-stay-entry-with-data.dto';

/** The body through the pipe of the application (whitelist): what the command of AC-72 reads must survive it. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const read = (body: object) =>
  pipe.transform(body, { type: 'body', metatype: DeleteStayEntryWithDataDto });

const STAMP = '2026-12-11T02:00:00.000Z';
const BODY = { confirmCode: 'TDC-2026-00007', expectedUpdatedAt: STAMP };

describe('DeleteStayEntryWithDataDto', () => {
  it('takes the stamps of the entries that go with the one named', async () => {
    const linked = [{ id: 'e2', expectedUpdatedAt: STAMP }];
    await expect(read({ ...BODY, linked })).resolves.toMatchObject({ linked });
    await expect(read(BODY)).resolves.toMatchObject(BODY);
  });

  it.each([
    ['a stamp that is no day', [{ id: 'e2', expectedUpdatedAt: 'x' }]],
    ['an entry with no stamp', [{ id: 'e2' }]],
    ['an unknown cell', [{ id: 'e2', expectedUpdatedAt: STAMP, code: 'x' }]],
    ['something that is no list', 'e2'],
  ])('refuses %s', async (_, linked) => {
    await expect(read({ ...BODY, linked })).rejects.toThrow(
      BadRequestException,
    );
  });
});
