/**
 * Clip 01 — "Tổ, nhóm quyền và Báo cáo động", published as three short parts (01a, 01b, 01c).
 * SIMPLE ON PURPOSE: one idea per scene, a short sentence saying what we do and why, the clicks, a short sentence
 * saying what happened; the main path only. What is left out is listed in docs/user-manual/video/README.md.
 * Recorded on the LOCAL demo stack; every name on screen is fictional (demo/cast.json).
 */
import path from 'path';
import { click, type, choose, tick, frame, glide, open, acceptNextDialog, bring } from '../lib/stage.mjs';
import { cast, nameOf, userOf, teamIdByCode, signInOnScreen, api, pickOption, drag, WORK } from './demo-shared.mjs';

const TEAM = cast.reportingTeam;
const TEMPLATE = 'Chỉ phục vụ báo cáo';
const hold = (page, ms = 1800) => page.waitForTimeout(ms);
const field = (page, label) => page.locator('form div').filter({ has: page.locator(`> label:text-is("${label}")`) }).locator('input, select').first();
const person = (key) => new RegExp(nameOf(key).replace(/[()]/g, '\\$&'));

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 01a — Tạo tổ và nhóm quyền chỉ để báo cáo
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════

const sceneTeam = {
  id: '01-to',
  title: 'Tạo tổ và thêm thành viên',
  account: userOf('admin'),
  prepare: (page) => open(page, '/to-nhom', 'team-tab-ACTIVE'),
  steps: [
    {
      say: 'Bây giờ ta tạo một tổ chỉ dùng để làm báo cáo. Bấm Thêm mới.',
      async during(page) {
        await hold(page, 2200);
        await click(page, page.getByRole('button', { name: 'Thêm mới' }));
      },
    },
    {
      say: 'Nhập tên tổ là Tổ Tổng hợp báo cáo, và một mã ngắn.',
      async during(page) {
        await type(page, field(page, 'Tên'), TEAM.name);
        await type(page, field(page, 'Mã'), TEAM.code);
      },
    },
    {
      say: 'Chọn cấp là Tổ, rồi bấm Tạo mới.',
      async during(page) {
        await choose(page, field(page, 'Cấp'), '1');
        await click(page, page.getByRole('button', { name: 'Tạo mới' }), { after: 1200 });
      },
    },
    {
      say: 'Tổ mới đã có trong danh sách. Bấm vào tổ để thêm thành viên.',
      async during(page) {
        await hold(page, 1500);
        await click(page, page.getByText(TEAM.name, { exact: true }), { after: 900 });
      },
    },
    {
      say: 'Bấm Thêm thành viên.',
      during: (page) => click(page, page.getByRole('button', { name: 'Thêm thành viên' })),
    },
    {
      say: 'Gõ vài chữ trong tên cán bộ, rồi bấm vào người đó trong danh sách.',
      async during(page) {
        await type(page, page.getByPlaceholder('Tìm theo tên, email, username...'), 'Nguyễn', { clear: false });
        await click(page, page.getByRole('button', { name: person('an') }), { pause: 500 });
      },
    },
    {
      say: 'Thêm người thứ hai theo cách tương tự: gõ tên, rồi bấm vào người đó.',
      async during(page) {
        await type(page, page.getByPlaceholder('Tìm theo tên, email, username...'), 'Bích', { clear: false });
        await click(page, page.getByRole('button', { name: person('bich') }), { pause: 500 });
      },
    },
    {
      say: 'Bấm nút Thêm 2 thành viên để lưu.',
      during: (page) => click(page, page.getByRole('button', { name: 'Thêm 2 thành viên' }), { after: 1500 }),
    },
    {
      say: 'Tổ đã có hai thành viên.',
      during: (page) => frame(page, page.getByText(nameOf('an'), { exact: true }).first(), 2200),
    },
  ],
};

