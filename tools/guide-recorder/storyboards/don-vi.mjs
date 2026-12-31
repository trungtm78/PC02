/**
 * The clips of the guide for the 17 units of PC02 (Đội 2-6, Cơ sở 1-2, Tổ công tác Số 1-10), with Tổ công tác Số 1 as
 * the example. Recorded on the LOCAL database pc02_guide_dvx with invented data (don-vi/seed.cjs, don-vi/README.md).
 * One action per sentence. The narration names buttons, not places on the screen, so that a clip outlives small changes.
 */
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { click, type, choose, frame, open, glide, bring } from '../lib/stage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const hold = (page, ms = 1500) => page.waitForTimeout(ms);
const UNIT_USER = 'tct1.canbo';
const TEMPORARY = 'TamThoi@2026';

async function sql(text, values) {
  const backend = process.env.GUIDE_BACKEND || path.join(here, '../../../backend');
  const require = createRequire(import.meta.url);
  const url = new URL(process.env.DATABASE_URL);
  if (url.hostname !== '127.0.0.1' || url.pathname !== '/pc02_guide_dvx') throw new Error('only the local database pc02_guide_dvx');
  const pg = new (require(path.join(backend, 'node_modules/pg')).Client)({ connectionString: url.toString() });
  await pg.connect();
  try { return (await pg.query(text, values)).rows; } finally { await pg.end(); }
}
const hashOf = (text) => createRequire(import.meta.url)(path.join(process.env.GUIDE_BACKEND || path.join(here, '../../../backend'), 'node_modules/bcrypt')).hash(text, 10);

const overview = (title, lines, extra = []) => ({
  id: '00-mo-dau', card: { kicker: 'Hướng dẫn cho đơn vị', title, lines },
  say: [`${title}.`, ...extra],
});
const recap = (lines, say) => ({ id: '99-tom-tat', card: { kicker: 'Cần nhớ', title: 'Tóm tắt', lines }, say });
const board = (slug, title, scenes) => ({ slug, title, scenes, chapterCards: false, crf: 27, posterAt: 1.5 });

async function pick(page, id, search, optionText = search) {
  await click(page, `${id}-trigger`, { after: 350, pause: 350 });
  const box = page.getByTestId(`${id}-search`);
  if (await box.count()) { await box.pressSequentially(search, { delay: 45 }); await page.waitForTimeout(800); }
  await click(page, page.locator(`[data-testid^="${id}-option-"]`).filter({ hasText: optionText }), { after: 350, pause: 350 });
}
/** The groups the units do not use are closed, so the menu shows what the sentence is about. */
async function tidyMenu(page) {
  if (await page.getByTestId('sidebar-item-cases-list').isVisible().catch(() => false)) await page.getByTestId('sidebar-item-cases').click();
  await page.waitForTimeout(300);
}
const start = (url, ready) => async (page) => { await open(page, url, ready); await tidyMenu(page); await page.waitForTimeout(1200); };
const rowOf = (page, text) => page.locator('tbody tr').filter({ hasText: text }).first();
const inRow = (page, text, prefix) => rowOf(page, text).locator(`[data-testid^="${prefix}"]`);
async function openFromMenu(page, group, item) {
  if (!(await page.getByTestId(`sidebar-item-${item}`).isVisible().catch(() => false))) await click(page, `sidebar-item-${group}`, { after: 500 });
  await click(page, `sidebar-item-${item}`, { after: 1300 });
}
/** Types today's date into a date box, day first, the way a person does. */
async function typeToday(page, id) {
  const box = await glide(page, id);
  await page.waitForTimeout(700);
  await box.click({ position: { x: 22, y: 18 } });
  const now = new Date(Date.now() + 7 * 3600000).toISOString();
  await page.keyboard.type(now.slice(8, 10) + now.slice(5, 7) + now.slice(0, 4), { delay: 160 });
  await page.waitForTimeout(500);
}
async function search(page, text) {
  const box = page.locator('input[placeholder*="Tìm trong mọi cột"]').first();
  await type(page, box, text, { delay: 60, clear: false });
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
}

