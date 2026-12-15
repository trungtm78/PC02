import { describe, expect, it } from 'vitest';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { isStoppedTeam, unitName } from '../unitName';

describe('unitName (E-05, AC-110)', () => {
  it('names a working team plainly, and a stopped one with the word of the locale, whichever way it stopped', () => {
    expect(unitName({ name: 'Đội 1', status: 'ACTIVE' })).toBe('Đội 1');
    expect(unitName({ name: 'Đội 1' })).toBe('Đội 1');
    expect(unitName({ name: 'Đội 1', status: 'INACTIVE' })).toBe(L.unitStopped('Đội 1'));
    expect(unitName({ name: 'Đội 1', status: 'ARCHIVED' })).toBe(L.unitStopped('Đội 1'));
  });

  it('has no name for no team', () => {
    expect(unitName(null)).toBeUndefined();
    expect(unitName(undefined)).toBeUndefined();
    expect(isStoppedTeam(null)).toBe(false);
  });
});