const sceneTemplate = {
  id: '02-quyen',
  title: 'Tạo nhóm quyền chỉ để báo cáo',
  account: userOf('admin'),
  prepare: (page) => open(page, '/admin/phan-quyen', 'template-add'),
  steps: [
    { say: 'Bây giờ ta tạo một nhóm quyền chỉ cho phép làm báo cáo.', during: (page) => hold(page, 2500) },
    {
      say: 'Trên màn hình này, nhóm quyền được gọi là Mẫu quyền. Bấm Thêm mẫu.',
      async during(page) {
        await frame(page, 'permissions-tab-templates', 1500);
        await click(page, 'template-add', { after: 900 });
      },
    },
    {
      say: 'Đặt tên mẫu là Chỉ phục vụ báo cáo.',
      during: (page) => type(page, 'template-name', TEMPLATE),
    },
    {
      say: 'Kéo xuống nhóm Báo cáo. Ở dòng Báo cáo động, tích ô Được dùng.',
      async during(page) {
        await bring(page, 'perm-row-dynamicReports');
        await hold(page, 900);
        await glide(page, 'perm-view-dynamicReports');
        await hold(page, 700);
        await tick(page, 'perm-view-dynamicReports');
      },
    },
    {
      say: 'Các dòng khác để nguyên, tức là không có quyền. Bấm Lưu.',
      async during(page) {
        await frame(page, 'perm-row-dynamicReports', 1500);
        await click(page, 'template-save', { after: 1500 });
      },
    },
    {
      say: 'Mẫu mới đã có trong danh sách.',
      during: (page) => frame(page, page.getByText(TEMPLATE, { exact: true }).first(), 2200),
    },
  ],
};

const sceneAssign = {
  id: '03-gan-quyen',
  title: 'Gán nhóm quyền cho tổ',
  account: userOf('admin'),
  async prepare(page, ctx) {
    ctx.state.reportingTeamId = await teamIdByCode(TEAM.code);
    await open(page, '/admin/phan-quyen?tab=teams', `team-row-${ctx.state.reportingTeamId}`);
  },
  steps: [
    { say: 'Bây giờ ta gán nhóm quyền này cho Tổ Tổng hợp báo cáo.', during: (page) => hold(page, 2500) },
    {
      say: 'Ở thẻ Quyền theo tổ, bấm vào tên tổ.',
      during: (page, ctx) => click(page, `team-row-${ctx.state.reportingTeamId}`, { after: 1200 }),
    },
    {
      say: 'Chọn Thiết lập riêng, rồi chọn mẫu Chỉ phục vụ báo cáo.',
      async during(page) {
        await glide(page, 'team-mode-EXPLICIT');
        await hold(page, 600);
        await tick(page, 'team-mode-EXPLICIT');
        await choose(page, 'team-member-template', { label: TEMPLATE });
      },
    },
    {
      say: 'Bấm Xem trước thay đổi để biết ai bị ảnh hưởng.',
      async during(page) {
        await click(page, 'team-preview-btn', { after: 1200 });
        await page.getByTestId('team-preview').waitFor();
      },
    },
    {
      say: 'Hai thành viên của tổ sẽ chỉ còn quyền dùng Báo cáo động.',
      during: (page) => frame(page, 'team-preview-count', 3000),
    },
    {
      say: 'Đúng ý rồi thì bấm Lưu. Quyền mới có hiệu lực ngay.',
      during: (page) => click(page, 'team-save', { after: 2000 }),
    },
  ],
};

const sceneMember = {
  id: '04-thanh-vien',
  title: 'Kiểm tra bằng tài khoản thành viên',
  async prepare(page) {
    await open(page, '/login');
    await page.locator('input[type="password"]').waitFor();
  },
  steps: [
    {
      say: 'Bây giờ ta đăng nhập bằng tài khoản một thành viên của tổ để kiểm tra.',
      async during(page) {
        await signInOnScreen(page, 'an');
        await page.getByTestId('sidebar-section-reports').waitFor();
      },
    },
    { say: 'Thanh bên trái không còn Đơn thư, Vụ việc hay Vụ án.', during: (page) => hold(page, 3000) },
    {
      say: 'Mở nhóm Báo cáo và Thống kê.',
      during: (page) => click(page, 'sidebar-section-reports', { after: 1200 }),
    },
    {
      say: 'Người này chỉ thấy các màn hình của Báo cáo động: nhập, duyệt, và xem tình trạng.',
      async during(page) {
        await frame(page, 'sidebar-item-dynamic-reports-input', 1100);
        await frame(page, 'sidebar-item-dynamic-reports-review', 1100);
        await frame(page, 'sidebar-item-dynamic-reports-status', 1100);
      },
    },
  ],
};

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 01b — Tạo báo cáo và chọn tiêu chí cho từng tổ
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════

