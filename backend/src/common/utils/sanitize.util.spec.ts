import PizZip from 'pizzip';
import { DocxRenderer } from '../../document-templates/renderers/docx.renderer';
import { stripHtmlTags } from './sanitize.util';

describe('stripHtmlTags', () => {
  it('strips entire <script> block including its content', () => {
    expect(stripHtmlTags('<script>alert(1)</script>')).toBe('');
  });

  it('strips <img> onerror XSS payload', () => {
    expect(stripHtmlTags('<img src=x onerror=alert(1)>')).toBe('');
  });

  it('strips <iframe> tag', () => {
    expect(stripHtmlTags('<iframe src="evil.com"></iframe>')).toBe('');
  });

  it('preserves normal Vietnamese text', () => {
    expect(stripHtmlTags('Nguyễn Văn An')).toBe('Nguyễn Văn An');
  });

  it('trims surrounding whitespace', () => {
    expect(stripHtmlTags('  hello  ')).toBe('hello');
  });

  /**
   * MỐC ĐÚNG ĐÃ ĐỔI 26/08/2026 — `null` và `undefined` mang HAI ý nghĩa khác hẳn nhau ở lớp
   * DTO, không được gộp làm một:
   *   - `undefined` = lời gọi KHÔNG NHẮC TỚI ô này → lớp dịch vụ giữ nguyên giá trị cũ.
   *   - `null`      = cán bộ đã XOÁ TRẮNG ô này    → lớp dịch vụ phải ghi NULL.
   *
   * Ca kiểm cũ chốt `null → undefined`, tức chốt đúng cái hợp đồng khiến thao tác xoá bị nuốt
   * ngay tại cổng vào: giao diện gửi đúng, máy chủ trả thành công, cột vẫn giữ giá trị cũ.
   * 30 trường của DTO Đơn thư đi qua hàm này.
   */
  it('giữ nguyên null, chỉ undefined mới ra undefined', () => {
    expect(stripHtmlTags(null)).toBeNull();
    expect(stripHtmlTags(undefined)).toBeUndefined();
  });

  it('returns non-string values as-is', () => {
    expect(stripHtmlTags(123 as any)).toBe(123);
  });

  /** BH-9: only what a browser would run or draw as markup is taken out; a "<" a person writes is text. */
  it.each([
    'vay <5 triệu, lãi >10%',
    'a<b và c>d',
    'a<b>c',
    'giá < 5 > 3',
    'tuổi <18 hoặc >60, <= 3 lần',
    'gửi tới <nguoi.nhan@example.com>',
    'đối tượng <Nguyễn Văn A> khai',
    '<chưa rõ> địa chỉ',
    'nếu x <a đồng thì y> z',
    'A <-> B, mũi tên <-- và -->',
    'dòng 1 <2\ndòng 2 >1',
    'R&D "ngoặc" \'đơn\' &lt;b&gt;',
  ])('keeps what a person writes, exactly: %s', (text) => {
    expect(stripHtmlTags(text)).toBe(text);
  });

  it.each([
    ['<SCRIPT SRC=http://evil/x.js></SCRIPT>', ''],
    ['<scr<script>x</script>ipt>alert(1)</script>', 'alert(1)'],
    ['trước<script>alert(1)', 'trướcalert(1)'],
    ['<style>body{display:none}</style>nội dung', 'nội dung'],
    ['<svg/onload=alert(1)>', ''],
    ['<svg><animate onbegin=alert(1) attributeName=x></svg>', ''],
    ['<x onclick=alert(1)>bấm</x>', 'bấm</x>'],
    ['<img alt=">" src=x onerror=alert(1)>', ''],
    ['<img src=x onerror=alert(1) ', ''],
    ['<img src=x <y onerror=alert(1)>', ''],
    ['<a href="javascript:alert(1)">xem</a>', 'xem'],
    ['<iframe srcdoc="<b>x</b>"></iframe>', ''],
    ['<p>Đoạn <b>đậm</b><br/>mới</p>', 'Đoạn đậmmới'],
    ['a<!-- ẩn -->b', 'ab'],
  ])('takes markup out: %s', (text, left) => {
    expect(stripHtmlTags(text)).toBe(left);
  });

  it('gives the same text when it is applied again (a result is compared with the stored one that way)', () => {
    for (const text of ['vay <5 triệu, lãi >10%', '<b>x</b> <5', '<<b>b>x</b>'])
      expect(stripHtmlTags(stripHtmlTags(text))).toBe(stripHtmlTags(text));
  });

  it('stays quick on a long hostile text', () => {
    const started = Date.now();
    for (const piece of ['<a ', '<a "', '<a x=', '<script', '<!--', '<b>'])
      stripHtmlTags(piece.repeat(20_000));
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  /** What lets the text keep its "<": a printed document escapes it, in both ways of breaking lines. */
  it.each(['mem', 'doan-he-cu'] as const)(
    'a printed document holds the kept text as text (%s)',
    (kieuXuongDong) => {
      const zip = new PizZip();
      zip.file(
        '[Content_Types].xml',
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      );
      zip.file(
        'word/document.xml',
        '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{ketQua}</w:t></w:r></w:p></w:body></w:document>',
      );
      const kept = stripHtmlTags('vay <5 triệu & lãi >10% <w:br/>') as string;
      const printed = new DocxRenderer().render({
        buffer: zip.generate({ type: 'nodebuffer' }),
        data: { ketQua: kept },
        delimiters: { start: '{', end: '}' },
        kieuXuongDong,
      } as never);
      const xml = new PizZip(printed).file('word/document.xml')!.asText();
      expect(xml).toContain('vay &lt;5 triệu &amp; lãi &gt;10% &lt;w:br/&gt;');
    },
  );
});
