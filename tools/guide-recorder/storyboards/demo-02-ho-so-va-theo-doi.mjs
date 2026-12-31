/**
 * Clip 2, parts b and c — a record going through its flow, then deadlines seen from above. MAIN PATH ONLY: one
 * idea per scene, one short sentence before the clicks and one after. What is left out on purpose is listed in
 * docs/user-manual/video/README.md ("Chưa có trong clip"). Recorded on the LOCAL demo stack, invented data.
 */
import path from 'path';
import { click, type, choose, frame, open, bring } from '../lib/stage.mjs';
import { userOf, teamIdByCode } from './demo-shared.mjs';
import {
  STEP, mainPetition, petitionAwaitingDecision, ensureBandPetitions, recordOf, nudge, petitionBySummary,
} from './demo-flow-data.mjs';

const MANUAL = 'Hướng dẫn bằng chữ nằm cùng thư mục với video này.';
const overview = (id, title, lines) => ({
  id, card: { kicker: 'Trong clip này', title, lines },
  say: [`Trong clip này, anh chị sẽ học ${lines.length === 3 ? 'ba' : 'bốn'} việc.`, ...lines.map((line) => `${line}.`)],
});
const recap = (id, lines) => ({
  id, card: { kicker: 'Tóm tắt', title: 'Anh chị vừa học', lines },
  say: ['Tóm tắt lại.', ...lines.map((line) => `${line}.`), MANUAL],
});
const hold = (page, ms = 1800) => page.waitForTimeout(ms);
const stepOf = (record, name) => record.steps.find((s) => s.name === name);
const body = (page, key) => page.getByTestId(`results-step-${key}-body`);

