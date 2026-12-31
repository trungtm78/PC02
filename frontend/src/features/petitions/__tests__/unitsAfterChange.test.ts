import { describe, it, expect } from 'vitest';
import { unitsAfterChange } from '../internalUnit';

const TEAMS = [
  { id: 'root', name: 'PC02', parentId: null },
  { id: 't7', name: 'Tổ công tác Số 7', parentId: 'root' },
  { id: 't8', name: 'Tổ công tác Số 8', parentId: 'root' },
];
const given = { text: 'Tổ công tác Số 7', processingTeamId: 't7', assignedTeamId: 't7', createdTeamId: null };

/** BH-55, SPEC BR-05 and AC-06. */
describe('who loses sight of a petition when its processing unit changes', () => {
  it.each([
    ['another unit', 'Tổ công tác Số 8', given, ['Tổ công tác Số 7'], null],
    ['an outside unit', 'Somebody else', given, ['Tổ công tác Số 7'], null],
    ['no unit', '', given, ['Tổ công tác Số 7'], null],
    ['the same unit', ' Tổ công tác Số 7 ', given, [], null],
    ['the same unit, written another way', 'tổ ct 7', given, [], null],
    ['the unit that entered it', 'Tổ công tác Số 8', { ...given, createdTeamId: 't7' }, [], 'Tổ công tác Số 7'],
    ['only the root team before', 'Tổ công tác Số 8', { ...given, text: '', processingTeamId: null, assignedTeamId: 'root' }, [], null],
    ['an assigned unit without a processing one', 'Tổ công tác Số 8', { ...given, text: '', processingTeamId: null }, ['Tổ công tác Số 7'], null],
  ])('to %s', (_name, text, stored, losing, keeping) => {
    expect(unitsAfterChange(text, stored, TEAMS)).toEqual({ losing, keeping });
  });
});
