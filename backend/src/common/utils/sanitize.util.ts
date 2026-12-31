/** Elements a browser knows. A "<" before any other word is the person's own text: "<nguoi.nhan@example.com>". */
const ELEMENTS = new Set(
  (
    'a abbr address area article aside audio b base bdi bdo big blink blockquote body br button canvas caption center ' +
    'cite code col colgroup data datalist dd del details dfn dialog dir div dl dt em embed fieldset figcaption figure ' +
    'font footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html i iframe image img input ins isindex kbd ' +
    'keygen label legend li link main map mark marquee menu meta meter nav nobr noembed noframes noscript object ol ' +
    'optgroup option output p param picture plaintext portal pre progress q rp rt ruby s samp script search section ' +
    'select slot small source span strike strong style sub summary sup svg table tbody td template textarea tfoot th ' +
    'thead time title tr track tt u ul var video wbr xmp ' +
    'animate animatemotion animatetransform circle defs ellipse foreignobject g line math mi mo mn ms mtext path ' +
    'polygon polyline rect set text use'
  ).split(' '),
);
/** Elements that load or run something by themselves: any attribute makes them markup. */
const ACTIVE = new Set(
  'base embed form frame iframe image img link meta object portal script style svg math use'.split(
    ' ',
  ),
);
const BARE_ATTRIBUTES = new Set(
  (
    'allowfullscreen async autofocus autoplay checked controls defer disabled hidden inert loop multiple muted ' +
    'nomodule novalidate open playsinline readonly required reversed selected'
  ).split(' '),
);
const HAS_HANDLER = /[\s/"']on[a-z]+\s*=/i;
const TAG_START = /<(\/?)([a-z][a-z0-9:-]*)(?=[\s/>])/iy;
/** How far a quoted ">" is looked past before the next plain ">" is taken as the end of the tag. */
const QUOTED_REACH = 4_000;

/** The index of the ">" that ends the tag whose attributes start at `from`; -1 when nothing ends it. */
function endOfTag(text: string, from: number): number {
  let quote = '';
  for (let i = from; i < text.length && i < from + QUOTED_REACH; i++) {
    const char = text[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '>') return i;
  }
  return text.indexOf('>', from);
}

/** Whether what stands between the element's name and ">" is what a tag holds there, and not a sentence. */
function isMarkup(name: string, attributes: string): boolean {
  const known = ELEMENTS.has(name);
  if (HAS_HANDLER.test(` ${attributes}`)) return true;
  if (!known) return false;
  const bare = attributes.replace(/"[^"]*"|'[^']*'/g, '').trim();
  if (ACTIVE.has(name) && bare.includes('=')) return true;
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7f]/.test(bare)) return false;
  return (
    /[a-z-]\s*=/i.test(bare) ||
    bare
      .split(/[\s/]+/)
      .every((word) => !word || BARE_ATTRIBUTES.has(word.toLowerCase()))
  );
}

function withoutMarkup(text: string): string {
  const lower = text.toLowerCase();
  /** "a<b>c" compares three things; "<b>c</b>" is bold. One-letter elements count only when both ends are there. */
  const pairs = new Map<string, boolean>();
  const isPaired = (name: string): boolean => {
    let paired = pairs.get(name);
    if (paired === undefined) {
      paired =
        new RegExp(`<${name}[\\s/>]`).test(lower) &&
        new RegExp(`</${name}\\s*>`).test(lower);
      pairs.set(name, paired);
    }
    return paired;
  };
  const missing = new Set<string>();
  /** `indexOf` that does not search the rest of the text again for what is known not to be there. */
  const find = (what: string, from: number): number => {
    if (missing.has(what)) return -1;
    const at = lower.indexOf(what, from);
    if (at < 0) missing.add(what);
    return at;
  };

  let out = '';
  let from = 0;
  for (;;) {
    const at = text.indexOf('<', from);
    if (at < 0) return out + text.slice(from);
    out += text.slice(from, at);
    from = at + 1;

    if (lower.startsWith('<!--', at)) {
      const end = find('-->', at + 4);
      if (end >= 0) from = end + 3;
    } else if (lower.startsWith('<!doctype', at)) {
      const end = find('>', at);
      if (end >= 0) from = end + 1;
    } else {
      TAG_START.lastIndex = at;
      const start = TAG_START.exec(text);
      if (start) {
        const name = start[2].toLowerCase();
        const inside = TAG_START.lastIndex;
        const end = find('>', inside) < 0 ? -1 : endOfTag(text, inside);
        const attributes = text.slice(inside, end < 0 ? undefined : end);
        if (end < 0) {
          // Never closed: a browser would still read the attributes, up to the end of the text.
          if (HAS_HANDLER.test(` ${attributes.slice(0, QUOTED_REACH)}`))
            from = text.length;
        } else if (
          isMarkup(name, attributes) &&
          (name.length > 1 || attributes.trim() !== '' || isPaired(name))
        ) {
          from = end + 1;
          if (!start[1] && (name === 'script' || name === 'style')) {
            const closing = find(`</${name}`, from);
            const closed = closing < 0 ? -1 : find('>', closing);
            if (closed >= 0) from = closed + 1;
          }
        }
      }
    }
    if (from === at + 1) out += '<';
  }
}

/**
 * Bóc thẻ HTML khỏi chuỗi người dùng nhập.
 *
 * Only markup goes: tags a browser knows, comments, and anything carrying an event handler. Until 31/12/2026 everything
 * between a "<" and the next ">" went, so "vay <5 triệu, lãi >10%" was stored as "vay 10%", without a word, also in
 * reports nobody can correct (BH-9). This is a second line of defence: every place that shows the text escapes it
 * (React, docxtemplater, exceljs), so what is kept here is drawn as text.
 *
 * `null` và `undefined` mang HAI ý nghĩa khác hẳn nhau ở lớp DTO, không được gộp làm một:
 *   - `undefined` = lời gọi KHÔNG NHẮC TỚI ô này → lớp dịch vụ giữ nguyên giá trị cũ.
 *   - `null`      = cán bộ đã XOÁ TRẮNG ô này → lớp dịch vụ phải ghi NULL.
 *
 * Trước 26/08/2026 hàm này trả `undefined` cho cả hai. Vì lớp dịch vụ chỉ ghi những khoá
 * `!== undefined`, thao tác xoá bị nuốt ngay tại cổng vào: giao diện gửi đúng, máy chủ trả
 * thành công, mà cột vẫn giữ giá trị cũ. 30 trường của DTO Đơn thư đi qua đây.
 */
export function stripHtmlTags(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return value as any;
  // Taking one tag out can bring the halves of another together ("<scr<script></script>ipt>").
  let text = value;
  for (let round = 0; round < 50; round++) {
    const next = withoutMarkup(text);
    if (next === text) break;
    text = next;
  }
  return text.trim();
}
