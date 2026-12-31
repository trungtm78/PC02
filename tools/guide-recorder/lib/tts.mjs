/**
 * Sinh giọng đọc tiếng Việt (TTS) qua Microsoft Edge Neural (msedge-tts, miễn phí).
 * Trả về đường dẫn mp3 + duration (giây) cho mỗi câu narration.
 * Cần internet. Nếu lỗi → trả duration ước lượng theo độ dài chữ để pipeline không chặn.
 */
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { TTS, FFMPEG, WORK_DIR } from '../guide.config.mjs';

/** Đo duration (giây) của file audio bằng ffmpeg (parse stderr). */
export function probeDuration(file) {
  try {
    execFileSync(FFMPEG, ['-i', file], { stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (e) {
    const m = String(e.stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
    if (m) return +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]);
  }
  return null;
}

/** Ước lượng duration khi TTS lỗi (≈ 15 ký tự/giây tiếng Việt, tối thiểu 1.6s). */
function estimateDuration(text) {
  return Math.max(1.6, text.replace(/\s+/g, ' ').trim().length / 15);
}

/**
 * Sinh TTS cho danh sách câu.
 * @param {string[]} sentences
 * @param {string} outDir  thư mục ghi seg_000.mp3 ...
 * @returns {Promise<Array<{file:string|null, dur:number, tts:boolean}>>}
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tạo client Edge TTS mới đã cấu hình giọng/định dạng. */
async function newClient() {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(TTS.voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  return tts;
}

/**
 * Second way to the SAME Microsoft Edge neural voices: the Python package `edge-tts` (`python -m edge_tts`).
 * Used when msedge-tts is refused by the service (it answers 403 when the package's client token is out of date).
 * Returns the mp3 path, or null when Python or the package is not there or the call fails.
 */
function synthWithPython(text, segDir) {
  try {
    fs.mkdirSync(segDir, { recursive: true });
    const textFile = path.join(segDir, 'text.txt');
    const out = path.join(segDir, 'audio.mp3');
    fs.writeFileSync(textFile, text, 'utf-8');
    const signed = (v, unit) => (/^[+-]/.test(v) ? v : `+${v}`).replace(/%$/, unit === 'Hz' ? 'Hz' : '%');
    const args = ['-m', 'edge_tts', '--voice', TTS.voice, '--file', textFile, '--write-media', out];
    if (TTS.rate) args.push(`--rate=${signed(TTS.rate, '%')}`);
    if (TTS.pitch && !/^[+-]?0/.test(TTS.pitch)) args.push(`--pitch=${signed(TTS.pitch, 'Hz')}`);
    // A copy of the package kept beside the recorder wins over the one of the machine (an old one is refused, 403):
    //   python -m pip install --target tools/guide-recorder/.work/pydeps "edge-tts>=7.3.1"
    const own = process.env.GUIDE_EDGE_TTS_PATH || path.join(WORK_DIR, 'pydeps');
    const env = { ...process.env, PYTHONUTF8: '1' };
    if (fs.existsSync(own)) env.PYTHONPATH = [own, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
    execFileSync(process.env.GUIDE_PYTHON || 'python', args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60000, env });
    return fs.existsSync(out) && fs.statSync(out).size > 0 ? out : null;
  } catch (_e) {
    return null;
  }
}

export async function synthSentences(sentences, outDir, maxRetry = 3) {
  fs.mkdirSync(outDir, { recursive: true });
  let tts = null;
  try {
    tts = await newClient();
  } catch (e) {
    console.warn(`[tts] Không khởi tạo được Edge TTS qua msedge-tts (${e.message}) — thử qua python -m edge_tts.`);
    tts = null;
  }

  const opts = {};
  if (TTS.rate) opts.rate = TTS.rate;
  if (TTS.pitch) opts.pitch = TTS.pitch;

  const results = [];
  for (let i = 0; i < sentences.length; i++) {
    const text = sentences[i];
    // toFile() coi tham số là THƯ MỤC và ghi ra <dir>/audio.mp3 — phải tạo dir trước.
    if (!tts) {
      let viaPython = null;
      for (let attempt = 1; attempt <= maxRetry && !viaPython; attempt++) {
        viaPython = synthWithPython(text, path.join(outDir, `seg_${String(i).padStart(3, '0')}_py${attempt}`));
        if (!viaPython && attempt < maxRetry) await sleep(800 * attempt);
      }
      if (viaPython) results.push({ file: viaPython, dur: probeDuration(viaPython) ?? estimateDuration(text), tts: true });
      else {
        if (i === 0) console.warn('[tts] python -m edge_tts cũng không dùng được — dùng duration ước lượng, clip sẽ KHÔNG có tiếng.');
        results.push({ file: null, dur: estimateDuration(text), tts: false });
      }
      continue;
    }
    let ok = null;
    for (let attempt = 1; attempt <= maxRetry && !ok; attempt++) {
      const segDir = path.join(outDir, `seg_${String(i).padStart(3, '0')}_a${attempt}`);
      try {
        fs.mkdirSync(segDir, { recursive: true });
        const { audioFilePath } = await tts.toFile(segDir, text, opts);
        const dur = probeDuration(audioFilePath) ?? estimateDuration(text);
        ok = { file: audioFilePath, dur, tts: true };
      } catch (e) {
        // Edge TTS hay rớt stream giữa chừng — tạo lại client + backoff rồi thử lại.
        if (attempt < maxRetry) {
          await sleep(600 * attempt);
          try { tts = await newClient(); } catch (_e) {}
        } else {
          console.warn(`[tts] Câu ${i} lỗi TTS sau ${maxRetry} lần (${e.message}) — bỏ tiếng câu này.`);
        }
      }
    }
    results.push(ok || { file: null, dur: estimateDuration(text), tts: false });
  }
  return results;
}