const REPORT = { code: 'TKT', name: 'Thống kê tháng (demo)' };
const XLSX = path.join(WORK, 'chi-tieu-thong-ke-thang.xlsx');
const firstOfMonth = () => {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
};
const REPORTERS = [
  { code: TEAM.code, name: TEAM.name, editor: 'an' },
  { code: cast.teams.dt1.code, name: cast.teams.dt1.name, editor: 'giang' },
  { code: cast.teams.dt2.code, name: cast.teams.dt2.name, editor: 'khanh' },
];

async function addTeam(page, reporter) {
  await pickOption(page, 'select-add-team', reporter.name);
  await click(page, 'btn-add-team', { after: 600, pause: 500 });
}
async function addEditor(page, ctx, reporter) {
  const teamId = ctx.state.teamIds[reporter.code];
  await pickOption(page, `select-add-editor-${teamId}`, cast.people[reporter.editor].firstName.replace(' (demo)', ''), nameOf(reporter.editor));
  await click(page, `btn-add-editor-${teamId}`, { after: 600, pause: 500 });
}

const sceneSetUp = {
  id: '05-thiet-lap',
  title: 'Tạo báo cáo, chọn tổ và tiêu chí',
  account: userOf('admin'),
  async prepare(page, ctx) {
    ctx.state.teamIds = {};
    for (const reporter of REPORTERS) ctx.state.teamIds[reporter.code] = await teamIdByCode(reporter.code);
    await open(page, '/bao-cao-dong/thiet-lap', 'btn-create-report');
  },
  steps: [
    {
      say: 'Bây giờ ta tạo một báo cáo để các tổ nhập số liệu hằng tháng.',
      async during(page) {
        await hold(page, 2500);
        await click(page, 'btn-create-report', { after: 900 });
        await page.getByTestId('input-report-code').waitFor();
      },
    },
    {
      say: 'Nhập mã báo cáo, rồi nhập tên là Thống kê tháng.',
      async during(page) {
        await type(page, 'input-report-code', REPORT.code);
        await type(page, 'input-report-name', REPORT.name);
      },
    },
    {
      say: 'Ở phần Cách tạo mẫu báo cáo, chọn Chọn tiêu chí từ file Excel.',
      during: (page) => click(page, 'start-mode-criteria', { after: 900 }),
    },
    {
      say: 'Chọn tệp Excel có danh sách tiêu chí, rồi chọn trang tính.',
      async during(page) {
        await glide(page, 'criteria-file-input');
        await hold(page, 700);
        await page.getByTestId('criteria-file-input').setInputFiles(XLSX);
        await hold(page, 900);
        await choose(page, 'criteria-sheet', { label: 'Chỉ tiêu tháng' });
        await page.getByTestId('cell-B2').waitFor();
      },
    },
    {
      say: 'Kéo chuột qua các ô có tên tiêu chí.',
      async during(page) {
        await page.getByTestId('cell-B6').evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'smooth' }));
        await hold(page, 800);
        await drag(page, 'cell-B2', 'cell-B11');
      },
    },
    {
      say: 'Chọn cột mã, cột đơn vị tính, và cách phân cấp Theo đánh số.',
      async during(page) {
        await choose(page, 'criteria-code-column', 'A');
        await choose(page, 'criteria-unit-column', 'C');
        await click(page, 'criteria-hierarchy-NUMBERING', { pause: 500 });
      },
    },
    {
      say: 'Bấm Đọc tiêu chí. Hệ thống đọc được mười tiêu chí.',
      async during(page) {
        await click(page, 'btn-extract-criteria', { after: 900 });
        await page.getByTestId('criteria-review').waitFor();
        await frame(page, 'criteria-total', 1500);
      },
    },
    {
      say: 'Danh sách đúng rồi thì bấm Dùng danh sách này.',
      async during(page) {
        await click(page, 'btn-use-criteria', { after: 800 });
        await page.getByTestId('btn-go-to-schedule').waitFor({ timeout: 30000 });
      },
    },
    {
      say: 'Hệ thống tạo sẵn mẫu báo cáo từ danh sách. Bấm Tiếp theo.',
      async during(page) {
        await hold(page, 1500);
        await click(page, 'btn-go-to-schedule', { after: 900 });
        await page.getByTestId('schedule-step').waitFor();
      },
    },
    {
      say: 'Báo cáo này nộp hằng tháng. Giữ nguyên lịch, rồi bấm Tiếp theo.',
      async during(page) {
        await frame(page, 'select-period-type', 1500);
        await click(page, 'btn-schedule-next', { after: 900 });
        await page.getByTestId('teams-step').waitFor();
      },
    },
    {
      say: 'Chọn người quản lý báo cáo, rồi bấm Thêm. Người này sẽ duyệt số liệu.',
      async during(page) {
        await pickOption(page, 'select-add-manager', 'Hà', nameOf('admin'));
        await click(page, 'btn-add-manager', { after: 600, pause: 500 });
      },
    },
    { say: 'Bây giờ chọn tổ phải nộp. Chọn Tổ Tổng hợp báo cáo, rồi bấm Thêm tổ.', during: (page) => addTeam(page, REPORTERS[0]) },
    { say: 'Chọn người nhập số liệu của tổ này trong danh sách, rồi bấm Thêm.', during: (page, ctx) => addEditor(page, ctx, REPORTERS[0]) },
    { say: 'Thêm Tổ Điều tra số 1 theo cách tương tự: chọn tổ trong danh sách, rồi bấm Thêm tổ.', during: (page) => addTeam(page, REPORTERS[1]) },
    { say: 'Rồi chọn người nhập số liệu của Tổ Điều tra số 1, và bấm Thêm.', during: (page, ctx) => addEditor(page, ctx, REPORTERS[1]) },
    { say: 'Tổ thứ ba là Tổ Điều tra số 2. Chọn tổ trong danh sách, rồi bấm Thêm tổ.', during: (page) => addTeam(page, REPORTERS[2]) },
    { say: 'Và chọn người nhập số liệu của Tổ Điều tra số 2, rồi bấm Thêm.', during: (page, ctx) => addEditor(page, ctx, REPORTERS[2]) },
    {
      say: 'Mỗi tổ có thể chỉ báo một số tiêu chí. Mở phần tiêu chí của Tổ Điều tra số 1.',
      during: (page, ctx) => click(page, `btn-team-criteria-toggle-${ctx.state.teamIds[cast.teams.dt1.code]}`, { after: 900 }),
    },
    {
      say: 'Bỏ tích hai tiêu chí tổ này không phải báo.',
      async during(page, ctx) {
        const id = ctx.state.teamIds[cast.teams.dt1.code];
        await glide(page, `team-criteria-item-${id}-don-khieu-nai`);
        await hold(page, 500);
        await tick(page, `team-criteria-item-${id}-don-khieu-nai`, false);
        await tick(page, `team-criteria-item-${id}-don-kien-nghi-phan-anh`, false);
      },
    },
    {
      say: 'Tổ này còn sáu trên tám tiêu chí. Bấm Tiếp theo.',
      async during(page, ctx) {
        await frame(page, `team-criteria-count-${ctx.state.teamIds[cast.teams.dt1.code]}`, 1500);
        await click(page, 'btn-teams-next', { after: 900 });
        await page.getByTestId('rules-step').waitFor();
      },
    },
    {
      say: 'Bước quy tắc kiểm tra có thể bỏ qua. Bấm Tiếp theo.',
      async during(page) {
        await click(page, 'btn-rules-next', { after: 900 });
        await page.getByTestId('summary-step').waitFor();
        await page.getByTestId('input-effective-from').fill(firstOfMonth());
      },
    },
    {
      say: 'Xem lại phần tổng kết, rồi bấm Xuất bản.',
      async during(page) {
        await frame(page, 'summary-details', 1500);
        await click(page, 'btn-publish', { after: 900 });
        await page.getByTestId('summary-result').waitFor({ timeout: 30000 });
      },
    },
    {
      say: 'Báo cáo đã xuất bản. Kỳ tháng này đã mở cho các tổ nhập.',
      during: (page) => frame(page, 'summary-result', 2500),
    },
  ],
};

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 01c — Nhập số liệu, tổng hợp và xuất báo cáo
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════

