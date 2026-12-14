import { StayRegisterKind } from '@prisma/client';
import { nativePolicyAliases } from '../cases/governance/case-native-field-policy';
import { StayCaseMask, stayCellSources } from './stay-case-mask';

describe('The case fields the cells of a register are copied from', () => {
  // A key the case policy does not know can never be restricted: the cell mapped to it would never be masked.
  it.each(Object.values(StayRegisterKind))(
    'are all registered policy keys (%s)',
    (register) => {
      for (const key of Object.values(stayCellSources(register)).flat())
        expect(() => nativePolicyAliases(key)).not.toThrow();
    },
  );
});

describe('Whether an entry diverges from its case says what the case status says (BR-18, AC-103)', () => {
  const mask = new StayCaseMask(
    new Map([['restricted', new Set(['previousStatus'])]]),
  );

  it('is blanked, with the cell it is computed from, for an entry of a case whose status the person may not read', () => {
    const row = {
      caseId: 'restricted',
      previousStatus: 'DANG_DIEU_TRA',
      divergesFromRecord: true,
    };
    expect(mask.apply(row)).toMatchObject({
      previousStatus: null,
      divergesFromRecord: false,
    });
  });

  it('is kept for an entry of a case that hides nothing from the person, and for an entry with no case', () => {
    const open = { caseId: 'other', divergesFromRecord: true };
    expect(mask.apply(open)).toEqual(open);
    const unlinked = { caseId: null, divergesFromRecord: true };
    expect(mask.apply(unlinked)).toEqual(unlinked);
  });
});