// ── 1. sign in ──────────────────────────────────────────────────────────────────────────────────────────────────
export const dv1 = board('dv1-dang-nhap', 'Đăng nhập và đổi mật khẩu', [
  overview('Đăng nhập và đổi mật khẩu', ['Mở địa chỉ http://171.244.40.245/', 'Đăng nhập bằng tài khoản của đơn vị', 'Đổi mật khẩu ở lần đầu'],
    ['Mỗi đơn vị có bốn tài khoản, quyền như nhau. Ví dụ trong clip là Tổ công tác Số 1.']),
  {
    id: '01-dang-nhap', title: 'Đăng nhập lần đầu',
    async prepare(page) {
      await sql(`UPDATE users SET "passwordHash"=$1, "mustChangePassword"=true, "failedLoginAttempts"=0, "lockedUntil"=NULL WHERE username=$2`, [await hashOf(TEMPORARY), UNIT_USER]);
      await open(page, '/login', page.locator('#username'));
    },
    steps: [
      { say: 'Mở trình duyệt, vào địa chỉ của phần mềm. Màn hình đăng nhập hiện ra.', during: (page) => hold(page, 1500) },
      { say: 'Gõ tên đăng nhập của đơn vị mình.', during: (page) => type(page, page.locator('#username'), UNIT_USER, { delay: 110 }) },
      { say: 'Gõ mật khẩu được cấp, rồi bấm Đăng nhập.', async during(page) {
        await type(page, page.locator('#password'), TEMPORARY, { delay: 60 });
        await click(page, page.getByRole('button', { name: 'Đăng nhập' }), { after: 1200 });
      } },
      { say: 'Lần đầu, phần mềm yêu cầu đặt mật khẩu mới.', during: (page) => hold(page, 1500) },
      { say: 'Gõ mật khẩu mới. Các điều kiện bên dưới phải chuyển hết sang màu xanh.', during: (page, ctx) => type(page, page.locator('#new-password'), ctx.password(), { delay: 120 }) },
      { say: 'Gõ lại mật khẩu mới một lần nữa.', during: (page, ctx) => type(page, page.locator('#confirm-password'), ctx.password(), { delay: 90 }) },
      { say: 'Bấm nút đổi mật khẩu. Phần mềm tự vào trang chính.', async during(page) {
        await click(page, page.locator('button[type="submit"]'), { after: 2500 });
        await page.getByTestId('main-sidebar').waitFor(); await hold(page, 800);
      } },
      { say: 'Tên đơn vị hiện ở góc trên bên phải. Hãy nhìn để chắc là đúng tài khoản của mình.', during: (page) => frame(page, page.getByTestId('main-header').getByText('Tổng hợp Tổ công tác Số 1').first(), 2600) },
    ],
  },
  {
    id: '02-menu', title: 'Các mục cần dùng', account: UNIT_USER, prepare: start('/dashboard', 'sidebar-nav'),
    steps: [
      { say: 'Bên trái là danh mục. Đơn vị chỉ cần bốn mục: Quản lý vụ án, Vụ việc, Đơn thư, và Hồ sơ phân công phường xã.', async during(page) {
        for (const id of ['cases', 'incidents', 'petitions', 'ward-assignments']) await frame(page, `sidebar-item-${id}`, 1300);
      } },
      { say: 'Bấm vào Đơn thư, rồi bấm Danh sách đơn thư để vào làm việc.', during: (page) => openFromMenu(page, 'petitions', 'petitions-list') },
      { say: 'Làm xong, bấm vào tên đơn vị, rồi bấm Đăng xuất.', async during(page) {
        await click(page, page.getByTestId('main-header').getByText('Tổng hợp Tổ công tác Số 1').first(), { after: 700 });
        await frame(page, page.getByText('Đăng xuất', { exact: true }).first(), 1500);
      } },
    ],
  },
  recap(['Đổi mật khẩu ngay lần đầu', 'Không cho người ngoài đơn vị biết mật khẩu', 'Làm xong thì Đăng xuất'],
    ['Cần nhớ: đổi mật khẩu ngay lần đầu, giữ kín mật khẩu, và đăng xuất khi làm xong.']),
]);