const KEY = {
  toCao: 'Chỉ tiêu!C3', khieuNai: 'Chỉ tiêu!C4', kienNghi: 'Chỉ tiêu!C5', daGiaiQuyet: 'Chỉ tiêu!C6',
  tinBao: 'Chỉ tiêu!C8', kienNghiKhoiTo: 'Chỉ tiêu!C9', vuAn: 'Chỉ tiêu!C10', biCan: 'Chỉ tiêu!C11',
};
const NUMBERS = {
  [cast.teams.dt1.code]: { vuAn: 3, biCan: 5, toCao: 12, daGiaiQuyet: 9, tinBao: 7, kienNghiKhoiTo: 2 },
  [cast.teams.dt2.code]: { toCao: 8, khieuNai: 4, kienNghi: 6, daGiaiQuyet: 14, tinBao: 5, kienNghiKhoiTo: 1, vuAn: 2, biCan: 4 },
  [TEAM.code]: { toCao: 3, khieuNai: 2, kienNghi: 5, daGiaiQuyet: 7, tinBao: 0, kienNghiKhoiTo: 0, vuAn: 0, biCan: 0 },
};
const rowsOf = (body) => (Array.isArray(body) ? body : body?.items ?? body?.data ?? []);
const box = (page, name) => page.locator(`[data-testid="input-${KEY[name]}"]`);

