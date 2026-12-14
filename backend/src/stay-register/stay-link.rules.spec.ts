import {
  accusedToCopy,
  assertAttachableStatus,
  assertSameRegister,
  attachableStatus,
  planMergeCells,
  sharedValuesOnAttach,
} from './stay-link.rules';
import { STAY_ERROR } from './stay-register.codes';

describe('attachableStatus (BR-01, BR-16)', () => {
  it.each([
    ['SUSPENSION', 'INCIDENT', 'TAM_DINH_CHI'],
    ['SUSPENSION', 'CASE', 'TAM_DINH_CHI'],
    ['DISCONTINUATION', 'CASE', 'DINH_CHI'],
    ['DISCONTINUATION', 'INCIDENT', null],
  ] as const)('%s register, %s record: %s', (register, kind, expected) => {
    expect(attachableStatus(register, kind)).toBe(expected);
  });
});

describe('assertAttachableStatus, assertSameRegister', () => {
  const thrown = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      return error as { getResponse(): { code: string; details: unknown[] } };
    }
    throw new Error('expected a refusal');
  };

  it('names the status the register needs', () => {
    const error = thrown(() =>
      assertAttachableStatus(
        { register: 'DISCONTINUATION', recordKind: 'CASE' },
        { status: 'TAM_DINH_CHI' },
      ),
    );
    expect(error.getResponse().code).toBe(
      STAY_ERROR.LINK_RECORD_NOT_ATTACHABLE,
    );
    expect(error.getResponse().details[0]).toEqual({
      reason: 'STATUS',
      status: 'TAM_DINH_CHI',
      expected: 'DINH_CHI',
    });
  });

  it('takes the record in the right status, and refuses a register that takes no record of the kind', () => {
    expect(() =>
      assertAttachableStatus(
        { register: 'SUSPENSION', recordKind: 'INCIDENT' },
        { status: 'TAM_DINH_CHI' },
      ),
    ).not.toThrow();
    expect(() =>
      assertAttachableStatus(
        { register: 'DISCONTINUATION', recordKind: 'INCIDENT' },
        { status: 'TAM_DINH_CHI' },
      ),
    ).toThrow();
  });

  it('merges inside one register only', () => {
    expect(() =>
      assertSameRegister(
        { register: 'SUSPENSION' },
        { register: 'SUSPENSION' },
      ),
    ).not.toThrow();
    const error = thrown(() =>
      assertSameRegister(
        { register: 'SUSPENSION' },
        { register: 'DISCONTINUATION' },
      ),
    );
    expect(error.getResponse().details[0]).toMatchObject({
      reason: 'REGISTER',
      register: 'DISCONTINUATION',
    });
  });
});

describe('sharedValuesOnAttach (BR-34)', () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  it('keeps the record’s value where it has one and takes the entry’s where it has none', () => {
    expect(
      sharedValuesOnAttach(
        {
          severity: 'RAT_NGHIEM_TRONG',
          occurredOn: day('2019-01-02'),
          receivedOn: day('2019-02-03'),
        },
        { severity: 'NGHIEM_TRONG', occurredOn: null, receivedOn: null },
      ),
    ).toEqual({
      severity: 'NGHIEM_TRONG',
      occurredOn: day('2019-01-02'),
      receivedOn: day('2019-02-03'),
    });
  });

  it('is empty where neither has a value', () => {
    expect(
      sharedValuesOnAttach(
        { severity: null, occurredOn: null, receivedOn: null },
        { severity: null, occurredOn: null, receivedOn: null },
      ),
    ).toEqual({ severity: null, occurredOn: null, receivedOn: null });
  });
});

describe('planMergeCells (AC-68)', () => {
  const plan = (
    source: Record<string, unknown>,
    target: Record<string, unknown>,
    hidden: string[] = [],
    governed = false,
  ) =>
    Object.fromEntries(
      planMergeCells(
        Object.keys({ ...source, ...target }),
        source,
        target,
        (field) => hidden.includes(field),
        governed,
      ).map((cell) => [cell.field, cell.outcome]),
    );

  it('fills what the target lacks, never overwrites, and tells the rest apart', () => {
    expect(
      plan(
        { a: 'x', b: 'x', c: 'x', d: null, e: null, f: [], g: ['k'] },
        { a: null, b: 'y', c: 'x', d: 'z', e: null, f: [], g: [] },
      ),
    ).toEqual({
      a: 'FILL',
      b: 'KEEP',
      c: 'SAME',
      d: 'KEEP',
      e: 'EMPTY',
      f: 'EMPTY',
      g: 'FILL',
    });
  });

  it('treats equal dates as the same and different ones as kept', () => {
    expect(
      plan(
        { d1: new Date('2020-01-01'), d2: new Date('2020-01-02') },
        { d1: new Date('2020-01-01'), d2: new Date('2020-01-01') },
      ),
    ).toEqual({ d1: 'SAME', d2: 'KEEP' });
  });

  it('never compares or fills a cell the person may not read, whatever its values', () => {
    expect(plan({ a: 'x' }, { a: null }, ['a'])).toEqual({ a: 'HIDDEN' });
    expect(plan({ a: 'x' }, { a: 'y' }, ['a'])).toEqual({ a: 'HIDDEN' });
  });

  it('does not fill a decision cell of a case under legal actions', () => {
    expect(
      plan({ decisionNumber: '9' }, { decisionNumber: null }, [], true),
    ).toEqual({ decisionNumber: 'GOVERNED' });
    expect(plan({ note: 'n' }, { note: null }, [], true)).toEqual({
      note: 'FILL',
    });
  });
});

describe('accusedToCopy (BR-16)', () => {
  it('is the same person by name without accents, case and spaces, and birth year', () => {
    const { copy, duplicates } = accusedToCopy(
      [
        { fullName: 'Nguyễn  Văn An', birthYear: 1980 },
        { fullName: 'Nguyễn Văn An', birthYear: 1981 },
        { fullName: 'Trần Thị Bình', birthYear: null },
        { fullName: 'TRAN THI BINH', birthYear: null },
      ],
      [{ fullName: 'nguyen van an', birthYear: 1980 }],
    );
    expect(copy.map((p) => [p.fullName, p.birthYear])).toEqual([
      ['Nguyễn Văn An', 1981],
      ['Trần Thị Bình', null],
    ]);
    expect(duplicates).toBe(2);
  });
});