async function loadMain(ctx, who) {
  const { petition } = await mainPetition();
  const record = await recordOf(who, petition.id);
  const first = stepOf(record, STEP.first);
  ctx.state.main = {
    id: petition.id, k1: first.stepKey, k2: stepOf(record, STEP.verify).stepKey,
    p1: first.parties.find((p) => p.role === 'MAIN').id,
  };
  return ctx.state.main;
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 02b — Phân công và ghi kết quả trên hồ sơ
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════

const sceneAssignment = {
  id: '01-phan-cong',
  title: 'Xem các bước và giao việc',
  account: userOf('dung'),
  async prepare(page, ctx) {
    const main = await loadMain(ctx, 'dung');
    // The other demo petitions are made now: the reminder job (every quarter of an hour) must have seen them
    // before the last part is recorded.
    await ensureBandPetitions();
    ctx.state.bandsMadeAt = ctx.state.bandsMadeAt ?? Date.now();
    await open(page, `/petitions/${main.id}`, 'tab-nut-phan-cong-xu-ly');
  },
  steps: [
    { say: 'Một đơn tố cáo vừa được tiếp nhận. Ta xem hệ thống đã chia việc thế nào.', during: (page) => hold(page, 2500) },
    {
      say: 'Mở thẻ Phân công xử lý. Các bước và hạn của từng bước đã có sẵn.',
      async during(page) {
        await click(page, 'tab-nut-phan-cong-xu-ly', { after: 1500 });
        await page.getByTestId('assignment-tab').waitFor();
        await frame(page, 'assignment-record-deadline', 2000);
      },
    },
    {
      say: 'Sơ đồ cho thấy hạn của từng bước. Vạch dọc màu xanh là hôm nay.',
      async during(page) {
        await frame(page, 'gantt', 2500);
        await frame(page, 'gantt-today', 1800);
      },
    },
    {
      say: 'Bây giờ tổ trưởng giao việc. Bấm Chỉ định cán bộ, chọn người, rồi bấm Chỉ định.',
      async during(page, ctx) {
        await bring(page, `step-row-${ctx.state.main.k1}`);
        await click(page, `party-${ctx.state.main.p1}-assign`, { after: 900 });
        await choose(page, 'assignee-select', userOf('giang'));
        await click(page, 'assignee-submit', { after: 1500 });
      },
    },
    {
      say: 'Tên người phụ trách đã hiện ở bước một.',
      during: (page, ctx) => frame(page, `party-${ctx.state.main.p1}`, 2500),
    },
    {
      say: 'Khi làm xong một bước, bấm Hoàn thành ở bước đó.',
      during: (page, ctx) => click(page, `step-${ctx.state.main.k1}-complete`, { after: 1800 }),
    },
    {
      say: 'Bước một đã xong. Bước hai tự mở và bắt đầu tính hạn.',
      during: (page, ctx) => frame(page, `step-row-${ctx.state.main.k2}`, 3000),
    },
  ],
};

const sceneResult = {
  id: '02-ket-qua',
  title: 'Ghi báo cáo kết quả của một bước',
  account: userOf('giang'),
  async prepare(page, ctx) {
    const main = await loadMain(ctx, 'giang');
    await open(page, `/petitions/${main.id}?tab=phan-cong-xu-ly`, 'assignment-tab');
  },
  steps: [
    { say: 'Bây giờ cán bộ ghi kết quả của bước Xác minh.', during: (page) => hold(page, 2000) },
    {
      say: 'Mở thẻ Kết quả xử lý. Mỗi bước có một ô để ghi báo cáo.',
      async during(page, ctx) {
        await click(page, 'tab-nut-ket-qua-xu-ly', { after: 1500 });
        await page.getByTestId('results-tab').waitFor();
        await bring(page, body(page, ctx.state.main.k2).getByTestId('report-kind'));
      },
    },
    {
      say: 'Chọn loại Báo cáo kết quả, rồi ghi việc đã thực hiện.',
      async during(page, ctx) {
        const form = body(page, ctx.state.main.k2);
        await choose(page, form.getByTestId('report-kind'), 'RESULT');
        await type(page, form.getByTestId('report-done-work'), 'Đã xác minh xong nội dung đơn.', { delay: 45 });
      },
    },
    {
      say: 'Chọn đề xuất là Trả lời đơn, rồi bấm nút gửi báo cáo.',
      async during(page, ctx) {
        const form = body(page, ctx.state.main.k2);
        await choose(page, form.getByTestId('report-proposal-kind'), 'REPLY');
        await click(page, form.getByTestId('report-submit'), { after: 1800 });
      },
    },
    {
      say: 'Báo cáo đã nằm trong sổ, và bước Xác minh đã xong.',
      during: (page, ctx) => frame(page, `results-step-${ctx.state.main.k2}-status`, 3000),
    },
  ],
};

const sceneDecision = {
  id: '03-quyet-dinh',
  title: 'Lãnh đạo duyệt bước cuối',
  account: userOf('cuong'),
  async prepare(page, ctx) {
    const id = await petitionAwaitingDecision();
    const record = await recordOf('cuong', id);
    ctx.state.waiting = { id, k4: stepOf(record, STEP.conclude).stepKey };
    await open(page, `/petitions/${id}?tab=ket-qua-xu-ly`, 'results-tab');
    await body(page, ctx.state.waiting.k4).getByTestId('decision-form').scrollIntoViewIfNeeded();
  },
  steps: [
    { say: 'Bước cuối cần lãnh đạo duyệt. Đây là một hồ sơ đang chờ quyết định.', during: (page) => hold(page, 3000) },
    {
      say: 'Lãnh đạo đọc báo cáo, ghi ý kiến, rồi bấm Đồng ý.',
      async during(page, ctx) {
        const form = body(page, ctx.state.waiting.k4);
        await type(page, form.getByTestId('decision-content'), 'Đồng ý với đề xuất.', { delay: 50 });
        await click(page, form.getByTestId('decision-agree'), { after: 1800 });
        await page.getByTestId('results-conclusion').waitFor();
      },
    },
    {
      say: 'Bước đã hoàn thành. Kết luận chung của hồ sơ hiện ở đầu thẻ.',
      during: (page) => frame(page, 'results-conclusion', 3500),
    },
  ],
};

const B = ['Xem các bước và hạn của một hồ sơ', 'Giao việc cho cán bộ và hoàn thành bước', 'Ghi báo cáo kết quả', 'Lãnh đạo duyệt bước cuối'];
export const clip02b = {
  slug: '02b-phan-cong-va-ghi-ket-qua-tren-ho-so',
  title: '02b — Phân công và ghi kết quả trên hồ sơ',
  scenes: [overview('02b-mo-dau', 'Phân công và ghi kết quả trên hồ sơ', B), sceneAssignment, sceneResult, sceneDecision, recap('02b-tom-tat', B)],
};

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 02c — Theo dõi hạn, cảnh báo và tồn đọng
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════

const sceneWarnings = {
  id: '01-canh-bao',
  title: 'Cột Cảnh báo trên danh sách Đơn thư',
  account: userOf('dung'),
  async prepare(page, ctx) {
    await ensureBandPetitions();
    ctx.state.bandsMadeAt = ctx.state.bandsMadeAt ?? Date.now();
    await open(page, '/petitions', 'alert-cell');
  },
  // The list has many columns and "Cảnh báo" is far to the right: the table is moved so that the column shows.
  showColumn: async (page) => {
    await page.getByTestId('sort-alert').evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }));
    await page.waitForTimeout(900);
  },
  steps: [
    { say: 'Bây giờ ta xem hồ sơ nào sắp hết hạn. Đây là danh sách Đơn thư.', during: (page) => hold(page, 2500) },
    {
      say: 'Kéo bảng sang phải. Cột Cảnh báo cho biết màu và số ngày còn lại của từng hồ sơ.',
      async during(page) {
        await sceneWarnings.showColumn(page);
        await frame(page, 'sort-alert', 1800);
        await frame(page, page.getByTestId('alert-cell').first(), 2000);
      },
    },
    {
      say: 'Bấm tên cột Cảnh báo để đưa hồ sơ gấp nhất lên đầu.',
      async during(page) {
        await click(page, 'sort-alert', { after: 2000 });
        await sceneWarnings.showColumn(page);
      },
    },
    {
      say: 'Hồ sơ quá hạn đứng trước, rồi đến Đỏ, Vàng và Xanh.',
      during: (page) => frame(page, page.getByTestId('alert-cell').first(), 3000),
    },
  ],
};

