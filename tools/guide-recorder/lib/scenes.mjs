/**
 * Recorder of a clip made of SCENES (a storyboard that exports `scenes` instead of `steps`).
 *
 * Why scenes: a ten-minute clip cannot be re-recorded from the start each time one screen misbehaves, and one clip
 * needs several signed-in people. Each scene is its own browser session (its own account), recorded to
 * `.work/<slug>/<scene id>/`; the clip is the scenes put end to end, with ONE subtitle track and the chapter list.
 *
 *   board  { slug, title, scenes: [ { id, title, account?, prepare?(page, ctx), steps: [ step ] } ] }
 *   step   { say?: string, before?(page, ctx), during?(page, ctx) }
 *
 * `prepare` runs before the scene's clock starts (sign-in, opening the first screen) and is cut from the picture.
 * For a step: `before` runs in silence, then the sentence `say` starts and `during` runs WHILE it is spoken; the
 * step ends when both the voice (plus a short pause) and `during` are over. So the voice says what is being done.
 * A failing step stops the recording (a clip with a broken screen is worse than no clip) and leaves `fail.png`.
 */
import { chromium } from 'playwright';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';
import { VIDEO, VIDEO_OUT, VTT_OUT, IMG_OUT, WORK_DIR, APP, FFMPEG, TTS, ensureDirs } from '../guide.config.mjs';
import { synthSentences, probeDuration } from './tts.mjs';
import { buildSrt, buildVtt, splitCue } from './subtitles.mjs';
import { assembleClip } from './assemble.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FPS = 25;
const BAND_COLOUR = '0x0f172a';

/** A pointer that glides, and a ring at every click, so the viewer sees where the hand goes. */
const POINTER_SCRIPT = `
(() => {
  if (window.__guidePointer) return;
  window.__guidePointer = true;
  const add = () => {
    const c = document.createElement('div');
    c.id = '__guide_pointer';
    c.style.cssText = 'position:fixed;left:-100px;top:0;width:26px;height:26px;border-radius:50%;'
      + 'background:rgba(245,158,11,.38);border:2px solid #d97706;box-shadow:0 0 0 2px rgba(255,255,255,.7);'
      + 'z-index:2147483647;pointer-events:none;transform:translate(-50%,-50%);';
    document.documentElement.appendChild(c);
    const style = document.createElement('style');
    style.textContent = '@keyframes __guideRing{from{transform:translate(-50%,-50%) scale(.4);opacity:.9}to{transform:translate(-50%,-50%) scale(2.6);opacity:0}}'
      + '.__guide_ring{position:fixed;width:30px;height:30px;border-radius:50%;border:3px solid #dc2626;z-index:2147483646;pointer-events:none;animation:__guideRing .55s ease-out forwards}'
      + '.__guide_frame{position:fixed;border:3px solid #dc2626;border-radius:8px;box-shadow:0 0 0 4px rgba(220,38,38,.18);z-index:2147483645;pointer-events:none;transition:opacity .2s}';
    document.documentElement.appendChild(style);
    const z = () => parseFloat(document.documentElement.style.zoom) || 1;
    document.addEventListener('mousemove', (e) => { c.style.left = e.clientX / z() + 'px'; c.style.top = e.clientY / z() + 'px'; }, true);
    document.addEventListener('mousedown', (e) => {
      const r = document.createElement('div');
      r.className = '__guide_ring';
      r.style.left = e.clientX / z() + 'px'; r.style.top = e.clientY / z() + 'px';
      document.documentElement.appendChild(r);
      setTimeout(() => r.remove(), 700);
    }, true);
  };
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
`;

function demoPassword() {
  if (process.env.GUIDE_DEMO_PASS) return process.env.GUIDE_DEMO_PASS;
  const file = path.join(WORK_DIR, 'demo.env');
  const m = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').match(/^GUIDE_DEMO_PASS=(.+)$/m) : null;
  if (!m) throw new Error('GUIDE_DEMO_PASS is not set and .work/demo.env does not exist (run demo/seed-demo.cjs)');
  return m[1].trim();
}