async function assignmentOf(who) {
  const mine = rowsOf(await api(who, 'GET', '/bao-cao-dong/submissions')).filter((row) => !row.notYetOpen);
  if (!mine.length) throw new Error(`${who} has no open assignment: is the report published?`);
  return mine[0];
}

async function typeNumbers(page, numbers) {
  for (const [name, value] of Object.entries(numbers)) {
    const input = await glide(page, box(page, name));
    await input.click();
    await input.pressSequentially(String(value), { delay: 120 });
    await page.waitForTimeout(250);
  }
}

/** A unit's numbers typed and submitted over the API (the units the clip does not show typing). */
async function submitOverApi(who, teamCode) {
  const row = await assignmentOf(who);
  const before = await api(who, 'GET', `/bao-cao-dong/submissions/${row.assignmentId}`);
  if (before.status && before.status !== 'DRAFT' && before.status !== 'NOT_STARTED') return row;
  const values = Object.fromEntries(Object.entries(NUMBERS[teamCode]).map(([name, value]) => [KEY[name], String(value)]));
  const saved = await api(who, 'PATCH', `/bao-cao-dong/submissions/${row.assignmentId}/values`, {
    values, expectedRevision: before.revision, idempotencyKey: `demo-${row.assignmentId}`,
  });
  const revision = saved.revision ?? (await api(who, 'GET', `/bao-cao-dong/submissions/${row.assignmentId}`)).revision;
  await api(who, 'POST', `/bao-cao-dong/submissions/${row.assignmentId}/submit`, { expectedRevision: revision });
  return row;
}

async function approveOverApi(assignmentId) {
  const review = await api('admin', 'GET', `/bao-cao-dong/submissions/${assignmentId}/review`);
  if (review.status === 'APPROVED') return;
  await api('admin', 'POST', `/bao-cao-dong/submissions/${assignmentId}/approve`, { expectedRevision: review.revision });
}

const listLayout = (page) => page.addInitScript(() => localStorage.setItem('dr.layout', 'list'));
const DT1 = cast.teams.dt1.code;
const first = (numbers, from, to) => Object.fromEntries(Object.entries(numbers).slice(from, to));

