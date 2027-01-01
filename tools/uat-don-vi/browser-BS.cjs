/**
 * Screen part of uat/added. DVX-BS-06 is typed with a real keyboard on both engines (jsdom cannot show that fault);
 * the others run in the browser of the kit.
 */
const path = require('node:path');
const L = require('./lib.cjs');
const engines = require(path.join(__dirname, '../monkey-test/node_modules/playwright'));

const FORMS = [['Vụ việc', '/vu-viec/new'], ['Vụ án', '/cases/new']];

module.exports = async (k) => {
  await k.scenario('DVX-BS-06', async (t) => {
    for (const name of ['chromium', 'webkit']) {
      const browser = await engines[name].launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
        // One answer to every question: stay while the scenario looks, leave when it moves on.
        let stay = false;
        let asked = 0;
        page.on('dialog', (dialog) => { asked += 1; return stay ? dialog.dismiss() : dialog.accept(); });
        await k.signIn(page, L.username('t7a'), k.state.password);
        for (const [form, url] of FORMS) {
          const open = async () => {
            stay = false;
            await page.goto(`${k.WEB}${url}`);
            await page.locator('main select:visible, main textarea:visible').first().waitFor({ timeout: 20000 });
            await L.sleep(2500);
          };
          await open();
          // The first text cell a person can type into that holds free text.
          const cells = page.locator('main input[type=text]:visible:not([readonly]):not([disabled]):not([role=combobox]), main textarea:visible');
          let cell = null;
          for (let i = 0; i < (await cells.count()) && !cell; i += 1) {
            const one = cells.nth(i);
            const about = `${await one.getAttribute('data-testid')} ${await one.getAttribute('placeholder')} ${await one.getAttribute('inputmode')}`;
            if ((await one.inputValue()) === '' && !/ngay|gio|date|time|search|tim|dd\/|numeric|tel/i.test(about)) cell = one;
          }
          if (!t.ok(`${name} ${form}: a free text cell`, !!cell)) continue;
          await cell.click();
          await page.keyboard.type('Dung', { delay: 120 });
          t.ok(`${name} ${form}: typed "Dung"`, (await cell.inputValue()) === 'Dung', await cell.inputValue());
          asked = 0;
          stay = true;
          await page.getByTestId('sidebar-item-dashboard').first().click({ timeout: 5000 }).catch(() => {});
          await L.sleep(800);
          t.ok(`${name} ${form}: asks before leaving`, new URL(page.url()).pathname === url, asked ? 'asked by the browser' : page.url());

          await open();
          const selects = page.locator('main select:visible:not([disabled])');
          let chosen = null;
          for (let i = 0; i < (await selects.count()) && !chosen; i += 1) {
            const one = selects.nth(i);
            const now = await one.inputValue();
            const other = (await one.locator('option:not([disabled])').evaluateAll((all) => all.map((o) => o.value))).find((v) => v && v !== now);
            if (other) chosen = [one, other];
          }
          if (!chosen) { t.note(`${form} has no plain select`); continue; }
          await chosen[0].selectOption(chosen[1]);
          await L.sleep(400);
          t.ok(`${name} ${form}: the first choice stays`, (await chosen[0].inputValue()) === chosen[1]);
        }
      } finally {
        await browser.close();
      }
    }
  });

  const OFFICERS = [['Đơn thư', '/petitions/new', 'field-assignedToId'], ['Vụ việc', '/vu-viec/new', 'field-investigatorId'], ['Vụ án', '/cases/new', 'fk-handler']];
  /** Opens a hand-drawn select of the form, whichever tab holds it. */
  const openBox = async (page, box) => {
    const trigger = page.getByTestId(`${box}-trigger`).first();
    await page.locator('main input:visible').first().waitFor({ timeout: 20000 });
    await L.sleep(1500);
    // The box may be in a closed block, or in a tab that is drawn only once it is opened.
    const block = page.getByTestId('section-phan-cong').getByRole('button').first();
    for (const tab of [null, ...(await page.locator('[data-testid^="tab-"]:is(button)').all())]) {
      if (await trigger.isVisible()) break;
      if (tab) await tab.click().catch(() => {});
      await L.sleep(250);
      const more = page.locator('details:not([open]) > summary:visible').first();
      if (!(await trigger.isVisible()) && (await more.count())) await more.click();
      if (!(await trigger.isVisible()) && (await block.isVisible())) await block.click();
      await L.sleep(150);
    }
    if (!(await trigger.isVisible())) await k.show(page, `${box}-trigger`);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.getByTestId(`${box}-search`).first().waitFor({ timeout: 5000 });
    await L.sleep(700);
    return trigger;
  };

  await k.scenario('DVX-BS-09', async (t) => {
    const page = await k.as('t7t');
    const mate = (await k.pg.query('SELECT id, "firstName", "lastName" FROM users WHERE username = $1', [L.username('t7b')])).rows[0];
    for (const [form, url, box] of OFFICERS) {
      await k.go(page, url);
      const trigger = await openBox(page, box);
      const people = page.locator(`[data-testid^="${box}-option-"]`);
      t.ok(`${form}: people to choose`, (await people.count()) > 0, await people.count());
      await page.keyboard.type(`${mate.lastName} ${mate.firstName}`, { delay: 20 });
      await L.sleep(400);
      const one = page.getByTestId(`${box}-option-${mate.id}`).first();
      if (!t.ok(`${form}: a colleague is found by name`, (await one.count()) > 0)) continue;
      await one.click();
      t.ok(`${form}: and chosen`, (await trigger.innerText()).includes(mate.firstName));
    }
    const other = await k.fresh('BS9');
    await k.signIn(other.page, L.username('t7a'), k.state.password);
    await other.page.route('**/admin/users/options', (r) => r.abort());
    await k.go(other.page, '/vu-viec/new');
    await openBox(other.page, 'field-investigatorId');
    const failed = other.page.getByTestId('field-investigatorId-load-failed');
    t.ok('a list that did not load is said so', await k.appears(failed, 15000));
    t.ok('not "nothing to choose"', (await other.page.getByText('Chưa có dữ liệu để chọn').count()) === 0);
    await k.layout(t, other.page, 'load failed');
    await other.context.close();
  });

  await k.scenario('DVX-BS-10', async (t) => {
    const page = await k.as('t7a');
    const box = 'field-loaiThongTin';
    for (const key of ['Enter', 'Tab']) {
      await k.go(page, '/vu-viec/new');
      const trigger = await openBox(page, box);
      await page.keyboard.type('Tố giác', { delay: 40 });
      await L.sleep(700);
      await page.keyboard.press(key);
      await L.sleep(300);
      t.ok(`the name, then ${key}: chosen`, (await trigger.innerText()).trim() === 'Tố giác', await trigger.innerText());
      const at = await page.evaluate(() => document.activeElement?.tagName);
      if (key === 'Tab') t.ok('the keyboard goes on in the form', at !== 'BODY', at);
    }
    await k.go(page, '/vu-viec/new');
    const trigger = await openBox(page, box);
    const before = await trigger.innerText();
    await page.keyboard.type('Tố', { delay: 40 });
    await L.sleep(700);
    await page.keyboard.press('Enter');
    t.ok('half a name: says how to choose', await k.appears(page.getByTestId(`${box}-enter-hint`), 3000));
    t.ok('and chooses nothing', (await trigger.innerText()) === before);
    await k.layout(t, page, 'hint');
    await page.keyboard.press('Escape');
  });

  await k.scenario('DVX-BS-11', async (t) => {
    const kit = await k.wards();
    const w = await kit.make('BS11W', 'APPROVED');
    const day = (iso) => iso.slice(0, 10).split('-').reverse().join('/');
    const first = (await kit.read(w.id)).resultDueOn;
    const later = new Date(Date.parse(first) + 30 * 86400000).toISOString().slice(0, 10);
    const page = await k.as('td');
    await k.go(page, `/ho-so-phan-cong/${w.id}`);
    await k.id(page, 'ward-extend').click();
    await k.id(page, 'ward-dialog-extend-date').fill('2099-12-31');
    const effect = await k.textOf(k.id(page, 'ward-dialog-extend-effect'));
    t.ok('old day, new day and days added before confirming', effect.includes(day(first)) && effect.includes('31/12/2099') && /thêm [\d.]+ ngày/.test(effect), effect);
    await k.id(page, 'ward-dialog-extend-reason').fill('UATDV');
    await k.id(page, 'ward-dialog-extend-confirm').click();
    t.ok('refused, naming the limit', await k.appears(page.getByRole('alert').filter({ hasText: '2 năm' })));
    await k.layout(t, page, 'extend dialog');
    await k.id(page, 'ward-dialog-extend-date').fill(later);
    await k.id(page, 'ward-dialog-extend-confirm').click();
    t.ok('extended by a month', await k.appears(k.id(page, 'ward-result-due-on').filter({ hasText: day(later) })));
    await k.id(page, 'ward-withdraw-extension').click();
    await k.id(page, 'ward-dialog-withdraw-extension-reason').fill('UATDV gõ nhầm');
    t.ok('names the day it returns to', (await k.textOf(k.id(page, 'ward-dialog-withdraw-extension'))).includes(day(first)));
    await k.id(page, 'ward-dialog-withdraw-extension-confirm').click();
    t.ok('the first deadline again', await k.appears(k.id(page, 'ward-result-due-on').filter({ hasText: day(first) })));
    t.ok('nothing left to take back', !(await k.has(page, 'ward-withdraw-extension')));
    t.ok('both changes in the history', (await k.id(page, 'ward-deadline-history').locator('li').count()) === 2);
  });

  await k.scenario('DVX-BS-14', async (t) => {
    const page = await k.as('t7a');
    const box = 'field-loaiThongTin';
    const leave = async () => {
      page.dismissNext = true;
      page.lastDialog = null;
      await page.getByTestId('sidebar-item-dashboard').first().click({ timeout: 5000 }).catch(() => {});
      await L.sleep(900);
      page.dismissNext = false;
      return new URL(page.url()).pathname;
    };
    for (const [form, url] of FORMS) {
      await k.go(page, url);
      await openBox(page, box);
      await page.locator(`[data-testid^="${box}-option-"]`).first().click();
      const at = await leave();
      t.ok(`${form}: only a hand-drawn select changed, asks before leaving`, at === url, page.lastDialog ?? at);
      await k.go(page, url);
      await openBox(page, box);
      await page.keyboard.type('Tố', { delay: 40 });
      await page.keyboard.press('Escape');
      const gone = await leave();
      t.ok(`${form}: only searched in it, leaves at once`, gone !== url, gone);
    }
  });

  // ── BH-63: a wrong conversion is taken back ─────────────────────────────────────────────────────────────────────
  const { data, pg, api, id } = k;
  const linked = async (p) => (await pg.query('SELECT status::text, "linkedIncidentId", "linkedCaseId" FROM petitions WHERE id = $1', [p.id])).rows[0];
  const converting = (p, name) => api.call('t7a', 'GET', `/petitions/${p.id}`).then((r) => api.call('t7a', 'POST', `/petitions/${p.id}/convert-incident`, { incidentName: name, incidentType: 'Khác', expectedUpdatedAt: r.body.data.updatedAt }));
  const openPetition = async (page, p, button) => {
    await k.go(page, `/petitions/${p.id}/edit`);
    await id(page, button).waitFor({ timeout: 20000 });
  };

  await k.scenario('DVX-BS-15', async (t) => {
    const page = await k.as('t7a');
    const plain = await data.make('BS15a', 't7a', { senderAddress: '1 Đường UATDV' });
    const filed = await data.make('BS15b', 't7a', { senderAddress: '1 Đường UATDV' });
    const up = await api.upload('ql', '/documents', { title: `UATDV ${data.run}`, petitionId: filed.id }, 'uatdv.pdf', 'application/pdf', L.PDF);
    t.ok('set-up: a file on the second petition', up.status === 201, up.status);
    for (const [kind, p, column] of [['incident', plain, 'linkedIncidentId'], ['case', filed, 'linkedCaseId']]) {
      const before = await linked(p);
      const name = `Chuyển nhầm UATDV ${data.run} ${kind}`;
      const convert = async () => {
        await openPetition(page, p, 'btn-convert-petition');
        await id(page, 'btn-convert-petition').click();
        await id(page, `convert-option-${kind}`).click();
        const note = await k.textOf(id(page, 'convert-undo-note'));
        t.ok(`${kind}: says before converting how it is taken back`, note.includes('Hoàn tác chuyển đổi') && note.includes('72 giờ'), note.slice(0, 60));
        await k.layout(t, page, `${kind} convert dialog`);
        await id(page, `convert-${kind}-name`).fill(name);
        if (kind === 'incident') await id(page, 'convert-incident-type').fill('Tin báo UATDV');
        else {
          await id(page, 'convert-case-crime').fill('Trộm cắp');
          await id(page, 'convert-case-jurisdiction').fill('PC02');
        }
        await L.sleep(400);
        await id(page, 'convert-submit').click();
        const made = await page.waitForURL(/\/(incidents|vu-viec|cases)\//, { timeout: 15000 }).then(() => true, () => false);
        t.ok(`${kind}: converted`, made, made ? 'opened' : await k.textOf(id(page, 'convert-modal')));
        return (await linked(p))[column];
      };
      const record = await convert();
      await openPetition(page, p, 'btn-undo-conversion');
      await id(page, 'btn-undo-conversion').click();
      await id(page, 'undo-conversion-reason').waitFor();
      const said = await k.textOf(id(page, 'undo-conversion'));
      t.ok(`${kind}: names what is deleted`, said.includes(name) && said.includes('bị xoá khỏi danh sách'), said.slice(0, 80));
      await k.layout(t, page, `${kind} undo dialog`);
      await id(page, 'undo-conversion-confirm').click();
      t.ok(`${kind}: asks for a reason`, await k.appears(page.getByText('Nhập lý do hoàn tác.')));
      t.ok(`${kind}: and nothing is done yet`, (await linked(p))[column] === record);
      await id(page, 'undo-conversion-reason').fill('UATDV chuyển nhầm');
      await id(page, 'undo-conversion-confirm').click();
      t.ok(`${kind}: says it is done`, await k.appears(page.getByText('Đã hoàn tác chuyển đổi của đơn')));
      t.ok(`${kind}: "Chuyển đổi" is offered again`, await k.appears(id(page, 'btn-convert-petition'), 15000));
      const after = await linked(p);
      t.ok(`${kind}: the petition is as before`, after[column] === null && after.status === before.status, `${before.status} -> ${after.status}`);
      const gone = await api.call('t7a', 'GET', `/${kind}s/${record}`);
      t.ok(`${kind}: the record is gone`, gone.status === 404, gone.status);
      if (kind === 'case') {
        const file = (await pg.query('SELECT "petitionId", "caseId", "deletedAt" FROM documents WHERE id = $1', [up.body.data.id])).rows[0];
        t.ok('the file is still on the petition', file.petitionId === p.id && !file.caseId && !file.deletedAt);
      }
      const again = await convert();
      t.ok(`${kind}: converted again, with the same name`, !!again && again !== record);
    }
  });

  await k.scenario('DVX-BS-16', async (t) => {
    const p = await data.make('BS16a', 't7a', { senderAddress: '1 Đường UATDV' });
    const made = await converting(p, `Không hoàn tác UATDV ${data.run}`);
    const incident = made.body.data.incident.id;
    const blocked = async (who, petition) => {
      const page = await k.as(who);
      await openPetition(page, petition, 'btn-undo-conversion');
      await id(page, 'btn-undo-conversion').click();
      await id(page, 'undo-conversion-blocked').waitFor();
      await k.layout(t, page, `${who} blocked dialog`);
      return [await k.textOf(id(page, 'undo-conversion-blocked')), await k.has(page, 'undo-conversion-confirm')];
    };
    const mate = await blocked('t7b', p);
    t.ok('a colleague is told who may', mate[0].includes('người đã chuyển đơn') && !mate[1], mate[0]);
    const undo = (who, petition) => api.call(who, 'POST', `/petitions/${petition.id}/undo-conversion`, { reason: 'UATDV' });
    const refused = [(await undo('t7b', p)).status, (await undo('t8a', p)).status];
    t.ok('the server refuses both', refused.every((s) => s === 403), refused.join(','));
    const up = await api.upload('ql', '/documents', { title: `UATDV ${data.run}`, incidentId: incident }, 'uatdv.pdf', 'application/pdf', L.PDF);
    t.ok('set-up: a file on the incident', up.status === 201, up.status);
    const worked = await blocked('t7a', p);
    t.ok('work on the incident is named', worked[0].includes('1 tệp') && !worked[1], worked[0]);
    t.ok('nothing changed', (await linked(p)).linkedIncidentId === incident);

    const late = await data.make('BS16b', 't7a', { senderAddress: '1 Đường UATDV' });
    const old = (await converting(late, `Chuyển đã lâu UATDV ${data.run}`)).body.data.incident.id;
    await pg.query(`UPDATE incidents SET "createdAt" = "createdAt" - interval '80 hours' WHERE id = $1`, [old]);
    const tooLate = await blocked('t7a', late);
    t.ok('too late: sent to an administrator', tooLate[0].includes('72 giờ') && tooLate[0].includes('quản trị viên') && !tooLate[1], tooLate[0]);
    const admin = await undo('ql', late);
    t.ok('an administrator takes it back', admin.status === 200 && (await linked(late)).linkedIncidentId === null, admin.status);
  });
};
