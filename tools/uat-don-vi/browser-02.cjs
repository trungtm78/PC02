/** DVX-02: processing results and their history (popup S-02, form S-03), AC-12..AC-23. */
const UNIT7 = 'Tổ công tác Số 7';
const vnTime = () => new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false });

module.exports = async (k) => {
  const { L, data, as, id, has, appears, textOf, list, openPopup, report, layout, slow, scenario, api, go } = k;
  const entries = (page) => page.locator('[data-testid^="result-entry-"]');

  await scenario('DVX-02-01', async (t) => {
    const p = await data.given('R1', UNIT7);
    const page = await as('t7a');
    await list(page);
    t.ok('popup opens from "Nhập kết quả"', await openPopup(page, p));
    const title = await textOf(page.getByRole('dialog'));
    t.ok('popup names the code and sender', title.includes('Kết quả xử lý, đơn') && title.includes(p.senderName));
    t.ok('input empty', (await id(page, 'o-ket-qua-xu-ly').inputValue()) === '');
    t.ok('"Chưa có lần báo cáo nào"', await appears(page.getByText('Chưa có lần báo cáo nào')));
    t.ok('note "Đã lưu thì không sửa, không xoá được"', await appears(page.getByText('Đã lưu thì không sửa, không xoá được', { exact: false })));
    await layout(t, page, 'result popup');
    const undo = await slow(page, '**/results');
    await id(page, 'o-ket-qua-xu-ly').fill('Đã mời làm việc ngày 05/01/2027');
    const before = vnTime();
    await id(page, 'btn-luu-ket-qua').click();
    t.ok('QR-03 save disabled and busy while saving', (await id(page, 'btn-luu-ket-qua').isDisabled()) && /Đang lưu/.test(await id(page, 'btn-luu-ket-qua').innerText()));
    await appears(id(page, 'da-luu-ket-qua'));
    await undo();
    const said = await textOf(id(page, 'da-luu-ket-qua'));
    t.ok('"Đã lưu kết quả lúc HH:mm"', said === `Đã lưu kết quả lúc ${before}` || said === `Đã lưu kết quả lúc ${vnTime()}`, said);
    const line = await textOf(entries(page).first());
    t.ok('history line: date time, content, person, unit', /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(line) && line.includes('Đã mời làm việc') && line.includes(UNIT7), line);
    t.ok('input empty again, popup still open', (await id(page, 'o-ket-qua-xu-ly').inputValue()) === '' && (await has(page, 'modal-ket-qua-xu-ly')));
    const behind = await textOf(k.rowOf(page, p));
    t.ok('row behind already shows the result and the time', behind.includes('Đã mời làm việc') && /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(behind));
    await id(page, 'btn-dong-ket-qua').click();
    await openPopup(page, p);
    t.ok('second report saved', await report(page, 'Dòng một UATDV\nDòng hai UATDV'));
    await appears(entries(page).nth(1));
    t.ok('two entries, newest first, line breaks kept', (await entries(page).count()) === 2 && (await entries(page).first().innerText()).includes('Dòng một UATDV\nDòng hai UATDV'));
    t.ok('no edit or delete control on an entry (BR-08)', (await entries(page).locator('button, a').count()) === 0);
    await id(page, 'btn-dong-ket-qua').click();
    t.ok('column shows the latest', (await textOf(k.rowOf(page, p))).includes('Dòng một UATDV'));
  });

  await scenario('DVX-02-02', async (t) => {
    const p = await data.given('R2', UNIT7);
    const page = await as('t7a');
    await list(page);
    await openPopup(page, p);
    const box = id(page, 'o-ket-qua-xu-ly');
    const save = id(page, 'btn-luu-ket-qua');
    t.ok('empty: save disabled', await save.isDisabled());
    t.ok('required mark before sending (QR-18)', (await page.locator('label[for="petition-result-input"]').innerText()).includes('*'));
    await box.fill('   ');
    t.ok('spaces: save disabled', await save.isDisabled());
    await box.fill('x'.repeat(5001));
    t.ok('5001: said next to the field, save disabled', (await save.isDisabled()) && /quá/.test(await textOf(id(page, 'dem-ky-tu-ket-qua'))), await textOf(id(page, 'dem-ky-tu-ket-qua')));
    await layout(t, page, 'popup too long');
    await box.fill('x'.repeat(5000));
    t.ok('5000 accepted', await save.isEnabled());
    const codes = [];
    for (const content of ['', '   ', 'y'.repeat(5000), 'y'.repeat(5001)]) codes.push((await api.call('t7a', 'POST', `/petitions/${p.id}/results`, { content })).status);
    t.ok('server 400,400,accept,400', codes[0] === 400 && codes[1] === 400 && codes[2] === 201 && codes[3] === 400, codes.join(','));
    const n = (await k.pg.query('SELECT count(*)::int AS n FROM petition_result_entries WHERE "petitionId" = $1', [p.id])).rows[0].n;
    t.ok('exactly one entry added', n === 1, n);
  });

  await scenario('DVX-02-05', async (t) => {
    const p = await data.reported('R5', 3);
    const page = await as('d1b');
    const count = async (x) => (await k.pg.query('SELECT count(*)::int AS n FROM petition_result_entries WHERE "petitionId" = $1', [x.id])).rows[0].n;
    const save = async () => {
      await id(page, 'btn-save-top-main').click();
      await page.waitForURL((u) => u.pathname === '/petitions', { timeout: 15000 });
    };
    await go(page, `/petitions/${p.id}/edit`);
    await appears(id(page, 'field-ketQuaXuLyKhac'));
    await k.appears(page.locator('[data-testid="field-ketQuaXuLyKhac"]:not(:empty)'), 3000);
    await L.sleep(800);
    await id(page, 'field-ketQuaXuLyKhac').fill('Kết quả sửa trong form UATDV');
    await save();
    t.ok('edit in form: 4 entries', (await count(p)) === 4, await count(p));
    const last = (await data.history(p, 'ql')).body;
    t.ok('new entry entered by d1b', JSON.stringify(L.d({ body: last })).includes('d1b'));
    await go(page, `/petitions/${p.id}/edit`);
    await appears(id(page, 'field-notes'));
    await L.sleep(800);
    await (await k.show(page, 'field-notes')).fill('Ghi chú UATDV');
    await save();
    t.ok('only notes changed: still 4', (await count(p)) === 4, await count(p));
    const withResult = await data.given('R5c', UNIT7, 'd1b', { ketQuaXuLyKhac: 'Có sẵn UATDV' });
    t.ok('created with a result: 1 entry', (await count(withResult)) === 1, await count(withResult));
    t.note('creation with a result sent through the API (adapter)');
  });

  await scenario('DVX-02-06', async (t) => {
    const p = await data.reported('R6', 3);
    const page = await as('d1b');
    await go(page, `/petitions/${p.id}/edit`);
    await appears(id(page, 'field-ketQuaXuLyKhac'));
    await L.sleep(1000);
    const before = (await data.detail(p)).updatedAt;
    await id(page, 'field-ketQuaXuLyKhac').fill('');
    await (await k.show(page, 'field-notes')).fill('Ghi chú giữ lại UATDV');
    await id(page, 'btn-save-top-main').click();
    t.ok('refused next to the cell', await appears(id(page, 'loi-field-ketQuaXuLyKhac')));
    const msg = await textOf(id(page, 'loi-field-ketQuaXuLyKhac'));
    t.ok('message says how: enter a correction', /đính chính/.test(msg), msg);
    t.ok('other typing kept', (await (await k.show(page, 'field-notes')).inputValue()) === 'Ghi chú giữ lại UATDV');
    t.ok('petition unchanged', (await data.detail(p)).updatedAt === before);
    await layout(t, page, 'form refused');
  });

  await scenario('DVX-02-08', async (t) => {
    const text = `Đoạn UATDV ${'abc '.repeat(72)}`.trim();
    const p = await data.given('R8', UNIT7);
    const page = await as('t7a');
    await list(page);
    await openPopup(page, p);
    await appears(page.getByText('Chưa có lần báo cáo nào'));
    await id(page, 'o-ket-qua-xu-ly').fill(text);
    await page.context().setOffline(true);
    await id(page, 'btn-luu-ket-qua').click();
    t.ok('offline: error said, text kept', (await appears(id(page, 'loi-ket-qua-xu-ly'))) && (await id(page, 'o-ket-qua-xu-ly').inputValue()) === text, await textOf(id(page, 'loi-ket-qua-xu-ly')));
    await page.context().setOffline(false);
    await id(page, 'btn-luu-ket-qua').click();
    await appears(id(page, 'da-luu-ket-qua'));
    const count = async () => (await k.pg.query('SELECT count(*)::int AS n FROM petition_result_entries WHERE "petitionId" = $1', [p.id])).rows[0].n;
    t.ok('back online: exactly one entry', (await count()) === 1, await count());

    await id(page, 'o-ket-qua-xu-ly').fill('Chữ khi mất quyền UATDV');
    const moved = await data.edit(p, 'd1b', { donViGiaiQuyet: 'Tổ công tác Số 8', huongXuLy: 'GIAO_DON' });
    await id(page, 'btn-luu-ket-qua').click();
    const err = (await appears(id(page, 'loi-ket-qua-xu-ly'))) ? await textOf(id(page, 'loi-ket-qua-xu-ly')) : '';
    t.ok('moved to unit 8: "no longer allowed", text kept', moved.status === 200 && /không còn quyền/.test(err) && (await id(page, 'o-ket-qua-xu-ly').inputValue()) === 'Chữ khi mất quyền UATDV', `${moved.status} ${err}`);

    page.dismissNext = true;
    page.lastDialog = '';
    await id(page, 'btn-dong-ket-qua').click();
    t.ok('close asks first and stays on refusal', /chưa được lưu/.test(page.lastDialog) && (await has(page, 'modal-ket-qua-xu-ly')), page.lastDialog);
    page.dismissNext = false;
    await id(page, 'btn-dong-ket-qua').click();

    const q = await data.given('R8b', UNIT7);
    await list(page);
    await openPopup(page, q);
    await id(page, 'o-ket-qua-xu-ly').fill('Chữ dở khi hết phiên UATDV');
    await page.route('**/api/v1/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"success":false,"message":"Unauthorized"}' }));
    await id(page, 'btn-luu-ket-qua').click();
    t.ok('session ended: sent to login', await page.waitForURL(/\/login/, { timeout: 10000 }).then(() => true, () => false), new URL(page.url()).pathname);
    await page.unroute('**/api/v1/**');
    await page.locator('#username').fill(L.username('t7a'));
    await page.locator('#password').fill(k.state.password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
    await L.sleep(1500);
    t.note(`after sign-in: ${new URL(page.url()).pathname}`);
    await list(page);
    await openPopup(page, q);
    t.ok('typed text restored after sign-in', (await id(page, 'o-ket-qua-xu-ly').inputValue()) === 'Chữ dở khi hết phiên UATDV');
    await id(page, 'btn-dong-ket-qua').click();
  });

  await scenario('DVX-02-10', async (t) => {
    const p = await data.reported('R10', 3);
    await L.overrides(api, 'cp', {});
    const units = L.d(await api.call('ql', 'GET', '/admin/users/uatdv-u-cp/data-access'));
    const saved = await api.call('ql', 'PUT', '/admin/users/uatdv-u-cp/data-access', { version: units?.version, view: [L.UNIT.t7], update: [] });
    t.ok('set-up: cp may view unit 7', saved.status === 200, L.brief(saved));
    await L.sleep(5200);
    const page = await as('cp');
    await list(page);
    const row = await textOf(k.rowOf(page, p));
    const byApi = (await data.list('cp')).some((r) => r.id === p.id);
    const now = L.d(await api.call('ql', 'GET', '/admin/users/uatdv-u-cp/data-access'));
    t.ok('list shows the result text', row.includes('Báo cáo 3'), `row "${row.slice(0, 40)}", API list has it ${byApi}, units viewed ${now?.units?.filter((u) => u.view).length}`);
    t.ok('no report button on the row', !(await has(page, `o-ket-qua-${p.id}`)));
    await id(page, `lich-su-ket-qua-${p.id}`).click();
    await appears(id(page, 'result-history'));
    await appears(page.locator('[data-testid^="result-entry-"]'));
    t.ok('history readable, no input, no save', (await page.locator('[data-testid^="result-entry-"]').count()) === 3 && !(await has(page, 'o-ket-qua-xu-ly')) && !(await has(page, 'btn-luu-ket-qua')));
    await layout(t, page, 'history read-only');
    await id(page, 'btn-dong-ket-qua').click();
    await go(page, `/petitions/${p.id}`);
    t.ok('"Bạn chỉ được xem đơn này"', await appears(page.getByText('Bạn chỉ được xem đơn này')));
    t.ok('no report button on the form', !(await has(page, 'btn-nhap-ket-qua')));
    const res = await api.call('cp', 'POST', `/petitions/${p.id}/results`, { content: 'không được UATDV' });
    t.ok('direct POST 403', res.status === 403, L.brief(res));
  });

  await scenario('DVX-02-11', async (t) => {
    const found = L.readState().fixtures?.['D-T7-200'];
    const page = await as('t7a');
    await list(page, found.senderName);
    const t0 = Date.now();
    await openPopup(page, found);
    await appears(page.locator('[data-testid^="result-entry-"]'));
    const ms = Date.now() - t0;
    const n = () => page.locator('[data-testid^="result-entry-"]').count();
    t.ok('first page 20 entries within 1 s', (await n()) === 20 && ms <= 1000, `${await n()} entries in ${ms} ms`);
    for (let i = 0; i < 12 && (await has(page, 'result-history-more')); i += 1) {
      const had = await n();
      await id(page, 'result-history-more').click();
      await page.waitForFunction((h) => document.querySelectorAll('[data-testid^="result-entry-"]').length > h, had).catch(() => {});
    }
    const ids = await page.locator('[data-testid^="result-entry-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
    const stored = (await k.pg.query('SELECT count(*)::int AS n FROM petition_result_entries WHERE "petitionId" = $1', [found.id])).rows[0].n;
    t.ok('all entries, none twice', ids.length === stored && new Set(ids).size === ids.length && stored >= 200, `${ids.length}/${stored}`);
    await layout(t, page, 'long history');
    await id(page, 'btn-dong-ket-qua').click();
  });

  await scenario('DVX-02-13', async (t) => {
    const p = await data.given('R13', UNIT7);
    const page = await as('d1b');
    await go(page, `/petitions/${p.id}/edit`);
    await appears(id(page, 'field-notes'));
    await L.sleep(1000);
    const r = await data.report(p, 't7a', 'Tổ 7 báo cáo trong lúc mở form UATDV');
    await (await k.show(page, 'field-notes')).fill('Ghi chú của Đội 1 UATDV');
    await id(page, 'btn-save-top-main').click();
    const told = id(page, 'petition-conflict').or(id(page, 'validation-errors')).first();
    const said = (await appears(told)) ? await textOf(told) : '';
    t.ok('told the petition was changed by someone else', r.status === 201 && /người (dùng )?khác|đã được (chỉnh sửa|thay đổi|cập nhật)/.test(said), said || `report ${r.status}`);
    t.ok('typed text kept', (await (await k.show(page, 'field-notes')).inputValue()) === 'Ghi chú của Đội 1 UATDV');
    t.ok('unit 7 result intact', (await data.detail(p)).ketQuaXuLyKhac === 'Tổ 7 báo cáo trong lúc mở form UATDV');
  });
};