const sceneTracking = {
  id: '02-theo-doi',
  title: 'Màn hình Theo dõi xử lý',
  account: userOf('dung'),
  async prepare(page) {
    await open(page, '/theo-doi-xu-ly', 'tracking-card-OVERDUE');
  },
  steps: [
    { say: 'Màn hình Theo dõi xử lý gom mọi việc đang chạy vào một chỗ.', during: (page) => hold(page, 2500) },
    {
      say: 'Bốn thẻ đếm số việc Quá hạn, Đỏ, Vàng và Xanh.',
      async during(page) {
        for (const band of ['OVERDUE', 'RED', 'YELLOW', 'GREEN']) await frame(page, `tracking-card-${band}`, 1000);
      },
    },
    {
      say: 'Bấm thẻ Quá hạn để chỉ xem các việc đã quá hạn.',
      during: (page) => click(page, 'tracking-card-OVERDUE', { after: 2000 }),
    },
    {
      say: 'Số dòng trong danh sách bằng đúng con số trên thẻ.',
      during: (page) => frame(page, 'tracking-count', 3000),
    },
  ],
};

const sceneBacklog = {
  id: '03-ton-dong',
  title: 'Tồn đọng theo đơn vị',
  account: userOf('cuong'),
  async prepare(page, ctx) {
    ctx.state.units = { dt1: await teamIdByCode('DT1'), dt2: await teamIdByCode('DT2') };
    await open(page, '/ton-dong-theo-don-vi', 'backlog-table');
  },
  steps: [
    { say: 'Lãnh đạo muốn biết đơn vị nào đang tồn việc. Đây là màn hình Tồn đọng theo đơn vị.', during: (page) => hold(page, 3000) },
    {
      say: 'Mỗi dòng là một đơn vị. Mỗi cột là một mức cảnh báo.',
      async during(page, ctx) {
        await frame(page, `backlog-row-${ctx.state.units.dt1}`, 1800);
        await frame(page, `backlog-row-${ctx.state.units.dt2}`, 1800);
      },
    },
    {
      say: 'Bấm một con số, ví dụ ô Quá hạn, để xem đó là những hồ sơ nào.',
      async during(page, ctx) {
        await click(page, `backlog-cell-${ctx.state.units.dt1}-OVERDUE`, { after: 1500 });
        await frame(page, 'backlog-cell-panel', 2500);
      },
    },
    {
      say: 'Bấm Xuất Excel để tải bảng này về máy.',
      async during(page, ctx) {
        const download = page.waitForEvent('download', { timeout: 60000 });
        await click(page, 'backlog-export', { after: 800 });
        await (await download).saveAs(path.join(ctx.dir, 'ton-dong-theo-don-vi.xlsx'));
      },
    },
  ],
};

const sceneReminders = {
  id: '04-nhac-viec',
  title: 'Nhắc việc ở biểu tượng chuông',
  account: userOf('giang'),
  async prepare(page, ctx) {
    // The reminder job runs at every quarter of an hour: wait for the first one after the petitions were made.
    const madeAt = ctx.state.bandsMadeAt ?? Date.now();
    const quarter = 15 * 60 * 1000;
    const due = Math.ceil((madeAt + 5000) / quarter) * quarter + 30000;
    if (Date.now() < due) await new Promise((r) => setTimeout(r, due - Date.now()));
    const green = await petitionBySummary('Đơn tố giác demo 03');
    await nudge('cuong', green.id, STEP.first, 'Đề nghị hoàn thành phân loại đơn trong ngày mai.');
    await open(page, '/dashboard', 'notification-bell');
  },
  steps: [
    { say: 'Hệ thống tự nhắc việc khi một bước sắp đến hạn hoặc đã quá hạn.', during: (page) => frame(page, 'notification-bell', 2500) },
    {
      say: 'Bấm biểu tượng chuông để đọc các thông báo.',
      async during(page) {
        await click(page, 'notification-bell', { after: 1500 });
        await page.getByTestId('notification-dropdown').waitFor();
      },
    },
    {
      say: 'Bấm một thông báo để mở đúng hồ sơ cần xử lý.',
      async during(page) {
        await click(page, page.getByTestId('notification-item').first(), { after: 1500 });
        await page.getByTestId('assignment-tab').waitFor();
        await hold(page, 1500);
      },
    },
  ],
};

const C = ['Đọc cột Cảnh báo trên danh sách', 'Dùng màn hình Theo dõi xử lý', 'Xem tồn đọng theo đơn vị', 'Đọc nhắc việc ở biểu tượng chuông'];
export const clip02c = {
  slug: '02c-theo-doi-han-canh-bao-va-ton-dong',
  title: '02c — Theo dõi hạn, cảnh báo và tồn đọng',
  scenes: [overview('02c-mo-dau', 'Theo dõi hạn, cảnh báo và tồn đọng', C), sceneWarnings, sceneTracking, sceneBacklog, sceneReminders, recap('02c-tom-tat', C)],
};
