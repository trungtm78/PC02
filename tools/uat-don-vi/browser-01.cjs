/** DVX-01: who sees and may change a petition (S-01, S-03), AC-01..AC-11, AC-55, AC-65. */
const { randomBytes } = require('node:crypto');

const UNIT7 = 'Tổ công tác Số 7';
const UNIT8 = 'Tổ công tác Số 8';

module.exports = async (k) => {
  const { L, data, as, id, has, appears, textOf, list, rowOf, actions, layout, scenario, api, go } = k;
  const saveForm = async (page) => {
    await id(page, 'btn-save-top-main').click();
    await page.waitForURL((u) => u.pathname === '/petitions', { timeout: 15000 });
  };
  const openEdit = async (page, p) => {
    await go(page, `/petitions/${p.id}/edit`);
    await appears(id(page, 'field-notes'));
    await L.sleep(1000);
  };
  /** Picks a unit in "Đơn vị xử lý" by typing it. */
  const pickUnit = async (page, name) => {
    await id(page, 'field-donViGiaiQuyet-trigger').click();
    await id(page, 'field-donViGiaiQuyet-search').fill(name);
    await page.locator('[data-testid^="field-donViGiaiQuyet-option-"]').filter({ hasText: name }).first().click();
  };
  const rowsFor = async (who, p) => {
    const page = await as(who);
    await list(page, p.senderName);
    return rowOf(page, p).count();
  };

  await scenario('DVX-01-01', async (t) => {
    const p = await data.given('P1', 'Đội 4');
    const listed = (await api.call('d1b', 'GET', '/teams/options')).status;
    t.ok('d1b (the persona) can load the unit list of "Đơn vị xử lý"', listed === 200, listed);
    const page = await as('d1b');
    await openEdit(page, p);
    await pickUnit(page, UNIT7);
    const line = await textOf(id(page, 'he-qua-don-vi-xu-ly'));
    t.ok('sentence under the cell', line === `${UNIT7} sẽ thấy đơn này`, line);
    await layout(t, page, 'petition form');
    await saveForm(page);
    t.note('the petition is created through the API and the unit is picked and saved on screen (adapter for the full create form, which J-02 walks)');
    for (const who of ['t7t', 't7a', 't7b', 't7c']) {
      let n;
      if (who === 't7c') {
        const other = await as('t7c');
        await list(other, p.senderName);
        n = await rowOf(other, p).count();
      } else n = await rowsFor(who, p);
      t.ok(`${who} finds exactly 1 row`, n === 1, n);
    }
    const t7 = await as('t7a');
    await rowOf(t7, p).locator('td').nth(2).click();
    if (!t7.url().includes(p.id)) await id(t7, `btn-view-${p.id}`).click();
    await appears(id(t7, 'field-senderName'));
    await L.sleep(800);
    t.ok('detail opens with the content', (await t7.locator('[data-testid="petition-form-page"]').count()) === 1 && (await t7.getByText(p.senderName).count()) + (await t7.locator(`input`).evaluateAll((els, v) => els.filter((e) => e.value === v).length, p.senderName)) > 0);
  });

  await scenario('DVX-01-04', async (t) => {
    const p = await data.make('P4', 't7a');
    const page = await as('t7b');
    await openEdit(page, p);
    t.ok('edit mode: no read-only banner, save offered', !(await has(page, 'bang-chi-xem')) && ((await has(page, 'btn-save-main')) || (await has(page, 'btn-save-top-main'))));
    t.ok('cells writable', (await (await k.show(page, 'field-notes')).isEditable()) && (await id(page, 'field-receivedDate').isEditable()));
    await (await k.show(page, 'field-notes')).fill('Sửa bởi t7b UATDV');
    await saveForm(page);
    const boss = await as('t7t');
    await go(boss, `/petitions/${p.id}`);
    await appears(id(boss, 'field-notes'));
    await L.sleep(1000);
    t.ok('t7t sees the new content', (await (await k.show(boss, 'field-notes')).inputValue()) === 'Sửa bởi t7b UATDV');
  });

  await scenario('DVX-01-06', async (t) => {
    const moved = await data.reported('P6', 3);
    const own = await data.make('P6own', 't7a');
    const d1b = await as('d1b');
    await openEdit(d1b, moved);
    await pickUnit(d1b, UNIT8);
    await saveForm(d1b);
    t.ok('t7a no longer sees it', (await rowsFor('t7a', moved)) === 0);
    t.ok('t8a sees it', (await rowsFor('t8a', moved)) === 1);
    const h = (await data.history(moved, 't8a')).body;
    t.ok('t8a has the 3 earlier reports', (h?.meta?.total ?? h?.total ?? L.rowsOf(h).length) === 3, JSON.stringify(h?.meta ?? {}));
    await data.edit(own, 'ql', { donViGiaiQuyet: UNIT8, huongXuLy: 'GIAO_DON' });
    t.ok('t7a still sees the petition its unit created', (await rowsFor('t7a', own)) === 1);
    await openEdit(d1b, moved);
    await id(d1b, 'field-huongXuLy-CHUYEN_DON').check().catch(() => {});
    await id(d1b, 'field-donViGiaiQuyet-trigger').click();
    await id(d1b, 'field-donViGiaiQuyet-search').fill('Phòng PC01 Công an TP Hồ Chí Minh');
    const option = d1b.locator('[data-testid^="field-donViGiaiQuyet-option-"]').filter({ hasText: 'PC01' }).first();
    if (await appears(option, 4000)) await option.click();
    else await id(d1b, 'field-donViGiaiQuyet-search').press('Enter');
    const line = await textOf(id(d1b, 'he-qua-don-vi-xu-ly'));
    t.ok('sentence says no unit gains sight', line === 'Không phải đơn vị nội bộ, không đơn vị nào thấy thêm', line);
    await saveForm(d1b);
    const seen = [await rowsFor('t7a', moved), await rowsFor('t8a', moved)];
    t.ok('after the outside unit neither sees it', seen[0] === 0 && seen[1] === 0, seen.join(','));
  });

  await scenario('DVX-01-08', async (t) => {
    const a = await data.given('P8a', 'Đội 4', 'd4t');
    const b = await data.given('P8b', 'Đội 4', 'd4t');
    const page = await as('d4t');
    await openEdit(page, a);
    await (await k.show(page, 'field-notes')).fill('Sửa bởi trưởng Đội 4 UATDV');
    await saveForm(page);
    t.ok('saved', (await data.detail(a)).notes === 'Sửa bởi trưởng Đội 4 UATDV');
    await openEdit(page, a);
    t.ok('"Chuyển đổi" offered', await has(page, 'btn-convert-petition'));
    await id(page, 'btn-convert-petition').click();
    await appears(id(page, 'convert-modal'));
    await layout(t, page, 'convert dialog');
    await id(page, 'convert-option-incident').click();
    await id(page, 'convert-incident-name').fill(`Vụ việc UATDV ${data.run}`);
    const type = id(page, 'convert-incident-type');
    if ((await type.evaluate((e) => e.tagName)) === 'SELECT') await type.selectOption({ index: 1 });
    else await type.fill('Tin báo UATDV');
    await id(page, 'convert-submit').click();
    const made = await page.waitForURL(/\/(incidents|vu-viec)\//, { timeout: 15000 }).then(() => true, () => false);
    t.ok('incident created', made, made ? 'opened' : await textOf(id(page, 'convert-modal')));
    await list(page, b.senderName);
    await id(page, `btn-delete-${b.id}`).or(id(page, `btn-action-menu-${b.id}`)).first().click();
    if (!(await has(page, 'delete-confirm-modal'))) await id(page, `btn-delete-${b.id}`).click();
    const ask = await textOf(id(page, 'delete-confirm-modal'));
    t.ok('asks first, naming the petition (QR-04)', ask.includes(b.stt) || ask.includes(b.stt.replace(/^20/, '')), ask.slice(0, 120));
    if (await has(page, 'input-ly-do-xoa')) await id(page, 'input-ly-do-xoa').fill('Nhập nhầm UATDV');
    await id(page, 'btn-confirm-delete').click();
    await rowOf(page, b).waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    t.ok('left the list without reload', (await rowOf(page, b).count()) === 0);
    const ten = await as('t10a');
    await list(ten, data.run);
    t.ok('t10a: no "Tạo mới"', (await ten.getByRole('button', { name: /Tạo mới|Tạo đơn thư mới/ }).count()) === 0);
    const res = await api.call('t10a', 'POST', '/petitions', { receivedDate: '2026-12-30', senderName: `t10 UATDV ${data.run}`, crimeChinhId: k.state.crimeId, detailContent: 'UATDV' });
    t.ok('t10a create 403', res.status === 403, L.brief(res));
  });

  await scenario('DVX-01-09', async (t) => {
    const run = data.run;
    const given = await data.given('P9', UNIT7);
    const own = await data.make('P9own', 't7a');
    const page = await as('t7a');
    await list(page, run);
    const onGiven = await actions(page, given);
    const onOwn = await actions(page, own);
    t.ok('assigned petition: view, print, no edit/delete/assign', onGiven.includes('view') && onGiven.includes('print') && !onGiven.some((a) => ['edit', 'delete', 'assign'].includes(a)), onGiven.join(','));
    t.ok('assigned petition: result can be entered', await has(page, `o-ket-qua-${given.id}`));
    t.ok('own petition: view, edit, delete, print', ['view', 'edit', 'delete', 'print'].every((a) => onOwn.includes(a)), onOwn.join(','));
    await layout(t, page, 'petition list');
    await list(page, run, '&petitions_status=MOI_TIEP_NHAN');
    if ((await rowOf(page, given).count()) === 0) await list(page, run);
    const filtered = new URL(page.url()).search;
    await rowOf(page, given).locator('td').nth(2).click();
    if (!page.url().includes(given.id)) await id(page, `btn-view-${given.id}`).click();
    await appears(id(page, 'bang-chi-xem'));
    const banner = await textOf(id(page, 'bang-chi-xem'));
    t.ok('form read-only with the sentence and the button', banner.includes('Đơn được giao cho đơn vị: chỉ nhập được Kết quả xử lý') && (await has(page, 'btn-nhap-ket-qua')), banner);
    t.ok('cells not writable', !(await (await k.show(page, 'field-notes')).isEditable()) && !(await has(page, 'btn-save-main')));
    await layout(t, page, 'read-only form');
    await page.goBack();
    await L.sleep(1500);
    t.ok('list keeps the filter after back (QR-24)', new URL(page.url()).search === filtered && (await rowOf(page, given).count()) === 1, new URL(page.url()).search === filtered ? 'same address' : 'address changed');
    // A unit that holds nothing: a tagged team with one tagged officer (cs2 of this copy already holds petitions).
    const lone = await k.lonely();
    const empty = lone.page;
    await k.go(empty, '/petitions');
    await appears(empty.locator('tbody tr, [data-testid^="list-page-shell-table-empty"]'));
    await L.sleep(800);
    t.ok('no petition given: says so', (await textOf(id(empty, 'list-page-shell-table-empty'))).includes('Chưa có đơn thư nào được giao cho đơn vị của bạn'), await textOf(id(empty, 'list-page-shell-table-empty')));
    await list(empty, `zzz${run}`);
    const none = await textOf(id(empty, 'list-page-shell-table-empty-filtered'));
    t.ok('search without result: a different sentence', none !== '' && !none.includes('được giao cho đơn vị của bạn'), none.slice(0, 100));
    await lone.remove();
  });

  await scenario('DVX-01-11', async (t) => {
    const tag = randomBytes(3).toString('hex');
    const A = { id: `uatdv-team-a-${tag}`, name: `Tổ thử A UATDV ${tag}` };
    const B = { id: `uatdv-team-b-${tag}`, name: `Tổ thử B UATDV ${tag}` };
    const parent = (await k.pg.query('SELECT "parentId", "level" FROM teams WHERE id = $1', [L.UNIT.t7])).rows[0];
    for (const team of [A, B]) await k.pg.query('INSERT INTO teams (id, name, code, "parentId", "level", "updatedAt") VALUES ($1,$2,$1,$3,$4,now())', [team.id, team.name, parent.parentId, parent.level]);
    // One officer of B, so that somebody can look.
    const user = `uatdv-u-b-${tag}`;
    const officer = (await k.pg.query(`SELECT id FROM roles WHERE name = 'OFFICER'`)).rows[0].id;
    const hash = (await k.pg.query('SELECT "passwordHash" FROM users WHERE id = $1', ['uatdv-u-cp'])).rows[0].passwordHash;
    await k.pg.query(
      `INSERT INTO users (id, username, email, "passwordHash", "roleId", "isActive", "mustChangePassword", "twoFaSetupRequired", "firstName", "lastName", "updatedAt")
       VALUES ($1,$2,$3,$4,$5,true,false,false,'B','UATDV',now())`,
      [user, `uatdv.b-${tag}`, `uatdv.b-${tag}@uat.local`, hash, officer],
    );
    await k.pg.query('INSERT INTO user_teams ("userId", "teamId") VALUES ($1,$2)', [user, B.id]);
    await L.sleep(1500);
    const one = await data.given('M1', A.name);
    const two = await data.given('M2', A.name);
    const self = await data.given('M3', A.name);
    await k.pg.query('UPDATE petitions SET "createdTeamId" = $1, "processingTeamId" = NULL, "assignedTeamId" = NULL WHERE id = $2', [A.id, self.id]);
    const rep = await data.report(one, 'ql', `Báo cáo của A UATDV ${tag}`);
    await k.pg.query('UPDATE petition_result_entries SET "enteredTeamId" = "enteredTeamId" WHERE false');
    const unitsOf = async (p) => (await k.pg.query('SELECT "processingTeamId" AS p, "createdTeamId" AS c, "assignedTeamId" AS a FROM petitions WHERE id = $1', [p.id])).rows[0];
    const before = await unitsOf(one);
    const ql = await as('ql');
    await go(ql, '/to-nhom');
    await appears(id(ql, `team-action-merge-${A.id}`), 15000);
    await id(ql, `team-action-merge-${A.id}`).click();
    await id(ql, 'team-merge-target').selectOption(B.id);
    await id(ql, 'team-merge-preview').click();
    await appears(id(ql, 'team-merge-summary'));
    await layout(t, ql, 'merge dialog');
    await id(ql, 'team-merge-confirm').click();
    t.ok('merge confirmed on screen', await appears(id(ql, 'team-merge-done'), 15000), await textOf(id(ql, 'team-merge-error')));
    await L.sleep(5200);
    const pageB = await k.fresh('B');
    await k.signIn(pageB.page, `uatdv.b-${tag}`, k.state.password);
    k.people.b = pageB;
    await list(pageB.page, data.run);
    const found = async () => [await rowOf(pageB.page, one).count(), await rowOf(pageB.page, two).count(), await rowOf(pageB.page, self).count()];
    const seen = await found();
    t.ok('B sees the 3 petitions', seen.every((n) => n === 1), seen.join(','));
    const actor = (await k.pg.query('SELECT count(*)::int AS n FROM petition_result_entries WHERE "petitionId" = $1', [one.id])).rows[0].n;
    t.ok('report kept', rep.status === 201 && actor === 1, `${rep.status}, ${actor}`);
    const merged = await unitsOf(one);
    t.ok('processing unit moved to B', merged.p === B.id, merged.p === before.p ? 'unchanged' : 'other');
    await ql.locator('[data-testid^="team-merge-undo-"]').first().click();
    await appears(id(ql, 'team-merge-undo-result'), 15000);
    const back = await unitsOf(one);
    const selfBack = await unitsOf(self);
    t.ok('undo restores the three units', JSON.stringify(back) === JSON.stringify(before) && selfBack.c === A.id, back.p === before.p ? 'restored' : 'not restored');
    t.note('step 4 (transfer by the record tool and its undo) is not walked on screen');
    for (const p of [one, two, self]) await api.call('ql', 'DELETE', `/petitions/${p.id}`, { reason: 'UATDV dọn' });
    await k.pg.query('UPDATE users SET "isActive" = false WHERE id = $1', [user]);
    await k.pg.query('UPDATE teams SET "isActive" = false WHERE id = ANY($1)', [[A.id, B.id]]);
    delete k.people.b;
    await pageB.context.close();
    t.notRun('step 4 of the scenario (record transfer tool) is a command-line step');
  });

  await scenario('DVX-01-12', async (t) => {
    const p = await data.old('BCH', { senderAddress: '1 Đường UATDV', donViGiaiQuyet: 'BCH Đội 4', processingTeamId: L.UNIT.d4, assignedTeamId: L.UNIT.d4, createdTeamId: L.UNIT.to2, enteredById: 'uatdv-u-d1b' });
    const units = async () => (await k.pg.query('SELECT "processingTeamId" AS p, "createdTeamId" AS c, "assignedTeamId" AS a FROM petitions WHERE id = $1', [p.id])).rows[0];
    const before = await units();
    const d1b = await as('d1b');
    await openEdit(d1b, p);
    await (await k.show(d1b, 'field-notes')).fill('Ghi chú mới UATDV');
    await id(d1b, 'btn-save-top-main').click();
    const saved = await d1b.waitForURL((u) => u.pathname === '/petitions', { timeout: 15000 }).then(() => true, () => false);
    t.ok('saved', saved, saved ? 'saved' : await textOf(id(d1b, 'validation-errors')));
    t.ok('three units unchanged', JSON.stringify(await units()) === JSON.stringify(before));
    t.ok('d4a still sees it', (await rowsFor('d4a', p)) === 1);
    await api.call('ql', 'DELETE', `/petitions/${p.id}`, { reason: 'UATDV dọn' });
  });

  await scenario('DVX-01-14', async (t) => {
    const name = `UATDV mẫu thử ${data.run}`;
    const exists = async () => (await k.pg.query('SELECT count(*)::int AS n FROM permission_templates WHERE name = $1', [name])).rows[0].n;
    const page = await as('ql');
    await go(page, '/admin/phan-quyen?tab=templates');
    await appears(id(page, 'templates-tab'), 15000);
    await id(page, 'template-add').click();
    await id(page, 'template-name').fill(name);
    if (await has(page, 'template-advanced')) await id(page, 'template-advanced').click();
    const row = page.locator('[data-testid^="perm-row-"]').filter({ hasText: /Đơn thư/ }).first();
    const radio = (reach) => row.locator(`input[type=radio][data-testid$="-${reach}"]`);
    const edit = row.locator('input[type=checkbox][data-testid*="edit"]').first();
    await radio('TEAM_CREATED').check();
    await edit.check();
    await radio('TEAM').check();
    // The screen narrows the tick silently: it can never send the refused pair, so the refusal is asked of the server
    // with the screen's own request.
    const kept = await edit.isChecked();
    if (await has(page, 'template-reason')) await id(page, 'template-reason').fill('UATDV thử');
    const sent = page.waitForRequest((r) => r.url().includes('/authz/templates') && r.method() === 'POST' && !r.url().includes('preview'), { timeout: 10000 }).catch(() => null);
    await id(page, 'template-save').click();
    const request = await sent;
    await L.sleep(1500);
    t.ok('the screen cannot save "xem Đúng tổ, sửa Đơn do đơn vị tạo"', !kept);
    const body = request?.postDataJSON();
    if (body) {
      const other = { ...body, name: `${name} B`, code: undefined };
      const list = Array.isArray(other.entries) ? [...other.entries.filter((e) => e.permission !== 'edit:Petition'), { permission: 'edit:Petition', reach: 'TEAM_CREATED' }] : { ...other.entries, 'edit:Petition': 'TEAM_CREATED' };
      const res = await api.call('ql', 'POST', '/authz/templates', { ...other, entries: list });
      t.ok('server refuses the pair and says why', res.status === 400 && /WIDER|rộng/i.test(res.text), L.brief(res));
    } else t.ok('the save request was seen', false);
    await layout(t, page, 'template editor');
    t.ok('saved with view only', (await exists()) === 1, await textOf(page.locator('[role=alert]')));
    const id1 = (await k.pg.query('SELECT id FROM permission_templates WHERE name = $1', [name])).rows[0]?.id;
    if (id1) {
      await go(page, '/admin/phan-quyen?tab=templates');
      await id(page, `template-edit-${id1}`).click();
      if (await has(page, 'template-advanced')) await id(page, 'template-advanced').click();
      await radio('TEAM_OWN').check();
      await edit.check();
      if (await has(page, 'template-reason')) await id(page, 'template-reason').fill('UATDV thử');
      await id(page, 'template-save').click();
      await L.sleep(2500);
      const reach = (await k.pg.query(`SELECT e.reach FROM permission_template_entries e JOIN permissions p ON p.id = e."permissionId" WHERE e."templateId" = $1 AND p.subject = 'Petition' AND p.action = 'edit'`, [id1])).rows[0]?.reach;
      t.ok('saved with "Tổ mình và của mình"', reach === 'TEAM_OWN', reach ?? (await textOf(page.locator('[role=alert]'))));
    }
    const made = (await k.pg.query('SELECT id FROM permission_templates WHERE name = $1', [name])).rows[0]?.id;
    if (made) {
      await go(page, '/admin/phan-quyen?tab=templates');
      await appears(id(page, `template-delete-${made}`));
      await id(page, `template-delete-${made}`).click();
      const confirm = id(page, 'modal-confirm-btn');
      if (await appears(confirm, 2000)) await confirm.click();
      await L.sleep(1500);
      t.ok('test template deleted again', (await exists()) === 0);
    }
  });
};