/** Sessions are kept a few minutes in the work folder: the sign-in route refuses more than about ten a minute. */
const SESSION_FILE = path.join(WORK_DIR, 'tokens.json');
async function signIn(username) {
  const key = `${APP.apiURL}|${username}`;
  let all = {};
  try { all = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch (_e) { /* none yet */ }
  if (all[key] && Date.now() - all[key].at < 6 * 60 * 1000) return all[key];
  const fresh = { ...(await signInNow(username)), at: Date.now() };
  try { all = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch (_e) { all = {}; }
  all[key] = fresh;
  fs.writeFileSync(SESSION_FILE, JSON.stringify(all));
  return fresh;
}

async function signInNow(username) {
  const r = await fetch(`${APP.apiURL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: demoPassword() }),
  });
  const body = await r.json().catch(() => ({}));
  const d = body.data || body;
  if (!d.accessToken) throw new Error(`sign-in of ${username} failed: HTTP ${r.status}`);
  return { accessToken: d.accessToken, refreshToken: d.refreshToken || d.accessToken };
}

/** One mp3 per sentence, kept by content so that a scene recorded again does not ask the voice service again. */
export async function voices(sentences) {
  const cacheDir = path.join(WORK_DIR, 'tts-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const fileOf = (text) => path.join(cacheDir, `${createHash('sha1').update(`${TTS.voice}|${TTS.rate}|${TTS.pitch}|${text}`).digest('hex')}.mp3`);
  // The free voice service drops a request now and then: ask again for what is still missing, a few rounds.
  for (let round = 1; round <= 4; round++) {
    const missing = [...new Set(sentences.filter((t) => !fs.existsSync(fileOf(t))))];
    if (!missing.length) break;
    if (round > 1) await sleep(2500 * round);
    const tmp = path.join(cacheDir, `tmp-${process.pid}`);
    const made = await synthSentences(missing, tmp);
    made.forEach((seg, i) => { if (seg.file) fs.copyFileSync(seg.file, fileOf(missing[i])); });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const still = sentences.find((t) => !fs.existsSync(fileOf(t)));
  if (still) throw new Error(`the voice service gave nothing for: "${still.slice(0, 60)}…" (internet?)`);
  return sentences.map((text) => {
    const file = fileOf(text);
    const dur = probeDuration(file);
    if (!dur) throw new Error(`unreadable voice file for: "${text.slice(0, 60)}…"`);
    return { file, dur };
  });
}

function ffmpeg(args, cwd) {
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
}

/**
 * GUIDE_DRY=1: plays the scene without voice or film and leaves one picture after every step, `dry/<board>-<scene>-NN.png`.
 * It takes seconds, so a storyboard is tried this way first.
 */
const DRY = process.env.GUIDE_DRY === '1';

async function recordScene(board, scene, clipDir) {
  const dir = path.join(clipDir, scene.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const said = scene.steps.filter((s) => s.say).map((s) => s.say);
  console.log(`[${board.slug}/${scene.id}] ${scene.title} — ${said.length} câu`);
  const segs = DRY ? said.map(() => ({ file: null, dur: 0.1 })) : await voices(said);
  const voiceOf = new Map(said.map((text, i) => [text, segs[i]]));

  const browser = await chromium.launch({ headless: true, args: ['--force-color-profile=srgb', '--lang=vi-VN'] });
  const context = await browser.newContext({
    viewport: { width: VIDEO.width, height: VIDEO.height },
    recordVideo: { dir, size: { width: VIDEO.width, height: VIDEO.height } },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    baseURL: APP.baseURL,
    acceptDownloads: true,
  });
  await context.addInitScript(POINTER_SCRIPT);
  // GUIDE_ZOOM=1.2 (or `zoom` on the board) enlarges the application so that its text reads at 720p.
  const zoom = Number(board.zoom ?? process.env.GUIDE_ZOOM ?? 1);
  if (zoom !== 1) {
    await context.addInitScript((value) => {
      const apply = () => {
        document.documentElement.style.zoom = String(value);
        // Full-height boxes are sized in viewport units, which the zoom does not shrink: bring them back to the screen.
        if (!document.getElementById('__guide_zoom')) {
          const style = document.createElement('style');
          style.id = '__guide_zoom';
          const vh = (100 / value).toFixed(3) + 'vh';
          style.textContent = '.h-screen{height:' + vh + '!important}.min-h-screen{min-height:' + vh + '!important}.max-h-screen{max-height:' + vh + '!important}'
            // ...and the document itself must not be taller than the screen, or bringing a control into view moves the whole page.
            + 'html,body,#root{height:' + vh + '!important;min-height:0!important;max-height:' + vh + '!important;overflow:hidden!important}';
          document.documentElement.appendChild(style);
        }
      };
      if (document.documentElement) apply();
      document.addEventListener('DOMContentLoaded', apply);
    }, zoom);
  }
  if (scene.account) {
    const tokens = await signIn(scene.account);
    await context.addInitScript((t) => {
      try {
        sessionStorage.setItem('accessToken', t.accessToken);
        localStorage.setItem('refreshToken', t.refreshToken);
      } catch (_e) { /* storage not there yet */ }
    }, tokens);
  }
  const page = await context.newPage();
  const videoStart = performance.now();
  page.setDefaultTimeout(20000);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

  const stateFile = path.join(clipDir, 'state.json');
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  const ctx = { baseURL: APP.baseURL, apiURL: APP.apiURL, sleep, dir, state, password: demoPassword };
  const cues = [];
  let failure = null;
  let trim = 0;
  let total = 0;
  let at = -1;
  try {
    if (scene.prepare) await scene.prepare(page, ctx);
    await page.waitForTimeout(400);
    trim = (performance.now() - videoStart) / 1000;
    const t0 = performance.now();
    const elapsed = () => (performance.now() - t0) / 1000;
    await page.waitForTimeout(VIDEO.leadInSec * 1000);
    for (at = 0; at < scene.steps.length; at++) {
      const step = scene.steps[at];
      if (step.before) await step.before(page, ctx);
      const doing = step.during ? step.during(page, ctx) : Promise.resolve();
      if (step.say) {
        const voice = voiceOf.get(step.say);
        cues.push({ text: step.say, offset: elapsed(), dur: voice.dur, file: voice.file });
        await Promise.all([doing, page.waitForTimeout((voice.dur + VIDEO.padSec) * 1000)]);
      } else {
        await doing;
        await page.waitForTimeout(300);
      }
      if (DRY) {
        fs.mkdirSync(path.join(WORK_DIR, 'dry'), { recursive: true });
        await page.screenshot({ path: path.join(WORK_DIR, 'dry', `${board.slug}-${scene.id}-${String(at + 1).padStart(2, '0')}.png`) });
      }
    }
    await page.waitForTimeout(VIDEO.tailOutSec * 500);
    total = elapsed();
  } catch (e) {
    failure = e;
    await page.screenshot({ path: path.join(dir, 'fail.png') }).catch(() => {});
  }
  const video = page.video();
  await context.close();
  await browser.close();
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  if (failure) {
    const where = at >= 0 && at < scene.steps.length ? `step ${at} ("${(scene.steps[at].say || '').slice(0, 50)}")` : 'prepare';
    throw new Error(`[${board.slug}/${scene.id}] ${where}: ${failure.message}\n  screen at the failure: ${path.join(dir, 'fail.png')}`);
  }
  if (problems.length) console.warn(`[${board.slug}/${scene.id}] page errors:\n  ${problems.slice(0, 5).join('\n  ')}`);

  if (DRY) return;
  // ── the scene's picture and voice, exactly as long as each other ──────────────────────────────────────────
  const webm = await video.path();
  cues.forEach((c, i) => fs.copyFileSync(c.file, path.join(dir, `a${String(i).padStart(3, '0')}.mp3`)));
  const args = ['-ss', trim.toFixed(3), '-i', path.basename(webm)];
  cues.forEach((_, i) => args.push('-i', `a${String(i).padStart(3, '0')}.mp3`));
  const filters = [`[0:v]fps=${FPS},pad=${VIDEO.width}:${VIDEO.height + VIDEO.subBand}:0:0:color=${BAND_COLOUR},setsar=1[v]`];
  if (cues.length) {
    cues.forEach((c, i) => filters.push(`[${i + 1}:a]aresample=48000,adelay=${Math.round(c.offset * 1000)}:all=1[a${i}]`));
    filters.push(`${cues.map((_, i) => `[a${i}]`).join('')}amix=inputs=${cues.length}:normalize=0:dropout_transition=0,apad[a]`);
  } else {
    filters.push('anullsrc=r=48000:cl=mono[a]');
  }
  args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-ac', '1', 'scene.mkv');
  ffmpeg(args, dir);
  fs.writeFileSync(path.join(dir, 'cues.json'), JSON.stringify({ title: scene.title, cues: cues.map(({ text, offset, dur }) => ({ text, offset, dur })) }, null, 2));
  // Silence longer than two seconds between two sentences is dead air for the viewer: name it so it gets fixed.
  cues.forEach((c, i) => {
    const next = i + 1 < cues.length ? cues[i + 1].offset : total;
    const gap = next - (c.offset + c.dur);
    if (gap > 2.2) console.warn(`  im lặng ${gap.toFixed(1)} giây sau câu ${i + 1}: "${c.text.slice(0, 60)}…"`);
  });
  console.log(`[${board.slug}/${scene.id}] xong — ${total.toFixed(1)} giây`);
}

function clock(t) {
  const m = Math.floor(t / 60);
  return `${String(m).padStart(2, '0')}:${String(Math.floor(t - m * 60)).padStart(2, '0')}`;
}

function assemble(board, clipDir) {
  const all = [];
  const chapters = [];
  const list = [];
  let start = 0;
  for (const scene of board.scenes) {
    const dir = path.join(clipDir, scene.id);
    const mkv = path.join(dir, 'scene.mkv');
    if (!fs.existsSync(mkv)) return null;
    const { title, cues } = JSON.parse(fs.readFileSync(path.join(dir, 'cues.json'), 'utf8'));
    if (!scene.sameChapter) chapters.push({ at: start, title });
    for (const cue of cues) all.push({ ...cue, offset: start + cue.offset });
    list.push(`file '${scene.id}/scene.mkv'`);
    start += probeDuration(mkv);
  }
  fs.writeFileSync(path.join(clipDir, 'list.txt'), list.join('\n'));
  const band = VIDEO.subBand;
  const height = VIDEO.height + band;
  // libass sizes are in units of a 288-line screen whatever the real height.
  const unit = 288 / height;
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
  ffmpeg(['-ss', String(board.posterAt ?? Math.max(1, start * 0.4)), '-i', mp4, '-frames:v', '1', '-q:v', '3', poster]);
  const chapterText = chapters.map((c) => `${clock(c.at)}  ${c.title}`).join('\n');
  fs.writeFileSync(path.join(clipDir, 'chapters.txt'), `${chapterText}\n(total ${clock(start)})\n`);
  console.log(`[${board.slug}] ${clock(start)} → ${mp4}\n${chapterText}`);
  return { mp4, vtt, poster, cues: pieces.length, seconds: start };
}

/**
 * @param {object} board  storyboard with `scenes`
 * @param {{ scenes?: string[]|null, assembleOnly?: boolean }} opts
 */
export async function runSceneClip(board, opts = {}) {
  ensureDirs();
  const clipDir = path.join(WORK_DIR, board.workSlug ?? board.slug);
  fs.mkdirSync(clipDir, { recursive: true });
  if (!opts.assembleOnly) {
    const wanted = opts.scenes ? board.scenes.filter((s) => !s.card && opts.scenes.some((id) => s.id === id || s.id.startsWith(id))) : board.scenes.filter((s) => !s.card);
    if (!wanted.length) throw new Error(`no scene of ${board.slug} matches --scene=${opts.scenes}`);
    for (const scene of wanted) await recordScene(board, scene, clipDir);
  }
  if (DRY) return { slug: board.slug, mp4: '(chạy thử)', cues: 0, hasTts: true };
  const made = await assembleClip(board, { voices, ffmpeg, clock });
  if (!made) {
    console.log(`[${board.slug}] chưa đủ cảnh để ghép (còn thiếu cảnh chưa quay).`);
    return { slug: board.slug, mp4: '(chưa ghép)', cues: 0, hasTts: true };
  }
  return { slug: board.slug, mp4: made.mp4, vtt: made.vtt, cues: made.cues, hasTts: true };
}
