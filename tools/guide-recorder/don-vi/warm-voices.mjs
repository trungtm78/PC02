/** Every sentence of the clips for the units into the voice cache, before recording. Only the narration leaves the machine. */
import { DON_VI_BOARDS } from '../storyboards/don-vi.mjs';
import { voices } from '../lib/scenes.mjs';

const all = [...new Set(DON_VI_BOARDS.flatMap((b) => b.scenes.flatMap((s) => (s.card ? s.say : s.steps.map((x) => x.say)).filter(Boolean))))];
for (let round = 1; round <= 6; round++) {
  try {
    const made = await voices(all);
    for (const b of DON_VI_BOARDS) {
      const own = b.scenes.flatMap((s) => (s.card ? s.say : s.steps.map((x) => x.say)).filter(Boolean));
      console.log(b.slug, own.length, 'câu,', Math.round(own.reduce((t, x) => t + made[all.indexOf(x)].dur, 0)), 'giây lời đọc');
    }
    process.exit(0);
  } catch (e) { console.log(`round ${round}: ${e.message.slice(0, 120)}`); await new Promise((r) => setTimeout(r, 15000)); }
}
process.exit(1);