const sceneEntry = {
  id: '06-nhap',
  title: 'Tổ nhập số liệu và nộp',
  account: userOf('giang'),
  async prepare(page, ctx) {
    const row = await assignmentOf('giang');
    ctx.state.assignmentDt1 = row.assignmentId;
    ctx.state.periodId = row.periodId;
    await listLayout(page);
    await open(page, '/bao-cao-dong/nhap', `assignment-row-${row.assignmentId}`);
  },
  steps: [
    { say: 'Bây giờ một thành viên Tổ Điều tra số 1 nhập số liệu của tổ.', during: (page) => hold(page, 2500) },
    {
      say: 'Ở mục Nhập và tổng hợp, bấm vào kỳ báo cáo của tổ mình.',
      async during(page, ctx) {
        await click(page, `assignment-row-${ctx.state.assignmentDt1}`, { after: 900 });
        await page.getByTestId('submission-input-page').waitFor();
      },
    },
    { say: 'Màn hình chỉ có sáu tiêu chí tổ này phải báo.', during: (page) => hold(page, 2800) },
    { say: 'Nhập số vào từng ô.', during: (page) => typeNumbers(page, first(NUMBERS[DT1], 0, 2)) },
    { say: 'Hệ thống tự lưu sau vài giây, không cần bấm nút lưu.', during: (page) => typeNumbers(page, first(NUMBERS[DT1], 2, 5)) },
    {
      say: 'Nhập ô cuối cùng. Dòng trạng thái phía trên báo Đã lưu.',
      async during(page) {
        await typeNumbers(page, first(NUMBERS[DT1], 5, 6));
        await page.getByTestId('save-status').filter({ hasText: 'Đã lưu' }).waitFor({ timeout: 15000 });
        await frame(page, 'save-status', 1500);
      },
    },
    {
      say: 'Nhập xong, bấm Nộp, rồi xác nhận.',
      async during(page) {
        acceptNextDialog(page);
        await click(page, 'btn-submit', { after: 900 });
        await page.getByTestId('submitted-note').waitFor();
      },
    },
    { say: 'Số liệu đã nộp và được khoá lại.', during: (page) => frame(page, 'submitted-note', 2500) },
  ],
};

const sceneReview = {
  id: '07-duyet',
  title: 'Duyệt và xem tổng hợp',
  trimEnd: 0.9,
  account: userOf('admin'),
  async prepare(page, ctx) {
    // The two other units have typed and submitted (not shown): the clip follows one unit only.
    for (const [who, code] of [['an', TEAM.code], ['khanh', cast.teams.dt2.code]]) {
      const row = await submitOverApi(who, code);
      await approveOverApi(row.assignmentId);
    }
    await listLayout(page);
    await open(page, '/bao-cao-dong/duyet', `assignment-row-${ctx.state.assignmentDt1}`);
  },
  steps: [
    { say: 'Bây giờ người quản lý duyệt số liệu các tổ đã nộp.', during: (page) => hold(page, 2500) },
    {
      say: 'Ở mục Duyệt báo cáo, bấm vào bản nộp của Tổ Điều tra số 1.',
      async during(page, ctx) {
        await click(page, `assignment-row-${ctx.state.assignmentDt1}`, { after: 900 });
        await page.getByTestId('submission-review-page').waitFor();
      },
    },
    {
      say: 'Số liệu đúng thì bấm Duyệt, rồi xác nhận.',
      async during(page) {
        await hold(page, 1200);
        acceptNextDialog(page);
        await click(page, 'btn-approve', { after: 1800 });
      },
    },
    {
      say: 'Tiếp theo, quay lại danh sách và mở màn hình tổng hợp của kỳ.',
      async during(page, ctx) {
        await page.goto('/bao-cao-dong/duyet', { waitUntil: 'domcontentloaded' });
        await click(page, `period-summary-link-${ctx.state.periodId}`, { after: 900 });
        await page.getByTestId('kpi-completed').waitFor();
      },
    },
    { say: 'Cả ba tổ đã nộp và đã được duyệt.', during: (page) => frame(page, 'kpi-completed', 2500) },
    {
      say: 'Bảng bên dưới là số tổng của từng tiêu chí.',
      during: (page) => frame(page, page.locator(`[data-testid="field-row-${KEY.toCao}"]`), 2500),
    },
    {
      say: 'Bấm vào một dòng để xem từng tổ góp bao nhiêu.',
      async during(page) {
        await click(page, page.locator(`[data-testid="field-row-${KEY.toCao}"]`), { after: 900 });
        await frame(page, page.locator(`[data-testid="contributors-${KEY.toCao}"]`), 2500);
      },
    },
  ],
};

