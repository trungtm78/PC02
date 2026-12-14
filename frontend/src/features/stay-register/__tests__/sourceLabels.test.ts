import { describe, expect, it } from 'vitest';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { StaySource } from '@/shared/enums/generated';

describe('the source of a register entry', () => {
  it('calls a loaded entry "Dữ liệu cũ", as SPEC BR-28 and the full export of the register do', () => {
    expect(L.list.filters.sources[StaySource.LEGACY]).toBe('Dữ liệu cũ');
  });
});
