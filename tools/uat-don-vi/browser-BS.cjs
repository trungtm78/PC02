/** Screen part of uat/added: DVX-BS-06, typed with a real keyboard on both engines (jsdom cannot show this fault). */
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
};