const CUSTOM_ITEMS = ['don-to-cao', 'don-khieu-nai', 'don-kien-nghi-phan-anh', 'don-thu-da-giai-quyet-xong'];

const sceneCustom = {
  id: '08-tuy-chon',
  title: 'Tạo báo cáo tuỳ chọn và xuất Excel',
  account: userOf('admin'),
  async prepare(page, ctx) {
    await listLayout(page);
    await open(page, `/bao-cao-dong/duyet/tong-hop/${ctx.state.periodId}`, 'custom-report-panel');
    await page.getByTestId('custom-report-panel').scrollIntoViewIfNeeded();
  },
  steps: [
    { say: 'Bây giờ ta tạo một bảng riêng chỉ gồm vài tiêu chí.', during: (page) => hold(page, 2500) },
    {
      say: 'Ở phần Báo cáo tuỳ chọn, bấm Tạo báo cáo tuỳ chọn.',
      during: (page) => click(page, 'custom-report-create', { after: 900 }),
    },
    { say: 'Đặt tên cho bảng này.', during: (page) => type(page, 'custom-report-name', 'Đơn thư theo tổ') },
    {
      say: 'Ở phần tiêu chí, bấm Bỏ hết.',
      during: (page) => click(page, 'custom-report-criteria-none', { after: 600 }),
    },
    {
      say: 'Rồi tích bốn tiêu chí về đơn thư cần đưa vào bảng.',
      async during(page) {
        for (const item of CUSTOM_ITEMS) await tick(page, `custom-report-criteria-item-${item}`);
      },
    },
    {
      say: 'Ở phần tổ, bấm Bỏ hết, rồi tích hai tổ điều tra.',
      async during(page, ctx) {
        await click(page, 'custom-report-teams-none', { after: 400, pause: 500 });
        await tick(page, `custom-report-team-${ctx.state.teamIds[cast.teams.dt1.code]}`);
        await tick(page, `custom-report-team-${ctx.state.teamIds[cast.teams.dt2.code]}`);
      },
    },
    {
      say: 'Bảng xem trước hiện ngay bên dưới, mỗi tổ một cột.',
      async during(page) {
        await bring(page, 'custom-report-total-don-khieu-nai');
        await frame(page, 'custom-report-total-don-to-cao', 2200);
      },
    },
    {
      say: 'Dấu gạch ngang nghĩa là tổ đó không phải báo tiêu chí này.',
      during: (page, ctx) => frame(page, `custom-report-cell-don-khieu-nai-${ctx.state.teamIds[cast.teams.dt1.code]}`, 3000),
    },
    {
      say: 'Bấm Xuất Excel để tải bảng này về máy.',
      async during(page, ctx) {
        const download = page.waitForEvent('download', { timeout: 60000 });
        await click(page, 'custom-report-export', { after: 900 });
        await (await download).saveAs(path.join(ctx.dir, 'bao-cao-tuy-chon.xlsx'));
      },
    },
  ],
};

const sceneClose = {
  id: '09-chot-ky',
  title: 'Chốt kỳ và tải tệp chính thức',
  account: userOf('admin'),
  async prepare(page, ctx) {
    await listLayout(page);
    await open(page, `/bao-cao-dong/duyet/tong-hop/${ctx.state.periodId}`, 'btn-finalize');
  },
  steps: [
    { say: 'Cuối cùng, người quản lý chốt kỳ báo cáo.', during: (page) => hold(page, 2500) },
    {
      say: 'Bấm Chốt kỳ, rồi xác nhận.',
      async during(page) {
        page.on('dialog', (dialog) => dialog.accept());
        await click(page, 'btn-finalize', { after: 900 });
        await page.getByTestId('finalized-badge').waitFor({ timeout: 30000 });
      },
    },
    {
      say: 'Kỳ đã chốt. Không ai sửa được số liệu nữa.',
      async during(page) {
        await frame(page, 'finalized-badge', 2000);
        await page.locator('[data-testid^="btn-official-file-download-"]').first().waitFor({ timeout: 120000 });
      },
    },
    {
      say: 'Hệ thống tự tạo tệp chính thức của kỳ. Bấm Tải về.',
      async during(page, ctx) {
        await frame(page, 'official-file-panel', 1500);
        const download = page.waitForEvent('download', { timeout: 60000 });
        await click(page, page.locator('[data-testid^="btn-official-file-download-"]').first(), { after: 900 });
        await (await download).saveAs(path.join(ctx.dir, 'tep-chinh-thuc.xlsx'));
      },
    },
    { say: 'Tệp gồm một trang tổng hợp, và một trang cho mỗi tổ.', during: (page) => hold(page, 2500) },
  ],
};