// ── 2. find and read ────────────────────────────────────────────────────────────────────────────────────────────
export const dv2 = board('dv2-tim-va-doc-don', 'Tìm và đọc đơn thư giao cho đơn vị', [
  overview('Tìm và đọc đơn thư giao cho đơn vị', ['Mở danh sách đơn thư', 'Tìm một đơn', 'Mở đơn để đọc']),
  {
    id: '01-tim', title: 'Tìm và đọc', account: UNIT_USER, prepare: start('/dashboard', 'sidebar-nav'),
    steps: [
      { say: 'Bấm Đơn thư, rồi bấm Danh sách đơn thư.', during: (page) => openFromMenu(page, 'petitions', 'petitions-list') },
      { say: 'Ở đây có các đơn được giao cho đơn vị mình, và các đơn do đơn vị mình tự nhập. Đơn của đơn vị khác không hiện.', async during(page) {
        await page.getByText('Gọn', { exact: true }).first().click(); await hold(page, 600);
        await page.mouse.move(850, 600); await page.mouse.wheel(0, 700); await hold(page, 3500);
      } },
      { say: 'Muốn tìm một đơn, gõ tên người gửi vào ô tìm kiếm, rồi nhấn phím Enter. Gõ không dấu cũng được.', during: (page) => search(page, 'nguyen van mau') },
      { say: 'Danh sách chỉ còn đơn cần tìm. Bấm hình con mắt để mở đơn.', during: (page) => click(page, inRow(page, 'Nguyễn Văn Mẫu', 'btn-view'), { after: 1800, pause: 1500 }) },
      { say: 'Dòng này cho biết đơn được giao cho đơn vị. Đơn vị đọc được mọi thông tin, nhưng chỉ nhập được kết quả xử lý.', during: (page) => frame(page, 'bang-chi-xem', 4500) },
      { say: 'Kéo xuống để đọc người gửi, địa chỉ và nội dung đơn.', async during(page) {
        await bring(page, 'field-senderName'); await hold(page, 1200); await frame(page, 'field-detailContent', 2500);
      } },
      { say: 'Đọc xong, bấm mũi tên quay lại để về danh sách.', during: (page) => click(page, 'btn-back', { after: 1500 }) },
    ],
  },
  recap(['Gõ tên người gửi, nhấn Enter', 'Bấm hình con mắt để đọc', 'Không thấy đơn: hỏi Đội 1 xem đã giao cho đơn vị chưa'],
    ['Nếu không thấy đơn, trước hết hãy bỏ chữ trong ô tìm kiếm. Vẫn không thấy thì hỏi Đội 1 xem đơn đã giao cho đơn vị mình chưa.']),
]);

