/**
 * Puts the recorded scenes of a clip end to end, with what makes a clip easy to follow for a first-time viewer:
 *
 *   - a CARD scene (`{ id, card: { kicker?, title, lines? }, say: [sentences] }`): plain text on a clean background
 *     with the voice over it. Used for the overview at the start and the recap at the end. Nothing is recorded.
 *   - a title card before every chapter (a scene that is not `sameChapter`): its number and name, spoken.
 *   - `cutLastCues: n` on a scene: its last n sentences (and the picture under them) are left out.
 *
 * A board may take its scenes from another board's recordings (`workSlug`), so that one long recording can be
 * published as several short parts without recording again.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { VIDEO, VIDEO_OUT, VTT_OUT, IMG_OUT, WORK_DIR } from '../guide.config.mjs';
import { probeDuration } from './tts.mjs';
import { buildSrt, buildVtt, splitCue } from './subtitles.mjs';

const FPS = 25;
const BAND_COLOUR = '0x0f172a';
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');

function cardHtml(card) {
  const lines = (card.lines ?? []).map((line, i) => `<li><span>${i + 1}</span>${esc(line)}</li>`).join('');
  return `<!doctype html><html lang="vi"><body style="margin:0;width:${VIDEO.width}px;height:${VIDEO.height}px;background:#f8fafc;
    font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;padding:0 150px;">
    <div style="width:96px;height:8px;background:#b45309;border-radius:4px;margin-bottom:34px"></div>
    ${card.kicker ? `<div style="font-size:30px;font-weight:600;color:#b45309;letter-spacing:.5px;margin-bottom:14px">${esc(card.kicker)}</div>` : ''}
    <div style="font-size:${lines ? 50 : 58}px;font-weight:700;line-height:1.22;color:#003973">${esc(card.title)}</div>
    ${lines ? `<ol style="list-style:none;padding:0;margin:44px 0 0;font-size:34px;line-height:1.3">${lines}</ol>` : ''}
    <style>li{display:flex;align-items:flex-start;gap:22px;margin-bottom:22px}
      li span{flex:none;width:48px;height:48px;border-radius:50%;background:#003973;color:#fff;font-size:26px;font-weight:700;display:flex;align-items:center;justify-content:center}</style>
  </body></html>`;
}

async function makeCard(browser, dir, card, sentences, { voices, ffmpeg }) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: VIDEO.width, height: VIDEO.height } });
  await page.setContent(cardHtml(card));
  await page.screenshot({ path: path.join(dir, 'card.png') });
  await page.close();
  const segs = await voices(sentences);
  const cues = [];
  let at = 0.6;
  segs.forEach((seg, i) => {
    fs.copyFileSync(seg.file, path.join(dir, `a${i}.mp3`));
    cues.push({ text: sentences[i], offset: at, dur: seg.dur });
    at += seg.dur + 0.45;
  });
  const total = Math.max(2.5, at + 0.5);
  const args = ['-loop', '1', '-framerate', String(FPS), '-i', 'card.png'];
  cues.forEach((_, i) => args.push('-i', `a${i}.mp3`));
  const filters = [`[0:v]fps=${FPS},pad=${VIDEO.width}:${VIDEO.height + VIDEO.subBand}:0:0:color=${BAND_COLOUR},setsar=1[v]`];
  if (cues.length) {
    cues.forEach((c, i) => filters.push(`[${i + 1}:a]aresample=48000,adelay=${Math.round(c.offset * 1000)}:all=1[a${i}]`));
    filters.push(`${cues.map((_, i) => `[a${i}]`).join('')}amix=inputs=${cues.length}:normalize=0:dropout_transition=0,apad[a]`);
  } else filters.push('anullsrc=r=48000:cl=mono[a]');
  args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-ac', '1', 'scene.mkv');
  ffmpeg(args, dir);
  return { cues, seconds: total };
}

const ORDINAL = ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười'];

export async function assembleClip(board, tools) {
  const { ffmpeg, clock } = tools;
  const source = path.join(WORK_DIR, board.workSlug ?? board.slug);
  const clipDir = path.join(WORK_DIR, board.slug);
  fs.mkdirSync(clipDir, { recursive: true });
  for (const scene of board.scenes) {
    if (!scene.card && !fs.existsSync(path.join(source, scene.id, 'scene.mkv'))) return null;
  }
  const browser = await chromium.launch({ headless: true });
  const all = [];
  const chapters = [];
  const list = [];
  let start = 0;
  let chapterNo = 0;
  const add = (file, cues, seconds) => {
    list.push(`file '${file.replace(/\\/g, '/')}'`, `outpoint ${seconds.toFixed(3)}`);
    for (const cue of cues) all.push({ ...cue, offset: start + cue.offset });
    start += seconds;
  };
  try {
    for (const scene of board.scenes) {
      if (scene.card) {
        const dir = path.join(clipDir, scene.id);
        const made = await makeCard(browser, dir, scene.card, scene.say ?? [], tools);
        add(path.join(dir, 'scene.mkv'), made.cues, made.seconds);
        continue;
      }
      const dir = path.join(source, scene.id);
      if (!scene.sameChapter && board.chapterCards !== false) {
        chapterNo += 1;
        chapters.push({ at: start, title: scene.title });
        const cardDir = path.join(clipDir, `${scene.id}__the`);
        const made = await makeCard(browser, cardDir, { kicker: `Phần ${chapterNo}`, title: scene.title },
          [`Phần ${ORDINAL[chapterNo - 1] ?? chapterNo}. ${scene.title}.`], tools);
        add(path.join(cardDir, 'scene.mkv'), made.cues, made.seconds);
      } else if (!scene.sameChapter) chapters.push({ at: start, title: scene.title });
      let { cues } = JSON.parse(fs.readFileSync(path.join(dir, 'cues.json'), 'utf8'));
      let seconds = probeDuration(path.join(dir, 'scene.mkv'));
      // `trimEnd: seconds` shortens a silent tail (the picture after the last sentence).
      if (scene.trimEnd) seconds = Math.max(cues[cues.length - 1].offset + cues[cues.length - 1].dur + 0.5, seconds - scene.trimEnd);
      if (scene.cutLastCues) {
        seconds = cues[cues.length - scene.cutLastCues].offset - 0.25;
        cues = cues.slice(0, -scene.cutLastCues);
      }
      if (scene.cutFirstCues) {
        // The first sentences (and the picture under them) are left out: the scene starts just before the next one.
        const from = Math.max(0, cues[scene.cutFirstCues].offset - 0.4);
        cues = cues.slice(scene.cutFirstCues).map((cue) => ({ ...cue, offset: cue.offset - from }));
        list.push(`file '${path.join(dir, 'scene.mkv').replace(/\\/g, '/')}'`, `inpoint ${from.toFixed(3)}`, `outpoint ${seconds.toFixed(3)}`);
        for (const cue of cues) all.push({ ...cue, offset: start + cue.offset });
        start += seconds - from;
        continue;
      }
      add(path.join(dir, 'scene.mkv'), cues, seconds);
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(clipDir, 'list.txt'), list.join('\n'));
  const band = VIDEO.subBand;
  const unit = 288 / (VIDEO.height + band);
  const lineChars = band ? Math.floor(VIDEO.width / 15.5) : 42;
  const lines = band ? 2 : 3;
  const pieces = all.flatMap((cue) => splitCue(cue, lineChars, lines));
  buildSrt(pieces, path.join(clipDir, 'clip.srt'), lineChars, lines);
  const vtt = path.join(VTT_OUT, `${board.slug}.vtt`);
  buildVtt(pieces, vtt, lineChars, lines);
  const style = band
    ? `FontName=Arial,FontSize=${(28 * unit).toFixed(2)},PrimaryColour=&H00FFFFFF,BorderStyle=1,Outline=0,Shadow=0,MarginV=${Math.max(1, Math.round(8 * unit))},Alignment=2`
    : 'FontName=Arial,FontSize=16,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=4,BackColour=&H99000000,Outline=0,Shadow=0,MarginV=26,Alignment=2';
  const mp4 = path.join(VIDEO_OUT, `${board.slug}.mp4`);
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-vf', `subtitles=clip.srt:force_style='${style}'`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(board.crf ?? 24), '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-movflags', '+faststart', mp4], clipDir);
  const poster = path.join(IMG_OUT, `${board.slug}.jpg`);
  ffmpeg(['-ss', String(board.posterAt ?? 2), '-i', mp4, '-frames:v', '1', '-q:v', '3', poster]);
  const chapterText = chapters.map((c) => `${clock(c.at)}  ${c.title}`).join('\n');
  fs.writeFileSync(path.join(clipDir, 'chapters.txt'), `${board.title}\n${chapterText}\n(total ${clock(start)})\n`);
  console.log(`[${board.slug}] ${clock(start)} → ${mp4}\n${chapterText}`);
  return { mp4, vtt, poster, cues: pieces.length, seconds: start };
}
