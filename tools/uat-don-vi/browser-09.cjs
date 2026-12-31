/** DVX-09: the five journeys J-01..J-05, every step by clicking where the scenario says so. */
const UNIT7 = 'Tổ công tác Số 7';
const UNIT8 = 'Tổ công tác Số 8';

module.exports = async (k) => {
  const { L, data, as, id, has, appears, textOf, list, rowOf, openPopup, report, layout, scenario, api, go } = k;
  const entries = (page) => page.locator('[data-testid^="result-entry-"]');
  const today = () => new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' });
  /** Opens a screen by clicking in the sidebar, opening its group first; false when only the address reaches it. */
  const menuTo = async (page, path, group) => {
    const link = page.locator(`a[href="${path}"]`).first();
    if (!(await link.isVisible().catch(() => false))) {
      await page.locator('aside button, nav button').filter({ hasText: group }).first().click({ timeout: 4000 }).catch(() => {});
      await L.sleep(500);
    }
    const clicked = await link.click({ timeout: 4000 }).then(() => true, () => false);
    if (!clicked) await go(page, path);
    return clicked;
  };
  const save = async (page) => {
    await id(page, 'btn-save-top-main').click();
    return page.waitForURL((u) => u.pathname === '/petitions', { timeout: 15000 }).then(() => true, () => false);
  };
  const pick = async (page, testId, text) => {
    await id(page, `${testId}-trigger`).click();
    if (text) await id(page, `${testId}-search`).fill(text);
    const options = page.locator(`[data-testid^="${testId}-option-"]`);
    await (text ? options.filter({ hasText: text }) : options).first().click();
  };
  /** Fills the create form; returns the sentence under the unit cell. */
  const create = async (page, sender, unit) => {
    await appears(id(page, 'field-senderName'), 15000);
    await L.sleep(1000);
    await id(page, 'field-senderName').locator('input').or(id(page, 'field-senderName')).first().fill(sender);
    await page.keyboard.press('Escape');
    await id(page, 'field-senderAddress').locator('input, textarea').or(id(page, 'field-senderAddress')).first().fill('1 Đường UATDV');
    await page.keyboard.press('Escape');
    await pick(page, 'field-crimeChinhId');
    let line = '';
    if (unit) {
      await id(page, 'field-huongXuLy-GIAO_DON').check().catch(async () => id(page, 'field-huongXuLy-GIAO_DON').click());
      await pick(page, 'field-donViGiaiQuyet', unit);
      line = await textOf(id(page, 'he-qua-don-vi-xu-ly'));
    }
    await id(page, 'field-detailContent').fill(`Nội dung UATDV ${data.run}`);
    return line;
  };
  const petitionOf = async (sender) => {
    const row = (await k.pg.query('SELECT id, stt FROM petitions WHERE "senderName" = $1 AND "deletedAt" IS NULL', [sender])).rows[0];
    return row ? { ...row, senderName: sender } : null;
  };

  await scenario('DVX-09-01', async (t) => {
    const read = await data.given('J1', UNIT7);
    const other = await data.reported('J1-3', 3);
    // Its three reports were made before today, as D-T7-3 of the sample set.
    await k.pg.query(`UPDATE petitions SET "ketQuaBaoCaoLuc" = "ketQuaBaoCaoLuc" - interval '2 days' WHERE id = $1`, [other.id]);
    const username = L.username('t7b');
    const old = (await k.pg.query('SELECT "passwordHash" FROM users WHERE username = $1', [username])).rows[0].passwordHash;
    await k.pg.query('UPDATE users SET "mustChangePassword" = true WHERE username = $1', [username]);
    const own = await k.fresh('j1');
    k.people.j1 = own;
    const page = own.page;
    try {
      await page.goto(`${k.WEB}/login`);
      await page.locator('#username').fill(username);
      await page.locator('#password').fill(k.state.password);
      await page.locator('button[type=submit]').click();
      await page.waitForURL(/first-login-change-password/, { timeout: 15000 });
      const next = `Uat-${data.run}-Moi!9a`;
      await page.locator('#new-password').fill(next);
      await page.locator('#confirm-password').fill(next);
      await page.locator('button[type=submit]').click();
      await page.waitForURL((u) => !/login|first-login/.test(u.pathname), { timeout: 15000 });
      await L.sleep(2000);
      const menu = await page.locator('aside, nav').first().innerText();
      t.ok('menu offers no administration', !/Quản lý người dùng|Phân quyền|Quản lý tổ|Nhật ký/i.test(menu), menu.replace(/\s+/g, ' ').slice(0, 200));
      t.ok('Đơn thư reached from the menu', await menuTo(page, '/petitions', /Đơn thư/));
      await list(page, data.run);
      await layout(t, page, 'unit list');
      t.ok('the two petitions of the run for unit 7', (await rowOf(page, read).count()) === 1 && (await rowOf(page, other).count()) === 1);
      await rowOf(page, read).locator('td').nth(2).click();
      if (!page.url().includes(read.id)) await id(page, `btn-view-${read.id}`).click();
      t.ok('form locked with the explanation', await appears(id(page, 'bang-chi-xem')));
      await id(page, 'btn-nhap-ket-qua').click();
      await appears(id(page, 'modal-ket-qua-xu-ly'));
      t.ok('popup of this petition', (await textOf(page.getByRole('dialog'))).includes(read.senderName));
      t.ok('report 1 saved with the time', await report(page, 'Đợt 1 UATDV'), await textOf(id(page, 'da-luu-ket-qua')));
      await id(page, 'btn-mo-tai-len').click();
      await page.locator('input[type=file]').first().setInputFiles({ name: 'Biên bản làm việc.pdf', mimeType: 'application/pdf', buffer: L.PDF });
      await id(page, 'btn-tai-len').click();
      t.ok('file shows at once with its name', await appears(page.getByRole('dialog').getByText('Biên bản làm việc', { exact: false }), 15000));
      await layout(t, page, 'popup with file');
      await id(page, 'btn-dong-ket-qua').click();
      await list(page, data.run);
      await openPopup(page, other);
      await id(page, 'o-ket-qua-xu-ly').fill('Gõ dở UATDV');
      page.dismissNext = true;
      page.lastDialog = '';
      await id(page, 'btn-dong-ket-qua').click();
      t.ok('asked before losing the text', /chưa được lưu/.test(page.lastDialog) && (await has(page, 'modal-ket-qua-xu-ly')));
      page.dismissNext = false;
      await id(page, 'btn-dong-ket-qua').click();
      const n = (await k.pg.query('SELECT count(*)::int AS n FROM petition_result_entries WHERE "petitionId" = $1', [other.id])).rows[0].n;
      t.ok('discarded: still 3 entries', n === 3, n);
      await openPopup(page, read);
      await report(page, 'Đợt 2 UATDV');
      await appears(entries(page).nth(1));
      t.ok('newest on top, old lines without edit', (await entries(page).first().innerText()).includes('Đợt 2') && (await entries(page).locator('button').count()) === 0);
      await id(page, 'btn-dong-ket-qua').click();
      const box = page.getByRole('combobox', { name: 'Tìm kiếm trong danh sách' });
      await list(page, data.run);
      await box.fill(today());
      const option = page.getByRole('option').filter({ hasText: 'Thời điểm báo cáo' }).first();
      t.ok('search offers "Thời điểm báo cáo"', await appears(option, 5000));
      await option.click().catch(() => {});
      await L.sleep(2000);
      const found = [await rowOf(page, read).count(), await rowOf(page, other).count()];
      t.ok('finds the petition reported today, not the one reported earlier', found[0] === 1 && found[1] === 0, found.join(','));
    } finally {
      await k.pg.query('UPDATE users SET "passwordHash" = $1, "mustChangePassword" = false WHERE username = $2', [old, username]);
    }
  });
  if (k.people.j1) {
    await k.people.j1.context.close();
    delete k.people.j1;
  }

  await scenario('DVX-09-02', async (t) => {
    const sender = `J2 UATDV ${data.run}`;
    const listed = (await api.call('d1b', 'GET', '/teams/options')).status;
    t.ok('d1b (the persona) can load the unit list of "Đơn vị xử lý"', listed === 200, listed);
    const d1b = await as('d1b');
    await list(d1b, data.run);
    await d1b.getByRole('button', { name: /Tạo mới|Tạo đơn thư mới/ }).first().click();
    const line = await create(d1b, sender, UNIT7);
    t.ok('consequence sentence names the unit', line === `${UNIT7} sẽ thấy đơn này`, line);
    await layout(t, d1b, 'create form');
    t.ok('saved and back on the list', await save(d1b), await textOf(id(d1b, 'validation-errors')));
    const p = await petitionOf(sender);
    t.ok('petition stored', !!p);
    await data.report(p, 't7a', 'Báo cáo của Tổ 7 cho Đội 1 UATDV');
    await list(d1b, data.run);
    const title = d1b.locator('thead th').filter({ hasText: 'Thời điểm báo cáo' });
    await ((await title.locator('button').count()) ? title.locator('button').first() : title).click();
    await L.sleep(1500);
    const row = await textOf(rowOf(d1b, p));
    t.ok('row has content and report time', row.includes('Báo cáo của Tổ 7') && /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(row));
    // d1b may edit this petition: the history opens with the pencil of the result cell.
    await openPopup(d1b, p);
    await appears(entries(d1b));
    const who = await textOf(entries(d1b).first());
    t.ok('history says who and which unit', who.includes(UNIT7) && who.includes(','), who);
    await id(d1b, 'btn-dong-ket-qua').click();
    const address = new URL(d1b.url()).search;
    await id(d1b, `btn-edit-${p.id}`).click();
    await appears(id(d1b, 'field-notes'));
    await L.sleep(1000);
    await pick(d1b, 'field-donViGiaiQuyet', UNIT8);
    t.ok('saved after the unit change', await save(d1b), await textOf(id(d1b, 'validation-errors')));
    await appears(d1b.locator('tbody tr'));
    await L.sleep(1500);
    t.ok('search and sort kept (QR-24)', new URL(d1b.url()).search === address, `${new URL(d1b.url()).search} / ${address}`);
    t.ok('d1b still sees it, unit 8', (await textOf(rowOf(d1b, p))).includes(UNIT8));
    await list(d1b, data.run);
    const rows = await k.exported(d1b, d1b.getByRole('button', { name: /Xuất Excel \(đang xem\)/ }));
    const head = rows.find((r) => r.some((c) => /^Thời điểm báo cáo/i.test(c))) ?? [];
    const line2 = rows.find((r) => r.some((c) => c.includes(sender))) ?? [];
    const i = head.findIndex((c) => /^Thời điểm báo cáo/i.test(c));
    t.ok('Excel time column correct', i >= 0 && /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(line2[i] ?? ''), line2[i]);
  });

  await scenario('DVX-09-03', async (t) => {
    await L.overrides(api, 'cp', {});
    const reset = L.d(await api.call('ql', 'GET', '/admin/users/uatdv-u-cp/data-access'));
    await api.call('ql', 'PUT', '/admin/users/uatdv-u-cp/data-access', { version: reset.version, view: [], update: [] });
    // As the column stores it (the database default writes the session's clock).
    const started = (await k.pg.query(`SELECT to_char(max("createdAt"), 'YYYY-MM-DD HH24:MI:SS.MS') AS t FROM audit_logs`)).rows[0].t;
    await L.sleep(5200);
    const g4 = await data.given('J3', 'Đội 4');
    const ql = await as('ql');
    await go(ql, '/dashboard');
    await appears(ql.locator('aside, nav'));
    await L.sleep(1500);
    t.ok('user management reached from the menu', await menuTo(ql, '/nguoi-dung', /^\s*Quản trị/));
    const search = ql.getByRole('combobox', { name: 'Tìm kiếm trong danh sách' });
    if (await appears(search, 5000)) {
      await search.fill(L.username('cp'));
      await search.press('Enter');
    } else await ql.getByPlaceholder(/Tìm kiếm theo mã/).fill(L.username('cp'));
    await appears(id(ql, 'btn-data-access-uatdv-u-cp'), 10000);
    await id(ql, 'btn-data-access-uatdv-u-cp').click();
    await appears(id(ql, 'data-access-counts'), 10000);
    const own = await textOf(id(ql, 'data-access-own-units'));
    const names = (await ql.getByRole('dialog').locator('tbody th').allInnerTexts()).map((s) => s.trim());
    t.ok('own unit Đội 3 shown and not offered', own.includes('Đội 3') && !names.some((n) => n.startsWith('Đội 3')), own);
    await ql.getByRole('checkbox', { name: /cột Xem$/ }).check();
    await ql.getByRole('checkbox', { name: /^Cập nhật Đội 4( \(TT\))?$/ }).check();
    await id(ql, 'data-access-save').click();
    await appears(id(ql, 'data-access-saved'));
    const toast = await textOf(id(ql, 'data-access-saved'));
    t.ok('toast names the numbers', toast.includes(`xem ${names.length}, cập nhật 1`), toast);
    await L.sleep(5200);
    const cp = await as('cp');
    await list(cp, data.run);
    t.ok('cp sees the Đội 4 petition and may report', (await rowOf(cp, g4).count()) === 1 && (await has(cp, `o-ket-qua-${g4.id}`)));
    await openDialogAgain(ql);
    await ql.getByRole('checkbox', { name: /^Cập nhật Đội 4( \(TT\))?$/ }).uncheck();
    await id(ql, 'data-access-save').click();
    await appears(id(ql, 'data-access-saved'));
    await L.sleep(5200);
    await list(cp, data.run);
    t.ok('report button gone', (await rowOf(cp, g4).count()) === 1 && !(await has(cp, `o-ket-qua-${g4.id}`)));
    await go(ql, '/activity-log');
    await L.sleep(3000);
    const log = await ql.locator('main, body').first().innerText();
    const audit = (await k.pg.query(`SELECT count(*)::int AS n FROM audit_logs WHERE "subjectId" = 'uatdv-u-cp' AND action = 'USER_DATA_ACCESS_SAVED' AND "createdAt" > $1::timestamp`, [started])).rows[0].n;
    t.ok('two audit rows stored', audit === 2, audit);
    const row = await textOf(ql.locator('tbody tr').filter({ hasText: /data access|quyền dữ liệu/i }));
    t.ok('log screen shows the row with who did it and the person granted', row.includes('UATDV ql') && row.includes('UATDV cp'), row);
    t.ok('QR-32 the action is named in Vietnamese', /quyền dữ liệu/i.test(row), row);
    const shownAt = /(\d{2}):(\d{2}):\d{2}/.exec(row);
    const vn = new Date(Date.now() + 7 * 3600000);
    const apart = shownAt ? Math.abs(Number(shownAt[1]) * 60 + Number(shownAt[2]) - (vn.getUTCHours() * 60 + vn.getUTCMinutes())) : null;
    t.ok('QR-30 the time shown is Vietnam time', apart !== null && apart <= 10, `${shownAt?.[0]}, ${apart} minutes from now`);
    const end = L.d(await api.call('ql', 'GET', '/admin/users/uatdv-u-cp/data-access'));
    await api.call('ql', 'PUT', '/admin/users/uatdv-u-cp/data-access', { version: end.version, view: [], update: [] });

    async function openDialogAgain(page) {
      if (await has(page, 'data-access-saved')) await id(page, 'data-access-saved').locator('button').click();
      await id(page, 'btn-data-access-uatdv-u-cp').click();
      await appears(id(page, 'data-access-counts'), 10000);
    }
  });

  await scenario('DVX-09-04', async (t) => {
    const kit = await k.wards();
    const w = await kit.make('J4');
    const ph = await as('ph');
    const openW = async (page, edit) => {
      await go(page, `/ho-so-phan-cong/${w.id}${edit ? '/edit' : ''}`);
      await appears(id(page, 'ward-contacts'), 15000);
      await L.sleep(800);
    };
    const click = async (page, name) => id(page, name).or(id(page, `${name}-top`)).first().click();
    await openW(ph, true);
    await id(ph, 'ward-chief-name').fill('Trần Trưởng Phường UATDV');
    await id(ph, 'ward-chief-phone').fill('0903123456');
    await click(ph, 'ward-save-draft');
    await L.sleep(2000);
    await ph.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await k.signIn(ph, L.username('ph'), k.state.password);
    await openW(ph, true);
    t.ok('draft intact after signing in again', (await id(ph, 'ward-chief-name').inputValue()) === 'Trần Trưởng Phường UATDV' && (await id(ph, 'ward-chief-phone').inputValue()) === '0903123456');
    await click(ph, 'ward-submit');
    if (await appears(id(ph, 'modal-confirm-btn'), 2000)) await id(ph, 'modal-confirm-btn').click();
    await L.sleep(2500);
    await openW(ph, false);
    t.ok('status submitted (badge "Chờ duyệt")', /Đã trình|Chờ duyệt/.test(await textOf(id(ph, 'ward-status'))), await textOf(id(ph, 'ward-status')));
    const td = await as('td');
    await openW(td, false);
    t.ok('reviewer sees chief and phone', (await textOf(id(td, 'ward-contacts'))).includes('0903123456'));
    if (await has(td, 'ward-assigned-investigator-trigger')) {
      await id(td, 'ward-assigned-investigator-trigger').click();
      await td.locator('[data-testid^="ward-assigned-investigator-option-"]').first().click();
    }
    await id(td, 'ward-approve').click();
    if (await appears(id(td, 'modal-confirm-btn'), 2000)) await id(td, 'modal-confirm-btn').click();
    await L.sleep(3000);
    await openW(td, false);
    t.ok('approved', (await textOf(id(td, 'ward-status'))).includes('Đã duyệt'), await textOf(id(td, 'ward-status')));
    await openW(ph, false);
    await id(ph, 'ward-contacts-update').click();
    await id(ph, 'ward-contacts-wardOfficerName').fill('Điều tra viên phường UATDV');
    await id(ph, 'ward-contacts-wardOfficerPhone').fill('0911222333');
    await id(ph, 'ward-contacts-save').click();
    await appears(id(ph, 'ward-contacts-updated'), 10000);
    t.ok('new value, who changed it, still approved', (await textOf(id(ph, 'ward-contacts'))).includes('0911222333') && (await textOf(id(ph, 'ward-status'))).includes('Đã duyệt'), await textOf(id(ph, 'ward-contacts-updated')));
    await openW(td, false);
    const link = id(td, 'ward-contacts').locator('a[href="tel:0911222333"]');
    t.ok('number is a call link', (await link.count()) === 1);
    await layout(t, td, 'approved request');
  });

  await scenario('DVX-09-05', async (t) => {
    const g4 = await data.given('J5', 'Đội 4');
    const first = `J5a UATDV ${data.run}`;
    const second = `J5b UATDV ${data.run}`;
    const boss = await as('d4t');
    for (const sender of [first, second]) {
      await list(boss, data.run);
      await boss.getByRole('button', { name: /Tạo mới|Tạo đơn thư mới/ }).first().click();
      await create(boss, sender, null);
      t.ok(`created ${sender.slice(0, 3)}`, await save(boss), await textOf(id(boss, 'validation-errors')));
    }
    const a = await petitionOf(first);
    const b = await petitionOf(second);
    await list(boss, data.run);
    t.ok('new petitions in the list', (await rowOf(boss, a).count()) === 1 && (await rowOf(boss, b).count()) === 1);
    await id(boss, `btn-edit-${a.id}`).click();
    await appears(id(boss, 'field-detailContent'));
    await L.sleep(1000);
    await id(boss, 'field-detailContent').fill(`Nội dung đã sửa UATDV ${data.run}`);
    t.ok('edit saved', await save(boss), await textOf(id(boss, 'validation-errors')));
    await list(boss, data.run);
    await openPopup(boss, a);
    await report(boss, 'Kết quả của Đội 4 UATDV');
    await id(boss, 'btn-dong-ket-qua').click();
    const row = await textOf(rowOf(boss, a));
    t.ok('result and time at once', row.includes('Kết quả của Đội 4') && /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(row));
    await id(boss, `btn-delete-${b.id}`).or(id(boss, `btn-action-menu-${b.id}`)).first().click();
    if (!(await has(boss, 'delete-confirm-modal'))) await id(boss, `btn-delete-${b.id}`).click();
    const ask = await textOf(id(boss, 'delete-confirm-modal'));
    t.ok('confirmation names the petition', ask.includes(b.stt) || ask.includes(b.stt.replace(/^20/, '')), ask.slice(0, 120));
    if (await has(boss, 'input-ly-do-xoa')) await id(boss, 'input-ly-do-xoa').fill('Nhập nhầm UATDV');
    await id(boss, 'btn-confirm-delete').click();
    await rowOf(boss, b).waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    t.ok('left the list', (await rowOf(boss, b).count()) === 0);
    await go(boss, `/petitions/${g4.id}`);
    t.ok('petition given by Đội 1: read-only with "Nhập kết quả"', (await appears(id(boss, 'bang-chi-xem'))) && (await has(boss, 'btn-nhap-ket-qua')) && !(await has(boss, 'btn-sua-don')));
    const d4a = await as('d4a');
    await list(d4a, data.run);
    t.ok('d4a has "Sửa" on the first petition', await has(d4a, `btn-edit-${a.id}`));
  });
};
