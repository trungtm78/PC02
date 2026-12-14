import { StayRegisterKind } from '@prisma/client';
import { nativePolicyAliases } from '../cases/governance/case-native-field-policy';
import { stayCellSources } from './stay-case-mask';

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