// ── 3. report a result ──────────────────────────────────────────────────────────────────────────────────────────
export const dv3 = board('dv3-nhap-ket-qua', 'Nhập kết quả xử lý, xem lịch sử, đính chính', [
  overview('Nhập kết quả xử lý, xem lịch sử, đính chính', ['Nhập và lưu kết quả', 'Đính chính khi nhập sai', 'Gửi kèm tệp']),
  {
    id: '01-nhap', title: 'Nhập kết quả', account: UNIT_USER,
    async prepare(page) { await start('/petitions', 'o-tim-kiem-the')(page); await page.getByText('Gọn', { exact: true }).first().click(); await inRow(page, 'Nguyễn Văn Mẫu', 'btn-view').click(); await page.getByTestId('btn-nhap-ket-qua').waitFor(); await page.waitForTimeout(1200); },
    steps: [
      { say: 'Mở đơn cần báo cáo, rồi bấm Nhập kết quả.', during: (page) => click(page, 'btn-nhap-ket-qua', { after: 1200, pause: 1500 }) },
      { say: 'Gõ kết quả của lần này vào ô.', during: (page) => type(page, 'o-ket-qua-xu-ly', 'Đã mời ông Nguyễn Văn Mẫu đến làm việc ngày 30/12/2026, thu 02 ảnh chụp tin nhắn.', { delay: 45 }) },
      { say: 'Đọc lại cho kỹ, vì đã lưu thì không sửa và không xoá được. Đúng rồi thì bấm Lưu kết quả.', async during(page) { await glide(page, 'o-ket-qua-xu-ly'); await hold(page, 3200); await click(page, 'btn-luu-ket-qua', { after: 1200 }); } },
      { say: 'Kết quả đã nằm trong Lịch sử báo cáo, có ngày giờ và tên đơn vị nhập.', during: (page) => frame(page, 'result-history', 3500) },
      { say: 'Giả sử vừa nhập sai: có ba ảnh chứ không phải hai. Ta nhập thêm một lần để đính chính.', during: (page) => type(page, 'o-ket-qua-xu-ly', 'Đính chính lần báo cáo trước: thu 03 ảnh chụp tin nhắn, không phải 02.', { delay: 55 }) },
      { say: 'Bấm Lưu kết quả. Lần mới nhất nằm trên cùng, lần trước vẫn còn.', async during(page) { await click(page, 'btn-luu-ket-qua', { after: 1200 }); await frame(page, 'result-history', 3000); } },
    ],
  },
  {
    id: '02-tep', title: 'Gửi kèm tệp', sameChapter: true, account: UNIT_USER,
    async prepare(page) { await start('/petitions', 'o-tim-kiem-the')(page); await inRow(page, 'Nguyễn Văn Mẫu', 'btn-view').click(); await page.getByTestId('btn-nhap-ket-qua').click(); await page.getByTestId('btn-mo-tai-len').waitFor(); await page.waitForTimeout(1200); },
    steps: [
      { say: 'Có văn bản hoặc hình ảnh thì gửi kèm ở phần Tệp nhận từ đơn vị xử lý. Bấm Tải lên tài liệu.', during: (page) => click(page, 'btn-mo-tai-len', { after: 900, pause: 2200 }) },
      { say: 'Gõ tên tệp cho dễ nhớ, rồi chọn tệp trên máy.', async during(page) {
        await type(page, page.locator('[role=dialog] input[placeholder^="VD: Biên bản"]'), 'Biên bản làm việc 30/12/2026', { delay: 45 });
        const input = page.locator('[role=dialog] input[type=file]').first();
        await bring(page, 'btn-tai-len');
        await input.setInputFiles(process.env.GUIDE_SAMPLE_FILE);
        await hold(page, 1200);
      } },
      { say: 'Bấm Tải lên. Nhớ bấm nút này: bấm Lưu kết quả thì chỉ lưu chữ, không gửi tệp.', async during(page) { await click(page, 'btn-tai-len', { after: 1800, pause: 1800 }); await hold(page, 1500); } },
      { say: 'Tệp đã có trong danh sách. Bấm Đóng để trở về.', async during(page) { await hold(page, 1500); await click(page, 'btn-dong-ket-qua', { after: 1200 }); } },
    ],
  },
  recap(['Báo cáo bao nhiêu lần cũng được', 'Đã lưu thì không sửa, không xoá', 'Nhập sai: nhập thêm một lần để đính chính'],
    ['Cần nhớ: báo cáo bao nhiêu lần cũng được. Đã lưu thì không sửa, không xoá. Nhập sai thì nhập thêm một lần để đính chính.']),
]);

