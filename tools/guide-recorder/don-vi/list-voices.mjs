/** Prints [{text, file}] of the sentences whose voice is not in the cache yet; don-vi/voices.py makes them, four at a time. */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { TTS, WORK_DIR } from '../guide.config.mjs';
import { DON_VI_BOARDS } from '../storyboards/don-vi.mjs';

const dir = path.join(WORK_DIR, 'tts-cache');
fs.mkdirSync(dir, { recursive: true });
const all = [...new Set(DON_VI_BOARDS.flatMap((b) => b.scenes.flatMap((s) => (s.card ? s.say : s.steps.map((x) => x.say)).filter(Boolean))))];
const out = all.map((text) => ({ text, file: path.join(dir, `${createHash('sha1').update(`${TTS.voice}|${TTS.rate}|${TTS.pitch}|${text}`).digest('hex')}.mp3`) })).filter((x) => !fs.existsSync(x.file));
process.stdout.write(JSON.stringify(out));
