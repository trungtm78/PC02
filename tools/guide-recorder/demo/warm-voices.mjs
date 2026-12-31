/**
 * Asks the voice service for every sentence of the demo clips BEFORE a recording session, and keeps them in the
 * voice cache. The free service drops requests for minutes at a time; without this a nine-scene session stops in
 * the middle, with the database already changed by the scenes before.
 *
 *   node tools/guide-recorder/demo/warm-voices.mjs        (repeat until it prints "all voices are there")
 */
import { DEMO_BOARDS } from '../storyboards/index.mjs';
import { voices } from '../lib/scenes.mjs';

const ORDINAL = ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười'];
const sentences = new Set();
for (const board of DEMO_BOARDS) {
  let chapter = 0;
  for (const scene of board.scenes) {
    if (scene.card) { for (const text of scene.say ?? []) sentences.add(text); continue; }
    if (!scene.sameChapter) { chapter += 1; sentences.add(`Phần ${ORDINAL[chapter - 1] ?? chapter}. ${scene.title}.`); }
    for (const step of scene.steps) if (step.say) sentences.add(step.say);
  }
}
const all = [...sentences];
for (let round = 1; round <= 6; round++) {
  try {
    await voices(all);
    console.log(`all voices are there (${all.length} sentences)`);
    process.exit(0);
  } catch (e) {
    console.log(`round ${round}: ${e.message.slice(0, 90)}`);
    await new Promise((r) => setTimeout(r, 20000));
  }
}
process.exit(1);
