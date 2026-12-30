import { describe, expect, it } from 'vitest';
import { displayName } from './displayName';

describe('displayName: what the header calls the person signed in', () => {
  it.each([
    [{ lastName: 'Tổng hợp', firstName: 'Đội 4 (1)', username: 'doi4.canbo', email: null }, 'Tổng hợp Đội 4 (1)'],
    [{ lastName: null, firstName: null, username: 'doi4.canbo', email: null }, 'doi4.canbo'],
    [{ email: 'a@b.c' }, 'a@b.c'],
    [null, '—'],
  ])('%o', (user, name) => {
    expect(displayName(user)).toBe(name);
  });
});