// ── the three parts: an overview card, the scenes, a recap card ─────────────────────────────────────────────
// The scenes of all three are recorded in ONE folder: they follow each other on the same database.
const WORK_SLUG = '01-bao-cao-dong-ban-ghi';
const ZOOM = 1.2;
const overview = (id, title, lines) => ({
  id, card: { kicker: 'Trong clip này', title, lines },
  say: [`Trong clip này, anh chị sẽ học ${lines.length === 3 ? 'ba' : 'bốn'} việc.`, ...lines.map((line) => `${line}.`)],
});
const recap = (id, lines) => ({
  id, card: { kicker: 'Tóm tắt', title: 'Anh chị vừa học', lines },
  say: ['Tóm tắt lại.', ...lines.map((line) => `${line}.`), 'Hướng dẫn bằng chữ nằm cùng thư mục với video này.'],
});

const A = ['Tạo một tổ chỉ dùng để làm báo cáo', 'Tạo nhóm quyền chỉ để báo cáo', 'Gán nhóm quyền cho tổ', 'Kiểm tra bằng tài khoản thành viên'];
export const clip01a = {
  slug: '01a-tao-to-va-nhom-quyen-chi-de-bao-cao',
  title: '01a — Tạo tổ và nhóm quyền chỉ để báo cáo',
  workSlug: WORK_SLUG,
  zoom: ZOOM,
  scenes: [overview('01a-mo-dau', 'Tạo tổ và nhóm quyền chỉ để báo cáo', A), sceneTeam, sceneTemplate, sceneAssign, sceneMember, recap('01a-tom-tat', A)],
};

const B = ['Lấy danh sách tiêu chí từ một tệp Excel', 'Chọn tổ phải nộp và người nhập', 'Chọn tiêu chí cho từng tổ, rồi xuất bản'];
export const clip01b = {
  slug: '01b-tao-bao-cao-va-chon-tieu-chi-cho-tung-to',
  title: '01b — Tạo báo cáo và chọn tiêu chí cho từng tổ',
  workSlug: WORK_SLUG,
  zoom: ZOOM,
  scenes: [overview('01b-mo-dau', 'Tạo báo cáo và chọn tiêu chí cho từng tổ', B), sceneSetUp, recap('01b-tom-tat', B)],
};

const C = ['Tổ nhập số liệu và nộp', 'Người quản lý duyệt và xem tổng hợp', 'Tạo báo cáo tuỳ chọn và xuất Excel', 'Chốt kỳ và tải tệp chính thức'];
export const clip01c = {
  slug: '01c-nhap-so-lieu-tong-hop-va-xuat-bao-cao',
  title: '01c — Nhập số liệu, tổng hợp và xuất báo cáo',
  workSlug: WORK_SLUG,
  zoom: ZOOM,
  scenes: [overview('01c-mo-dau', 'Nhập số liệu, tổng hợp và xuất báo cáo', C), sceneEntry, sceneReview, sceneCustom, sceneClose, recap('01c-tom-tat', C)],
};

/** The whole recording as one board: only for recording the scenes in order (`record-seq.sh`), never published. */
export default {
  slug: WORK_SLUG,
  title: 'Tổ, nhóm quyền và Báo cáo động',
  zoom: ZOOM,
  scenes: [sceneTeam, sceneTemplate, sceneAssign, sceneMember, sceneSetUp, sceneEntry, sceneReview, sceneCustom, sceneClose],
};
