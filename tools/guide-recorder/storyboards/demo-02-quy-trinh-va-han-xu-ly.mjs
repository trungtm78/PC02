/**
 * Clip 02a — "Tạo quy trình: các bước, đơn vị, thời hạn". SIMPLE ON PURPOSE: one idea per scene, short sentences,
 * the main path only (what is left out is listed in docs/user-manual/video/README.md).
 * Recorded on the LOCAL demo stack; the legal basis typed in the flow is marked "(minh hoạ)".
 */
import { click, type, choose, tick, frame, glide, open, bring } from '../lib/stage.mjs';
import { cast, userOf } from './demo-shared.mjs';
import { FLOW_NAME, STEP, vnDay } from './demo-flow-data.mjs';

const hold = (page, ms = 1800) => page.waitForTimeout(ms);

/** A number box: the application puts 0 back into an emptied box, so the old value is selected and typed over. */
async function number(page, id, value) {
  const input = await glide(page, id);
  await input.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(String(value), { delay: 130 });
  await page.waitForTimeout(300);
}

async function addStep(page, index, name) {
  await click(page, 'editor-add-step', { after: 700 });
  await type(page, `step-${index}-name`, name);
}

const sceneFlow = {
  id: '01-quy-trinh',
  title: 'Tạo quy trình và các bước',
  account: userOf('admin'),
  prepare: (page) => open(page, '/admin/quy-trinh', 'flow-new'),
  steps: [
    {
      say: 'Bây giờ ta tạo một quy trình cho đơn tố cáo. Bấm Tạo quy trình.',
      async during(page) {
        await hold(page, 2200);
        await click(page, 'flow-new', { after: 900 });
      },
    },
    {
      say: 'Đặt tên quy trình là Giải quyết đơn tố cáo. Loại hồ sơ để nguyên là Đơn thư. Rồi bấm Tạo bản nháp.',
      async during(page) {
        await type(page, 'flow-create-name', FLOW_NAME);
        await click(page, 'flow-create-submit', { after: 900 });
        await page.getByTestId('processing-flow-editor-page').waitFor();
      },
    },
    {
      // The side menu is folded so that the table of steps has room.
      before: async (page) => { await page.getByTestId('sidebar-toggle').click(); await page.waitForTimeout(900); },
      say: 'Bấm Thêm bước, rồi nhập tên bước một là Tiếp nhận và phân loại.',
      during: (page) => addStep(page, 0, STEP.first),
    },
    {
      say: 'Đơn vị xử lý chính là Đơn vị giữ hồ sơ, tức là tổ đang giữ đơn.',
      async during(page) {
        await frame(page, 'step-0-party-0-unit', 1800);
        await frame(page, 'step-0-party-0-role', 1500);
      },
    },
    {
      say: 'Thời hạn là ba ngày làm việc, tính từ ngày tiếp nhận.',
      async during(page) {
        await choose(page, 'step-0-duration-unit', 'WORKING_DAY');
        await frame(page, 'step-0-anchor', 1800);
      },
    },
    {
      say: 'Ba ô Đỏ, Vàng, Xanh là số ngày còn lại để bước đổi màu cảnh báo.',
      async during(page) {
        await frame(page, 'step-0-red', 1300);
        await frame(page, 'step-0-yellow', 1300);
        await frame(page, 'step-0-green', 1300);
      },
    },
    {
      say: 'Ô Căn cứ ghi văn bản quy định thời hạn này.',
      during: (page) => type(page, 'step-0-legal-basis', 'Quy định nội bộ (minh hoạ)', { delay: 45 }),
    },
    { say: 'Bấm Thêm bước. Bước hai là Xác minh.', during: (page) => addStep(page, 1, STEP.verify) },
    {
      say: 'Thời hạn của bước này là hai mươi ngày.',
      async during(page) {
        await number(page, 'step-1-duration', 20);
        await choose(page, 'step-1-duration-unit', 'DAY');
      },
    },
    { say: 'Bấm Thêm bước lần nữa. Bước ba là Kiểm tra kết quả.', during: (page) => addStep(page, 2, STEP.check) },
    {
      say: 'Thời hạn là năm ngày làm việc.',
      async during(page) {
        await number(page, 'step-2-duration', 5);
        await choose(page, 'step-2-duration-unit', 'WORKING_DAY');
      },
    },
    { say: 'Thêm bước cuối cùng. Bước bốn là Kết luận và trả lời.', during: (page) => addStep(page, 3, STEP.conclude) },
    {
      say: 'Thời hạn là một tháng, tính từ ngày tiếp nhận.',
      async during(page) {
        await choose(page, 'step-3-anchor', 'RECEIVED');
        await number(page, 'step-3-duration', 1);
        await choose(page, 'step-3-duration-unit', 'MONTH');
      },
    },
    {
      say: 'Chọn dấu sao hạn chung của hồ sơ ở bước này.',
      during: (page) => click(page, 'step-3-general', { after: 700 }),
    },
    {
      say: 'Hạn của bước bốn là hạn của cả hồ sơ.',
      during: (page) => frame(page, 'step-3-general', 2200),
    },
    {
      say: 'Kéo bảng sang phải, tích ô cần lãnh đạo duyệt cho bước cuối.',
      async during(page) {
        await glide(page, 'step-3-approval');
        await hold(page, 800);
        await tick(page, 'step-3-approval');
      },
    },
    {
      say: 'Sơ đồ bên dưới tự vẽ lại theo các bước vừa nhập.',
      async during(page) {
        await bring(page, 'gantt-row-3');
        await hold(page, 900);
        await frame(page, 'gantt', 2500);
      },
    },
    { say: 'Bấm Lưu nháp.', during: (page) => click(page, 'editor-save', { after: 1500 }) },
    {
      say: 'Dòng màu vàng nhắc đối chiếu căn cứ với văn bản gốc trước khi dùng thật.',
      during: (page) => frame(page, 'editor-unverified', 3500),
    },
    {
      say: 'Ở dòng Áp cho, chọn loại thông tin Đơn tố cáo.',
      async during(page) {
        await choose(page, 'binding-add-type', { label: `${cast.informationTypes[0].name} (${cast.informationTypes[0].code})` });
        await frame(page, 'editor-bindings', 1500);
      },
    },
    {
      say: 'Bấm Xuất bản. Hệ thống hỏi lại một lần, bấm nút xác nhận.',
      async during(page) {
        await click(page, 'editor-publish', { after: 900 });
        await click(page, 'editor-publish-confirm', { after: 1500 });
        await page.getByTestId('editor-message').waitFor();
      },
    },
    {
      say: 'Quy trình đã xuất bản. Đơn tố cáo mới sẽ đi theo quy trình này.',
      during: (page) => frame(page, 'editor-version-line', 3000),
    },
  ],
};