// ── 4. a petition of our own ────────────────────────────────────────────────────────────────────────────────────
export const dv4 = board('dv4-don-cua-don-vi', 'Nhập đơn thư do đơn vị tiếp nhận', [
  overview('Nhập đơn thư do đơn vị tiếp nhận', ['Nhập đơn mới', 'Sửa đơn đã nhập'], ['Riêng Tổ công tác Số 10 không nhập đơn, chỉ báo cáo kết quả.']),
  {
    id: '01-nhap-don', title: 'Nhập đơn mới', account: UNIT_USER,
    async prepare(page) { await start('/petitions', 'o-tim-kiem-the')(page); },
    steps: [
      { say: 'Ở danh sách đơn thư, bấm Tạo mới.', during: (page) => click(page, page.getByTestId('list-page-shell-header-actions').getByText('Tạo mới'), { after: 1800, pause: 1200 }) },
      { say: 'Ngày tiếp nhận đã điền sẵn là hôm nay. Sửa lại nếu cần.', during: (page) => frame(page, 'field-receivedDate', 2400) },
      { say: 'Gõ họ tên người gửi, số điện thoại và địa chỉ.', async during(page) {
        await type(page, 'field-senderName', 'Bùi Thị Ví Dụ', { delay: 50 }); await type(page, 'field-senderPhone', '0900000001', { delay: 40 }); await type(page, 'field-senderAddress', 'Số 50 đường Ví Dụ', { delay: 45 });
      } },
      { say: 'Ở ô Tội danh chính, gõ vài chữ để tìm, rồi bấm vào dòng đúng.', during: (page) => pick(page, 'field-crimeChinhId', 'trộm cắp') },
      { say: 'Gõ tóm tắt nội dung đơn.', during: (page) => type(page, 'field-detailContent', 'Mất xe đạp để trong sân nhà.', { delay: 50 }) },
      { say: 'Bấm Lưu đơn thư. Nếu còn thiếu ô nào, phần mềm báo chữ đỏ và đưa đến đúng ô đó.', during: (page) => click(page, 'btn-save-top-main', { after: 2200, pause: 1800 }) },
      { say: 'Đơn vừa nhập đã có trong danh sách.', async during(page) { await rowOf(page, 'Bùi Thị Ví Dụ').waitFor(); await frame(page, rowOf(page, 'Bùi Thị Ví Dụ'), 2200); } },
    ],
  },
  {
    id: '02-sua-don', title: 'Sửa đơn', sameChapter: true, account: UNIT_USER,
    prepare: start('/petitions', 'o-tim-kiem-the'),
    steps: [
      { say: 'Muốn sửa, bấm hình cây bút ở dòng của đơn. Chỉ đơn do đơn vị mình nhập mới có cây bút này.', during: (page) => click(page, inRow(page, 'Bùi Thị Ví Dụ', 'btn-edit'), { after: 1800, pause: 2800 }) },
      { say: 'Sửa lại nội dung.', during: (page) => type(page, 'field-detailContent', 'Mất xe đạp để trong sân nhà vào buổi trưa.', { delay: 45 }) },
      { say: 'Bấm Cập nhật để lưu.', during: (page) => click(page, 'btn-save-top-main', { after: 2200, pause: 900 }) },
      { say: 'Hình thùng rác bên cạnh là để xoá đơn nhập nhầm. Phần mềm sẽ hỏi lại trước khi xoá.', during: (page) => frame(page, inRow(page, 'Bùi Thị Ví Dụ', 'btn-delete'), 3200) },
    ],
  },
  recap(['Bấm Tạo mới để nhập đơn', 'Hình cây bút để sửa, thùng rác để xoá', 'Chỉ sửa, xoá được đơn do đơn vị mình nhập'],
    ['Cần nhớ: đơn vị chỉ sửa và xoá được đơn do chính đơn vị mình nhập.']),
]);

