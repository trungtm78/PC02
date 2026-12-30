/** DVX-04: "Quyền quản lý dữ liệu" (S-04), BR-15..BR-17, AC-28..AC-35. */
const CP = 'uatdv-u-cp';

module.exports = async (k) => {
  const { L, data, as, id, has, appears, textOf, list, rowOf, layout, slow, shot, scenario, api, go } = k;
  const read = async (who = CP) => L.d(await api.call('ql', 'GET', `/admin/users/${who}/data-access`));
  const put = async (view, update, who = CP) => api.call('ql', 'PUT', `/admin/users/${who}/data-access`, { version: (await read(who))?.version, view, update });
  const clear = async () => {
    await L.overrides(api, 'cp', {});
    const res = await put([], []);
    await L.sleep(5200);
    return res;
  };
  const users = async (page, username) => {
    await go(page, '/nguoi-dung');
    const search = page.getByRole('combobox', { name: 'Tìm kiếm trong danh sách' });
    await search.fill(username);
    await search.press('Enter');
    await appears(page.locator('tbody tr').filter({ hasText: `@${username}` }), 15000);
    await L.sleep(800);
  };
  const openDialog = async (page, userId) => {
    await users(page, userId === CP ? L.username('cp') : L.username('ql2'));
    await id(page, `btn-data-access-${userId}`).click();
    await appears(page.getByRole('dialog'));
    await appears(id(page, 'data-access-counts').or(page.getByText('Quản trị viên đã thấy toàn bộ')), 10000);
  };
  // Đội units are stored as "Đội N (TT)".
  const box = (page, column, unit) => page.getByRole('checkbox', { name: new RegExp(`^${column} ${unit}( \\(TT\\))?$`) });
  const counts = (page) => textOf(id(page, 'data-access-counts'));
  const save = async (page) => {
    await id(page, 'data-access-save').click();
    return appears(id(page, 'data-access-saved'));
  };
  const rowCount = async (who) => (await api.call(who, 'GET', `/petitions?${L.WIDE}&limit=1`)).body?.total;

  await scenario('DVX-04-01', async (t) => {
    await clear();
    const g4 = await data.given('G4', 'Đội 4');
    const own = await data.given('TAO4', 'Đội 4', 'd4t');
    const cp = await as('cp');
    await list(cp);
    t.ok('before: cp sees neither', (await rowOf(cp, g4).count()) + (await rowOf(cp, own).count()) === 0);
    const ql = await as('ql');
    await openDialog(ql, CP);
    const title = await textOf(ql.getByRole('dialog').locator('h2, h3').first());
    t.ok('title names the person', title.startsWith('Quyền quản lý dữ liệu của'), title);
    await layout(t, ql, 'data access dialog');
    await box(ql, 'Xem', 'Đội 4').check();
    const undo = await slow(ql, '**/data-access');
    await id(ql, 'data-access-save').click();
    t.ok('QR-03 save disabled while saving', await id(ql, 'data-access-save').isDisabled());
    await appears(id(ql, 'data-access-saved'));
    await undo();
    const toast = await textOf(id(ql, 'data-access-saved'));
    t.ok('toast "xem 1, cập nhật 0 đơn vị"', /^Đã lưu quyền dữ liệu của .+: xem 1, cập nhật 0 đơn vị/.test(toast), toast);
    await L.sleep(5000);
    await list(cp);
    t.ok('after 5 s cp sees both', (await rowOf(cp, g4).count()) === 1 && (await rowOf(cp, own).count()) === 1);
    const buttons = [...(await k.actions(cp, g4)), ...(await k.actions(cp, own))];
    t.ok('no edit, delete or result button', !buttons.some((b) => ['edit', 'delete'].includes(b)) && !(await has(cp, `o-ket-qua-${g4.id}`)) && !(await has(cp, `o-ket-qua-${own.id}`)), buttons.join(','));
    await clear();
  });

  await scenario('DVX-04-02', async (t) => {
    await clear();
    const set = await put([L.UNIT.d4], [L.UNIT.d4]);
    t.ok('set-up: cp may update Đội 4', set.status === 200, L.brief(set));
    await L.sleep(5200);
    const given = await data.given('G4u', 'Đội 4');
    const own = await data.given('TAO4u', 'Đội 4', 'd4t');
    for (const who of ['cp', 'd4a']) {
      const page = await as(who);
      await list(page);
      const opened = await k.openPopup(page, given);
      const saved = opened && (await k.report(page, `Báo cáo của ${who} UATDV`));
      t.ok(`${who}: enters the result of the given petition`, saved, `popup ${opened}, ${await textOf(id(page, 'loi-ket-qua-xu-ly'))}`);
      await id(page, 'btn-dong-ket-qua').click();
      await go(page, `/petitions/${given.id}/edit`);
      await appears(id(page, 'field-senderName'));
      await L.sleep(1000);
      t.ok(`${who}: given petition has no edit path`, (await has(page, 'bang-chi-xem')) && !(await has(page, 'btn-save-main')));
      const res = await data.edit(given, who, { senderName: `đổi ${who} UATDV ${data.run}` });
      t.ok(`${who}: direct edit 403`, res.status === 403, L.brief(res));
      await go(page, `/petitions/${own.id}/edit`);
      await appears(id(page, 'field-notes'));
      await L.sleep(1000);
      await (await k.show(page, 'field-notes')).fill(`Sửa bởi ${who} UATDV`);
      await id(page, 'btn-save-top-main').click();
      const ok = await page.waitForURL((u) => u.pathname === '/petitions', { timeout: 15000 }).then(() => true, () => false);
      t.ok(`${who}: edits the petition Đội 4 created`, ok && (await data.detail(own)).notes === `Sửa bởi ${who} UATDV`, ok ? 'saved' : await textOf(id(page, 'validation-errors')));
    }
    await clear();
  });

  await scenario('DVX-04-04', async (t) => {
    await clear();
    const page = await as('ql');
    await openDialog(page, CP);
    const names = await page.getByRole('dialog').locator('tbody th').allInnerTexts();
    const own = await textOf(id(page, 'data-access-own-units'));
    t.ok('lists Đội 1 and Tổ 7, 8, 9', ['Đội 1', 'Tổ công tác Số 7', 'Tổ công tác Số 8', 'Tổ công tác Số 9'].every((n) => names.some((x) => x.trim().startsWith(n))), `${names.length} units`);
    t.note(`units listed: ${names.length}`);
    t.ok('no Đội 3, ward or root unit', !names.some((n) => /^Đội 3|phường|^CA |^Công an xã|^PC02$/i.test(n.trim())));
    t.ok('Đội 3 shown as the unit the person belongs to', own.includes('Đơn vị đang thuộc về') && own.includes('Đội 3'), own);
    const inactive = (await k.pg.query('SELECT id, name FROM teams WHERE NOT "isActive" LIMIT 1')).rows[0];
    t.ok('no inactive unit', !inactive || !names.map((n) => n.trim()).includes(inactive.name));
    const ward = (await k.pg.query('SELECT id FROM teams WHERE "wardId" IS NOT NULL AND "isActive" LIMIT 1')).rows[0].id;
    const before = JSON.stringify((await read()).units);
    for (const [what, code] of [['Đội 3', L.UNIT.d3], ['ward', ward], ['root', L.UNIT.root], ['inactive', inactive?.id]]) {
      if (!code) continue;
      const a = await put([code], []);
      t.ok(`new API refuses ${what} with 400`, a.status === 400, L.brief(a));
    }
    t.ok('rights unchanged', JSON.stringify((await read()).units) === before);
    const rowApi = await api.call('ql', 'POST', '/admin/data-grants', { granteeId: CP, teamId: L.UNIT.d3, accessLevel: 'READ' });
    t.ok('per-row API refuses a forbidden code with 400', rowApi.status === 400, L.brief(rowApi));
    await page.keyboard.press('Escape');
  });

  await scenario('DVX-04-05', async (t) => {
    await clear();
    const page = await as('ql');
    await openDialog(page, CP);
    const total = await page.getByRole('dialog').locator('tbody tr').count();
    await page.getByRole('checkbox', { name: /cột Cập nhật$/ }).check();
    t.ok('select all update ticks both columns', (await counts(page)) === `Đang chọn: xem ${total}, cập nhật ${total} đơn vị`, await counts(page));
    await box(page, 'Xem', 'Đội 4').uncheck();
    t.ok('unticking view drops update, counts down by 1', !(await box(page, 'Cập nhật', 'Đội 4').isChecked()) && (await counts(page)) === `Đang chọn: xem ${total - 1}, cập nhật ${total - 1} đơn vị`, await counts(page));
    await page.getByRole('searchbox', { name: 'Tìm đơn vị' }).fill('to cong tac so 1');
    const shown = (await page.getByRole('dialog').locator('tbody th').allInnerTexts()).map((s) => s.trim());
    t.ok('accent-less search keeps Số 1 and Số 10', shown.some((s) => /Số 1$/.test(s.replace(/\s*\(.*\)$/, ''))) && shown.some((s) => /Số 10/.test(s)) && shown.every((s) => /Số 1(0|\b)/.test(s)), shown.join(', '));
    t.ok('hidden rows keep their ticks', (await counts(page)) === `Đang chọn: xem ${total - 1}, cập nhật ${total - 1} đơn vị`);
    await layout(t, page, 'dialog all ticked and searched');
    await page.getByRole('searchbox', { name: 'Tìm đơn vị' }).fill('');
    const reached = new Set();
    await page.getByRole('searchbox', { name: 'Tìm đơn vị' }).focus();
    for (let i = 0; i < total * 2 + 12; i += 1) {
      await page.keyboard.press('Tab');
      reached.add(await page.evaluate(() => {
        const e = document.activeElement;
        return e.closest('[role=dialog]') ? e.getAttribute('aria-label') || e.textContent.trim() : 'OUTSIDE';
      }));
    }
    t.ok('keyboard reaches every box and button', reached.has('Lưu quyền dữ liệu') && reached.has('Đóng') && [...reached].filter((x) => /^(Xem|Cập nhật) /.test(x)).length === total * 2, `${reached.size} stops; boxes ${[...reached].filter((x) => /^(Xem|Cập nhật) /.test(x)).length}/${total * 2}; save ${reached.has('Lưu quyền dữ liệu')}; close ${reached.has('Đóng')}; outside ${reached.has('OUTSIDE')}; others ${[...reached].filter((x) => !/^(Xem|Cập nhật) /.test(x)).join('/')}`);
    if (reached.has('OUTSIDE')) t.note('Tab past the last button leaves the dialog (shared Modal has no focus trap)');
    page.dismissNext = false;
    await page.keyboard.press('Escape');
  });

  await scenario('DVX-04-06', async (t) => {
    await clear();
    const before = await rowCount('cp');
    const all = (await read()).units.map((u) => u.id);
    const given = await put(all, [L.UNIT.d4]);
    await L.sleep(5200);
    const during = await rowCount('cp');
    t.ok('set-up: view all, update Đội 4', given.status === 200 && during > before, `${before} then ${during}`);
    const page = await as('ql');
    await openDialog(page, CP);
    await page.getByRole('checkbox', { name: /cột Xem$/ }).uncheck().catch(async () => page.getByRole('checkbox', { name: /cột Xem$/ }).click());
    if (!/xem 0/.test(await counts(page))) await page.getByRole('checkbox', { name: /cột Xem$/ }).click();
    t.ok('saved', await save(page));
    const toast = await textOf(id(page, 'data-access-saved'));
    t.ok('toast says view 0, update 0', /xem 0, cập nhật 0 đơn vị/.test(toast), toast);
    await L.sleep(5200);
    const after = await rowCount('cp');
    t.ok('after 5 s the count is the first one', after === before, `${before} / ${after}`);
  });

  await scenario('DVX-04-07', async (t) => {
    await clear();
    const one = await k.fresh('ql1');
    const two = await k.fresh('ql2');
    await k.signIn(one.page, L.username('ql'), k.state.password);
    await k.signIn(two.page, L.username('ql2'), k.state.password);
    try {
      await openDialog(one.page, CP);
      await openDialog(two.page, CP);
      await box(one.page, 'Xem', 'Đội 4').check();
      t.ok('first admin saves', await save(one.page));
      await box(two.page, 'Xem', 'Đội 5').check();
      await id(two.page, 'data-access-save').click();
      await appears(id(two.page, 'data-access-error'));
      const said = await textOf(id(two.page, 'data-access-error'));
      await appears(box(two.page, 'Xem', 'Đội 4'));
      await L.sleep(800);
      t.ok('second told, sees the new value', /vừa đổi/.test(said) && (await box(two.page, 'Xem', 'Đội 4').isChecked()), said);
      t.ok('Đội 4 not lost', (await read()).units.find((u) => u.id === L.UNIT.d4)?.view === true);
      await two.page.keyboard.press('Escape');

      await clear();
      await openDialog(two.page, CP);
      const row = await api.call('ql', 'POST', '/admin/data-grants', { granteeId: CP, teamId: L.UNIT.d4, accessLevel: 'READ' });
      t.ok('row by row API writes', row.status < 300, L.brief(row));
      await box(two.page, 'Xem', 'Đội 5').check();
      await id(two.page, 'data-access-save').click();
      t.ok('second told after the row API', await appears(id(two.page, 'data-access-error')), await textOf(id(two.page, 'data-access-error')));
    } finally {
      await one.context.close();
      await two.context.close();
      await clear();
    }
  });

  await scenario('DVX-04-08', async (t) => {
    for (const who of ['cp', 'd4t', 'd1a']) {
      const page = await as(who);
      await go(page, '/nguoi-dung');
      await L.sleep(2500);
      const buttons = await page.locator('[data-testid^="btn-data-access-"]').count();
      const res = await api.call(who, 'GET', `/admin/users/${CP}/data-access`);
      const w = await api.call(who, 'PUT', `/admin/users/${CP}/data-access`, { version: 'x', view: [], update: [] });
      t.ok(`${who}: no button, API 403`, buttons === 0 && res.status === 403 && w.status === 403, `${buttons} buttons, ${res.status}/${w.status}`);
      await shot(page, `DVX-04-08-${who}-users`);
    }
    const page = await as('ql');
    await openDialog(page, 'uatdv-u-ql2');
    const text = await textOf(page.getByRole('dialog'));
    t.ok('for an ADMIN: the sentence and no tick box', text.includes('Quản trị viên đã thấy toàn bộ') && (await page.getByRole('dialog').getByRole('checkbox').count()) === 0, text.slice(0, 120));
    await page.keyboard.press('Escape');
  });
};