const sceneCalendar = {
  id: '02-lich',
  title: 'Khai lịch làm việc của năm',
  account: userOf('admin'),
  prepare: (page) => open(page, '/admin/lich-lam-viec', 'processing-calendar-list-page'),
  steps: [
    { say: 'Hạn tính theo ngày làm việc cần biết ngày nào là ngày nghỉ.', during: (page) => hold(page, 2500) },
    {
      say: 'Ở mục Lịch làm việc, mở năm hiện tại.',
      async during(page) {
        await click(page, `calendar-open-${vnDay().slice(0, 4)}`, { after: 900 });
        await page.getByTestId('processing-calendar-year-page').waitFor();
      },
    },
    {
      say: 'Thêm một ngày nghỉ lễ: chọn ngày, ghi tên, rồi bấm Thêm ngày.',
      async during(page) {
        await glide(page, 'day-date');
        await page.getByTestId('day-date').fill(`${vnDay().slice(0, 4)}-02-17`);
        await type(page, 'day-label', 'Tết Nguyên đán', { delay: 50 });
        await click(page, 'day-add', { after: 900, pause: 500 });
      },
    },
    { say: 'Bấm Lưu lịch.', during: (page) => click(page, 'calendar-save', { after: 1500 }) },
    { say: 'Rồi bấm Xác nhận năm.', during: (page) => click(page, 'calendar-confirm', { after: 1500 }) },
    {
      say: 'Năm đã xác nhận. Từ nay hạn theo ngày làm việc được tính chính xác.',
      during: (page) => frame(page, 'calendar-status', 3000),
    },
  ],
};

const A = ['Tạo quy trình và các bước', 'Đặt đơn vị, thời hạn và mức cảnh báo cho từng bước', 'Xuất bản và áp cho một loại đơn', 'Khai lịch làm việc của năm'];
export const clip02a = {
  slug: '02a-tao-quy-trinh-cac-buoc-don-vi-thoi-han',
  title: '02a — Tạo quy trình: các bước, đơn vị, thời hạn',
  workSlug: '02a-quy-trinh-ban-ghi',
  zoom: 1.2,
  scenes: [
    { id: '02a-mo-dau', card: { kicker: 'Trong clip này', title: 'Tạo quy trình: các bước, đơn vị, thời hạn', lines: A },
      say: ['Trong clip này, anh chị sẽ học bốn việc.', ...A.map((line) => `${line}.`)] },
    sceneFlow,
    sceneCalendar,
    { id: '02a-tom-tat', card: { kicker: 'Tóm tắt', title: 'Anh chị vừa học', lines: A },
      say: ['Tóm tắt lại.', ...A.map((line) => `${line}.`), 'Hướng dẫn bằng chữ nằm cùng thư mục với video này.'] },
  ],
};