// ── 5. incidents and cases ──────────────────────────────────────────────────────────────────────────────────────
export const dv5 = board('dv5-vu-viec-vu-an', 'Vụ việc và Vụ án của đơn vị', [
  overview('Vụ việc và Vụ án của đơn vị', ['Nhập một vụ việc', 'Mở vụ việc để sửa', 'Nhập một vụ án']),
  {
    id: '01-vu-viec', title: 'Nhập vụ việc', account: UNIT_USER, prepare: start('/dashboard', 'sidebar-nav'),
    steps: [
      { say: 'Bấm Vụ việc, rồi bấm Danh sách vụ việc.', during: (page) => openFromMenu(page, 'incidents', 'incidents-list') },
      { say: 'Bấm Tạo mới.', during: (page) => click(page, page.getByTestId('list-page-shell-header-actions').getByText('Tạo mới'), { after: 1800 }) },
      { say: 'Gõ tên người trình báo và số điện thoại.', async during(page) { await type(page, 'field-benVu', 'Đặng Văn Ví Dụ', { delay: 50 }); await type(page, 'field-sdtNguoiToGiac', '0900000002', { delay: 40 }); } },
      { say: 'Gõ tóm tắt nội dung. Ô này bắt buộc.', during: (page) => type(page, 'field-description', 'Mất xe đạp điện tại bãi giữ xe chung cư.', { delay: 45 }) },
      { say: 'Các ô khác biết đến đâu điền đến đó. Xong thì bấm Lưu vụ việc.', during: (page) => click(page, 'btn-save-top', { after: 2200, pause: 1800 }) },
      { say: 'Vụ việc đã có trong danh sách. Bấm hình cây bút để mở ra sửa.', during: (page) => click(page, inRow(page, 'Đặng Văn Ví Dụ', 'btn-edit'), { after: 1800, pause: 2000 }) },
      { say: 'Sửa hoặc điền thêm, ví dụ nơi xảy ra, rồi bấm Cập nhật.', async during(page) { await type(page, 'field-diaChiXayRa', 'Bãi giữ xe chung cư Ví Dụ', { delay: 45 }); await click(page, 'btn-save-top', { after: 1800 }); } },
    ],
  },
  {
    id: '02-vu-an', title: 'Nhập vụ án', sameChapter: true, account: UNIT_USER, prepare: start('/vu-viec', 'o-tim-kiem-the'),
    steps: [
      { say: 'Vụ án làm tương tự. Bấm Quản lý vụ án, rồi bấm Khởi tố vụ án mới.', during: (page) => openFromMenu(page, 'cases', 'cases-new') },
      { say: 'Chọn Nguồn vụ án trước. Ví dụ: cơ quan điều tra phát hiện trực tiếp.', async during(page) { await choose(page, 'select-case-provenance', { label: 'CQĐT phát hiện trực tiếp' }); await hold(page, 800); } },
      { say: 'Gõ tiêu đề hồ sơ.', during: (page) => type(page, 'input-case-title', 'Vụ trộm xe máy tại đường Ví Dụ', { delay: 50 }) },
      { say: 'Điền ngày đề xuất, vì ô này đang để trống.', during: (page) => typeToday(page, 'field-ngayDeXuat') },
      { say: 'Gõ tên người bị hại và tóm tắt nội dung.', async during(page) { await type(page, 'field-tenCungCap', 'Hồ Thị Ví Dụ', { delay: 50 }); await type(page, 'field-description', 'Mất xe máy để trước cửa nhà.', { delay: 45 }); } },
      { say: 'Bấm Lưu hồ sơ. Xem lại thông tin, rồi bấm Xác nhận lưu.', async during(page) { await click(page, 'btn-save', { after: 1500, pause: 600 }); await click(page, page.getByRole('button', { name: 'Xác nhận lưu' }), { after: 2000, pause: 900 }); } },
      { say: 'Mở Danh sách vụ án để xem các vụ án của đơn vị, và bấm hình cây bút khi cần sửa.', async during(page) { await openFromMenu(page, 'cases', 'cases-list'); await rowOf(page, 'Hồ Thị Ví Dụ').waitFor(); await frame(page, rowOf(page, 'Hồ Thị Ví Dụ'), 2500); } },
    ],
  },
  recap(['Đơn vị xem, nhập và sửa hồ sơ của mình', 'Không xoá được Vụ việc, Vụ án', 'Nhập nhầm thì sửa lại, hoặc báo quản trị viên'],
    ['Cần nhớ: đơn vị xem, nhập và sửa được vụ việc, vụ án của mình, nhưng không xoá được. Cần xoá thì báo người quản trị.']),
]);

