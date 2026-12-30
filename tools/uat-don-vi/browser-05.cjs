/** DVX-05 web part: forced password change (BR-19) and Tổ 10 after the tools (BR-20). */
module.exports = async (k) => {
  const { L, data, as, id, has, list, layout, scenario, api, go } = k;

  await scenario('DVX-05-06', async (t) => {
    // The workbook passwords are not kept by the set-up; the forced change is walked with one account of each kind
    // whose flag is set here and whose password is put back afterwards.
    for (const label of ['d4a', 'cs2a', 't7c']) {
      const username = label === 't7c' ? 'tct7.canbo3' : L.username(label);
      const old = (await k.pg.query('SELECT "passwordHash" FROM users WHERE username = $1', [username])).rows[0].passwordHash;
      await k.pg.query('UPDATE users SET "mustChangePassword" = true WHERE username = $1', [username]);
      const own = await k.fresh(label);
      try {
        const page = own.page;
        await page.goto(`${k.WEB}/login`);
        await page.locator('#username').fill(username);
        await page.locator('#password').fill(k.state.password);
        await page.locator('button[type=submit]').click();
        await page.waitForURL(/first-login-change-password/, { timeout: 15000 });
        t.ok(`${username}: taken to the change screen`, true);
        await layout(t, page, `change password ${label}`);
        const next = `Uat-${data.run}-Moi!9a`;
        await page.locator('#new-password').fill(next);
        await page.locator('#confirm-password').fill(next);
        await page.locator('button[type=submit]').click();
        const inside = await page.waitForURL((u) => !/login|first-login/.test(u.pathname), { timeout: 15000 }).then(() => true, () => false);
        t.ok(`${username}: in after the change`, inside, new URL(page.url()).pathname);
        const stale = await api.login(username, k.state.password);
        t.ok(`${username}: old password refused`, !stale.token && stale.status === 401, stale.status);
      } finally {
        await k.pg.query('UPDATE users SET "passwordHash" = $1, "mustChangePassword" = false WHERE username = $2', [old, username]);
        await own.context.close();
      }
    }
    t.notRun('"every row of the Excel file signs in" needs the workbooks of the account tool (command-line part)');
  });

  await scenario('DVX-05-09', async (t) => {
    const p = await data.given('TEN', 'Tổ công tác Số 10');
    const page = await as('t10a');
    await list(page);
    t.ok('t10a enters a result', (await k.openPopup(page, p)) && (await k.report(page, 'Tổ 10 báo cáo UATDV')));
    await id(page, 'btn-dong-ket-qua').click();
    t.ok('t10a: no create button', (await page.getByRole('button', { name: /Tạo mới|Tạo đơn thư mới/ }).count()) === 0);
    await go(page, '/petitions/new');
    await L.sleep(2000);
    t.note(`/petitions/new by address shows: ${(await has(page, 'field-senderName')) ? 'the form' : 'no form'}`);
    const res = await api.call('t10a', 'POST', '/petitions', { receivedDate: '2026-12-30', senderName: `t10 UATDV ${data.run}`, crimeChinhId: k.state.crimeId, detailContent: 'UATDV' });
    t.ok('direct create 403', res.status === 403, L.brief(res));
    t.notRun('step 1 (old accounts doi4/doi5 count only Đội 4) needs their passwords, which this UAT does not hold');
  });
};
