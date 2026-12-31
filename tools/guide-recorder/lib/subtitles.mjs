/**
 * Sinh phụ đề SRT (để burn-in) và VTT (track rời cho <video>) từ danh sách cue.
 * Mỗi cue = { text, offset (giây bắt đầu), dur (giây) }.
 * Timing lấy từ offset thực tế đã ghi khi quay → khớp tuyệt đối với video + audio.
 */
import fs from 'fs';

function fmt(t, sep) {
  if (t < 0) t = 0;
  // Rounded to the millisecond FIRST: rounding the fraction alone could give "…:19.1000" for 19.9996 s.
  t = Math.round(t * 1000) / 1000;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const ms = Math.round((t - Math.floor(t)) * 1000);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(h)}:${p2(m)}:${p2(s)}${sep}${String(ms).padStart(3, '0')}`;
}

/** Chia câu dài thành 2 dòng ~42 ký tự cho dễ đọc. */
function wrap(text, max = 42, maxLines = 3) {
  const words = text.trim().split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) {
      lines.push(cur.trim());
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur) lines.push(cur.trim());
  return lines.slice(0, 3).join('\n');
}

/**
 * Cuts one cue into several so that no text is dropped: `wrap` keeps only `maxLines` lines, and a narration longer
 * than that used to lose its end. Pieces break at the end of a sentence or at a comma when they can, and share the
 * cue's time in proportion to their length.
 */
export function splitCue(cue, max = 42, maxLines = 3) {
  const room = max * maxLines - 6;
  const words = cue.text.trim().split(/\s+/);
  const pieces = [];
  let cur = [];
  const length = (list) => list.join(' ').length;
  for (const w of words) {
    if (cur.length && length([...cur, w]) > room) {
      // Prefer to end the piece at the last punctuation mark, when that keeps at least half of it.
      let cut = cur.length;
      for (let i = cur.length - 1; i >= 0; i--) {
        if (/[.,;:!?]$/.test(cur[i]) && length(cur.slice(0, i + 1)) >= room / 2) { cut = i + 1; break; }
      }
      pieces.push(cur.slice(0, cut).join(' '));
      cur = [...cur.slice(cut), w];
    } else cur.push(w);
  }
  if (cur.length) pieces.push(cur.join(' '));
  const total = pieces.reduce((n, p) => n + p.length, 0) || 1;
  let at = cue.offset;
  return pieces.map((text) => {
    const dur = (cue.dur * text.length) / total;
    const piece = { text, offset: at, dur };
    at += dur;
    return piece;
  });
}

export function buildSrt(cues, file, max = 42, maxLines = 3) {
  const body = cues
    .map((c, i) => `${i + 1}\n${fmt(c.offset, ',')} --> ${fmt(c.offset + c.dur, ',')}\n${wrap(c.text, max, maxLines)}\n`)
    .join('\n');
  fs.writeFileSync(file, body, 'utf-8');
  return file;
}

export function buildVtt(cues, file, max = 42, maxLines = 3) {
  const body =
    'WEBVTT\n\n' +
    cues
      .map((c, i) => `${i + 1}\n${fmt(c.offset, '.')} --> ${fmt(c.offset + c.dur, '.')}\n${wrap(c.text, max, maxLines)}\n`)
      .join('\n');
  fs.writeFileSync(file, body, 'utf-8');
  return file;
}
