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
};
