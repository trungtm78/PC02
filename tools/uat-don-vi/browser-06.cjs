/** DVX-06: contacts of the ward on a ward request (S-05, S-06), BR-21, BR-22, AC-46..AC-51. */
const FIELDS = ['ward-chief-name', 'ward-chief-phone', 'ward-officer-name', 'ward-officer-phone'];
const CHIEF = 'Lê Văn Trưởng UATDV';
const PHONE = '0903123456';

module.exports = async (k) => {
  const { L, as, id, has, appears, textOf, layout, slow, scenario, go } = k;
  const kit = await k.wards();
  const open = async (who, wid, edit = false) => {
    const page = await as(who);
    await go(page, `/ho-so-phan-cong/${wid}${edit ? '/edit' : ''}`);
    await appears(id(page, 'ward-contacts'), 15000);
    await L.sleep(800);
    return page;
  };
  const saveDraft = async (page) => {
    const done = page.waitForResponse((r) => r.url().includes('/ward-assignments') && r.request().method() !== 'GET', { timeout: 15000 });
    await id(page, 'ward-save-draft').or(id(page, 'ward-save-draft-top')).first().click();
    const res = await done;
    await L.sleep(800);
    return res.status();
  };
  const stored = async (wid) => (await k.pg.query('SELECT "wardChiefName","wardChiefPhone","wardOfficerName","wardOfficerPhone", status FROM ward_assignments WHERE id = $1', [wid])).rows[0];
  const dialog = async (page) => {
    await id(page, 'ward-contacts-update').click();
    await appears(id(page, 'ward-contacts-dialog'));
  };
  const field = (page, name) => id(page, `ward-contacts-${name}`);
  const submit = async (page) => {
    await id(page, 'ward-submit').or(id(page, 'ward-submit-top')).first().click();
    if (await appears(id(page, 'modal-confirm-btn'), 2000)) await id(page, 'modal-confirm-btn').click();
  };
  const full = { wardChiefName: CHIEF, wardChiefPhone: PHONE, wardOfficerName: `Phạm Thị Giải Quyết Hồ Sơ Tên Rất Dài Sáu Mươi Ký Tự UATDV`, wardOfficerPhone: '028 3838 1234' };

  await scenario('DVX-06-01', async (t) => {
    const w = await kit.make('W-bon-o');
    const page = await open('ph', w.id, true);
    const marks = await id(page, 'ward-contacts').innerText();
    t.ok('four cells, none marked required', (await Promise.all(FIELDS.map((f) => has(page, f)))).every(Boolean) && !marks.includes('*'));
    await layout(t, page, 'ward form');
    t.ok('empty cells: draft saves', (await saveDraft(page)) < 300);
    await open('ph', w.id, true);
    await id(page, 'ward-chief-name').fill(CHIEF);
    await id(page, 'ward-chief-phone').fill(PHONE);
    t.ok('draft with chief saves', (await saveDraft(page)) < 300);
    await open('ph', w.id, true);
    t.ok('values still there', (await id(page, 'ward-chief-name').inputValue()) === CHIEF && (await id(page, 'ward-chief-phone').inputValue()) === PHONE);
    await submit(page);
    await L.sleep(2500);
    t.ok('submitted', (await stored(w.id)).status !== 'DRAFT', (await stored(w.id)).status);
  });

  await scenario('DVX-06-02', async (t) => {
    const w = await kit.make('W-sdt');
    const page = await open('ph', w.id, true);
    const good = ['0903.123.456', '028 3838 1234', '+84903123456', '12345678', '123456789012345'];
    const bad = ['abc', '1234567', '1234567890123456'];
    for (const value of good) {
      await id(page, 'ward-chief-phone').fill(value);
      const status = await saveDraft(page);
      t.ok(`accepted ${value}`, status < 300 && (await stored(w.id)).wardChiefPhone === value, status);
      await open('ph', w.id, true);
    }
    for (const value of bad) {
      await id(page, 'ward-chief-phone').fill(value);
      await id(page, 'ward-save-draft').or(id(page, 'ward-save-draft-top')).first().click();
      const shown = await appears(id(page, 'ward-chief-phone-error'), 5000);
      t.ok(`refused ${value} next to the cell, text kept`, shown && (await id(page, 'ward-chief-phone').inputValue()) === value, await textOf(id(page, 'ward-chief-phone-error')));
      const res = await kit.stamped('ph', 'PATCH', w.id, '', { wardChiefPhone: value });
      t.ok(`server 400 for ${value}`, res.status === 400, L.brief(res));
    }
  });

  await scenario('DVX-06-03', async (t) => {
    const w = await kit.make('W-duyet', 'APPROVED', { wardChiefName: CHIEF, wardChiefPhone: PHONE });
    const snapshot = async () => {
      const d = await kit.read(w.id);
      return JSON.stringify([d.status, d.deadline ?? d.dueDate, d.rounds.map((r) => [r.id, r.decisions?.map((x) => [x.id, x.kind])])]);
    };
    const before = await snapshot();
    const page = await open('ph', w.id);
    await dialog(page);
    t.ok('dialog prefilled', (await field(page, 'wardChiefName').inputValue()) === CHIEF && (await field(page, 'wardChiefPhone').inputValue()) === PHONE);
    await layout(t, page, 'contacts dialog');
    await field(page, 'wardOfficerName').fill('Điều tra viên phường UATDV');
    await field(page, 'wardOfficerPhone').fill('0911222333');
    const undo = await slow(page, '**/ward-assignments/**');
    await id(page, 'ward-contacts-save').click();
    t.ok('QR-03 save disabled while saving', await id(page, 'ward-contacts-save').isDisabled());
    await appears(id(page, 'ward-contacts-updated'), 10000);
    await undo();
    const block = await textOf(id(page, 'ward-contacts'));
    const who = await textOf(id(page, 'ward-contacts-updated'));
    t.ok('detail shows the new values', block.includes('Điều tra viên phường UATDV') && block.includes('0911222333'));
    t.ok('line says who, when, which', /Liên hệ cập nhật bởi .+ lúc .*\d{2}:\d{2}.*: .+/.test(who), who);
    const td = await open('td', w.id);
    await dialog(td);
    await field(td, 'wardChiefPhone').fill('0988777666');
    await id(td, 'ward-contacts-save').click();
    await id(td, 'ward-contacts-dialog').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    t.ok('PC02 saves the chief phone', (await stored(w.id)).wardChiefPhone === '0988777666');
    await open('ph', w.id);
    await dialog(page);
    await field(page, 'wardOfficerPhone').fill('');
    await id(page, 'ward-contacts-save').click();
    await L.sleep(1500);
    t.ok('ward clears a cell', !(await stored(w.id)).wardOfficerPhone);
    const res = await kit.stamped('ph2', 'PATCH', w.id, '/contacts', { wardChiefName: 'UATDV' });
    t.ok('another ward 403', res.status === 403 || res.status === 404, L.brief(res));
    t.ok('decision, slip, due date, status unchanged', (await snapshot()) === before);
  });

  await scenario('DVX-06-04', async (t) => {
    const w = await kit.make('W-trinh', 'SUBMITTED', { wardChiefName: CHIEF });
    const page = await open('ph', w.id);
    const text = await textOf(id(page, 'ward-contacts'));
    const button = id(page, 'ward-contacts-update');
    t.ok('button disabled with reason and way out', (await has(page, 'ward-contacts-update')) && (await button.isDisabled()) && /rút|chờ|duyệt/i.test(text), text);
    await layout(t, page, 'submitted');
    const res = await kit.stamped('ph', 'PATCH', w.id, '/contacts', { wardChiefName: 'đổi UATDV' });
    t.ok('server refuses, value unchanged', res.status >= 400 && res.status < 500 && (await stored(w.id)).wardChiefName === CHIEF, L.brief(res));
  });

  await scenario('DVX-06-05', async (t) => {
    const w = await kit.make('W-hien', 'APPROVED', full);
    const page = await open('td', w.id);
    const block = await textOf(id(page, 'ward-contacts'));
    t.ok('four values with labels', Object.values(full).every((v) => block.includes(v)) && /Trưởng\/Phó/.test(block), block.slice(0, 160));
    const links = await id(page, 'ward-contacts').locator('a[href^="tel:"]').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    t.ok('phones are call links', links.includes(`tel:${PHONE}`) && links.includes('tel:02838381234'), links.join(','));
    await layout(t, page, 'approved detail, long name');
    const back = await kit.make('W-tra', 'RETURNED', { wardChiefName: CHIEF, wardChiefPhone: PHONE });
    const ph = await open('ph', back.id, true);
    await id(ph, 'ward-chief-name').fill('Người Mới UATDV');
    await submit(ph);
    await L.sleep(2500);
    const tdPage = await open('td', back.id);
    await tdPage.locator('[data-testid^="ward-round-compare-"]').last().click();
    const all = await textOf(tdPage.locator('[data-testid^="ward-round-diff-"]'));
    t.ok('changed contact cell is in the difference between the two submissions', all.includes(CHIEF) && all.includes('Người Mới UATDV'), all.slice(0, 200));
    await go(page, '/ho-so-phan-cong');
    await appears(page.locator('tbody tr'), 15000);
    const code = (await kit.read(w.id)).code;
    let rows = await k.exported(page, id(page, 'btn-xuat-dang-xem'));
    if (!rows.some((r) => r.some((c) => /Trưởng/.test(c)))) {
      t.note('"Xuất Excel (đang xem)" holds the visible columns only; checked in "mọi trường"');
      rows = await k.exported(page, id(page, 'btn-xuat-day-du'));
    }
    const line = rows.find((r) => r.includes(code)) ?? [];
    const head = rows.find((r) => r.some((c) => /^Mã/.test(c))) ?? [];
    t.note(`Excel columns: ${head.join(' | ')}`);
    t.ok('Excel row has the four values, leading zero kept', Object.values(full).every((v) => line.includes(v)), `row ${line.length ? 'found' : 'not found'}; ${Object.values(full).filter((v) => !line.includes(v)).length} values missing`);
  });

  await scenario('DVX-06-06', async (t) => {
    const w = await kit.make('W-hai', 'APPROVED', { wardChiefName: CHIEF, wardChiefPhone: PHONE });
    const ph = await open('ph', w.id);
    const td = await open('td', w.id);
    await dialog(ph);
    await dialog(td);
    await field(ph, 'wardOfficerName').fill('Do phường UATDV');
    await field(td, 'wardChiefPhone').fill('0988000111');
    await id(ph, 'ward-contacts-save').click();
    await appears(id(ph, 'ward-contacts-updated'), 10000);
    await id(td, 'ward-contacts-save').click();
    t.ok('second is told, offered a reload', await appears(id(td, 'ward-contacts-reload'), 10000), await textOf(id(td, 'ward-contacts-dialog').locator('[role=alert]')));
    t.ok('typing kept', (await field(td, 'wardChiefPhone').inputValue()) === '0988000111');
    await id(td, 'ward-contacts-reload').click();
    await L.sleep(1500);
    t.ok('after reload: typing kept, the other value shown', (await field(td, 'wardChiefPhone').inputValue()) === '0988000111' && (await field(td, 'wardOfficerName').inputValue()) === 'Do phường UATDV');
    td.dismissNext = false;
    await id(td, 'ward-contacts-cancel').click();
  });
};