// ── 6. ward requests ────────────────────────────────────────────────────────────────────────────────────────────
export const dv6 = board('dv6-ho-so-phan-cong', 'Hồ sơ phân công Công an cấp phường, xã', [
  overview('Hồ sơ phân công Công an cấp phường, xã', ['Nhập hồ sơ cho một phường, xã', 'Lưu nháp, sửa nháp', 'Trình duyệt'],
    ['Dùng khi đơn vị nhập thay cho phường, xã, để xin phân công điều tra viên.']),
  {
    id: '01-nhap', title: 'Nhập hồ sơ', account: UNIT_USER, prepare: start('/dashboard', 'sidebar-nav'),
    steps: [
      { say: 'Bấm Hồ sơ phân công phường xã, rồi bấm Tạo mới.', during: (page) => openFromMenu(page, 'ward-assignments', 'ward-assignments-new') },
      { say: 'Ở ô Đơn vị, gõ tên phường hoặc xã, rồi bấm vào dòng đúng.', during: (page) => pick(page, 'ward-unit', 'hoa mai', 'Hoa Mai') },
      { say: 'Chọn tội danh.', during: (page) => pick(page, 'ward-crime', 'trộm cắp') },
      { say: 'Gõ trích yếu, tức là một dòng tóm tắt, rồi gõ nội dung.', async during(page) {
        await type(page, 'ward-summary', 'Trộm xe máy trước cửa nhà', { delay: 40 }); await type(page, 'ward-content', 'Khoảng 20 giờ, người dân trình báo mất xe máy để trước cửa nhà.', { delay: 35 });
      } },
      { say: 'Gõ nơi xảy ra. Chưa biết đối tượng thì đánh dấu vào ô Chưa xác định đối tượng.', async during(page) { await type(page, 'ward-place', 'Đường Ví Dụ', { delay: 50 }); await click(page, 'ward-subjects-unknown', { after: 500 }); } },
      { say: 'Chọn điều tra viên đề xuất.', during: (page) => pick(page, 'ward-proposed-investigator', 'Nguyễn', 'Nguyễn Văn Điều Tra') },
      { say: 'Gõ tên và số điện thoại của người đang nhập hồ sơ.', async during(page) { await type(page, 'ward-entry-officer', 'Trần Văn Ví Dụ', { delay: 45 }); await type(page, 'ward-entry-phone', '0900000003', { delay: 40 }); } },
      { say: 'Phần Liên hệ của phường, xã: gõ tên và số điện thoại của trưởng hoặc phó Công an phường.', async during(page) {
        const box = page.getByTestId('ward-contacts').locator('input');
        await type(page, box.nth(0), 'Lê Văn Minh Hoạ', { delay: 45 }); await type(page, box.nth(1), '0900000004', { delay: 40 });
      } },
      { say: 'Chưa xong thì bấm Lưu hồ sơ. Hồ sơ được giữ ở dạng nháp.', during: (page) => click(page, page.getByTestId('ward-save-draft').first(), { after: 1800, pause: 1500 }) },
    ],
  },
  {
    id: '02-trinh', title: 'Trình duyệt', sameChapter: true, account: UNIT_USER, prepare: start('/ho-so-phan-cong', 'ward-assignment-list-page'),
    steps: [
      { say: 'Bản nháp nằm trong danh sách. Bấm hình cây bút để sửa tiếp, hoặc hình thùng rác để xoá.', async during(page) { await frame(page, rowOf(page, 'Trộm xe máy'), 2600); await click(page, rowOf(page, 'Trộm xe máy').locator('[data-testid^="btn-edit"], [title="Chỉnh sửa"], [aria-label*="Chỉnh sửa"]').first(), { after: 1500 }); } },
      { say: 'Kiểm tra lại lần cuối, rồi bấm Trình duyệt.', during: (page) => click(page, page.getByTestId('ward-submit').first(), { after: 2000, pause: 1800 }) },
      { say: 'Phần mềm báo mã hồ sơ đã trình. Hãy ghi lại mã này, để hỏi khi cần.', during: (page) => frame(page, 'ward-banner', 3800) },
      { say: 'Mở lại danh sách, hồ sơ không còn hiện nữa. Đây không phải là mất hồ sơ. Hồ sơ đã chuyển sang bộ phận thẩm định của PC02.', async during(page) { await openFromMenu(page, 'ward-assignments', 'ward-assignments-list'); await hold(page, 3000); } },
    ],
  },
  recap(['Trình xong, hồ sơ không còn hiện: không phải bị mất', 'Ghi lại mã hồ sơ để hỏi khi cần', 'Bản nháp chỉ tài khoản đã nhập mới thấy'],
    ['Cần nhớ: trình xong thì hồ sơ không còn hiện, không phải bị mất. Bản nháp chỉ tài khoản đã nhập mới thấy, tài khoản khác trong đơn vị không thấy.']),
]);

export const DON_VI_BOARDS = [dv1, dv2, dv3, dv4, dv5, dv6];
