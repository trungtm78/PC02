import { readFileSync } from 'fs';
import { join } from 'path';
import { STAY_CARD_DIMENSIONS } from './stay-entry-query.service';

/**
 * AC-04: a card's number leaves out what the card dimensions filter on, so the list opened from the card must drop the
 * same panel boxes. The frontend keeps its own copy of the dimensions; the two are compared here.
 */
it('the screen drops the same filters for a card as the server does when it counts one', () => {
  const source = readFileSync(
    join(__dirname, '../../../frontend/src/features/stay-register/types.ts'),
    'utf8',
  );
  const list = /STAY_CARD_DIMENSIONS = \[([^\]]*)\]/.exec(source);
  expect(list).not.toBeNull();
  const onScreen = [...list![1].matchAll(/'(\w+)'/g)].map((match) => match[1]);
  expect(onScreen.sort()).toEqual([...STAY_CARD_DIMENSIONS].sort());
});
