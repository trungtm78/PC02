/** DVX-03: the column "Thời điểm báo cáo" (S-01), BR-14, AC-24..AC-27. */
const UNIT7 = 'Tổ công tác Số 7';

module.exports = async (k) => {
  const { L, data, as, id, appears, textOf, list, rowOf, layout, scenario, api } = k;
  const headers = (page) => page.locator('thead th').allInnerTexts().then((a) => a.map((s) => s.replace(/\s+/g, ' ').trim()));
  const after = (names) => {
    const i = names.findIndex((n) => /^Kết quả xử lý/i.test(n));
    return i >= 0 && /^Thời điểm báo cáo/i.test(names[i + 1] ?? '');
  };
  /** The cell of a row under the column titled `title`. */
  const cell = async (page, p, title) => {
    const i = (await headers(page)).findIndex((n) => n.toLowerCase().startsWith(title.toLowerCase()));
    return textOf(rowOf(page, p).locator('td').nth(i));
  };

  await scenario('DVX-03-01', async (t) => {
    const done = await data.reported('C1', 3);
    const none = await data.given('C1b', UNIT7);
    // A layout saved before the column existed: every column but the new one, in the old order.
    const key = 'petitions';
    const page = await as('d1b');
    await list(page);
    // Saving any layout first (hide and show a column), then removing the new key from what was saved.
    await id(page, 'btn-column-picker').click();
    await id(page, 'column-toggle-ketQuaBaoCaoLuc').click();
    await id(page, 'column-toggle-ketQuaBaoCaoLuc').click();
    await page.keyboard.press('Escape');
    await L.sleep(1500);
    const saved = (await k.pg.query('SELECT "id", "columns" FROM "user_table_layouts" WHERE "userId" = $1 AND "tableKey" = $2', ['uatdv-u-d1b', key])).rows[0];
    const without = (v) =>
      Array.isArray(v)
        ? v.filter((x) => x !== 'ketQuaBaoCaoLuc' && x?.key !== 'ketQuaBaoCaoLuc').map(without)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).filter(([n]) => n !== 'ketQuaBaoCaoLuc').map(([n, x]) => [n, without(x)]))
          : v;
    if (saved) await k.pg.query('UPDATE "user_table_layouts" SET "columns" = $1 WHERE "id" = $2', [JSON.stringify(without(saved.columns)), saved.id]);
    else t.note('no layout was saved for d1b');
    await page.evaluate(() => Object.keys(localStorage).filter((x) => /cot|column|layout/i.test(x)).forEach((x) => localStorage.setItem(x, localStorage.getItem(x).replace(/"ketQuaBaoCaoLuc",?/g, ''))));
    await list(page);
    const names = await headers(page);
    t.ok('column right after the result column', after(names), names.join(' | ').slice(0, 200));
    // The reporting unit stands on a second line of the cell (BH-24).
    const shown = (await cell(page, done, 'Thời điểm báo cáo')).slice(0, 16);
    t.ok('dd/MM/yyyy HH:mm', /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(shown), shown);
    t.ok('not reported: "—"', (await cell(page, none, 'Thời điểm báo cáo')) === '—');
    await layout(t, page, 'list with the column');
    await id(page, 'btn-column-picker').click();
    await id(page, 'column-toggle-ketQuaBaoCaoLuc').click();
    await page.keyboard.press('Escape');
    await L.sleep(1500);
    await page.reload();
    await appears(page.locator('tbody tr'));
    await L.sleep(800);
    t.ok('hidden stays hidden after reload', !(await headers(page)).some((n) => /^Thời điểm báo cáo/i.test(n)));
    await id(page, 'btn-column-picker').click();
    await id(page, 'column-toggle-ketQuaBaoCaoLuc').click();
    await page.keyboard.press('Escape');
    await L.sleep(1000);
  });

  await scenario('DVX-03-02', async (t) => {
    const a = await data.reported('S1', 1);
    const b = await data.reported('S2', 1);
    const c = await data.given('S3', UNIT7);
    const page = await as('ql');
    const orderOf = async () => {
      const texts = await page.locator('tbody tr').allInnerTexts();
      return [a, b, c].map((p) => texts.findIndex((x) => x.includes(p.senderName)));
    };
    await list(page);
    const title = page.locator('thead th').filter({ hasText: 'Thời điểm báo cáo' });
    const press = async () => {
      await (await title.locator('button').count() ? title.locator('button').first() : title).click();
      await L.sleep(1000);
      await rowOf(page, a).waitFor({ timeout: 15000 }).catch(() => {});
      await L.sleep(500);
    };
    await press();
    const first = await orderOf();
    await press();
    const second = await orderOf();
    const [up, down] = first[0] < first[1] ? [first, second] : [second, first];
    t.ok('both directions order by the moment', up[0] < up[1] && down[1] < down[0], `${first} / ${second}`);
    t.ok('without a moment last in both directions', first[2] > Math.max(first[0], first[1]) && second[2] > Math.max(second[0], second[1]), `${first} / ${second}`);
    // The whole list, not only the records of this run: the last page of each direction.
    for (const dir of ['asc', 'desc']) {
      const head = L.d(await api.call('ql', 'GET', `/petitions?${L.WIDE}&limit=20&sortBy=ketQuaBaoCaoLuc&sortOrder=${dir}`));
      const total = (await api.call('ql', 'GET', `/petitions?${L.WIDE}&limit=1`)).body?.total ?? 0;
      const last = L.rowsOf((await api.call('ql', 'GET', `/petitions?${L.WIDE}&limit=20&offset=${Math.max(0, total - 20)}&sortBy=ketQuaBaoCaoLuc&sortOrder=${dir}`)).body);
      t.ok(`${dir}: the last page of all petitions has no moment`, total > 20 && last.length > 0 && !last[last.length - 1].ketQuaBaoCaoLuc && !!head, `total ${total}`);
    }
  });

  await scenario('DVX-03-03', async (t) => {
    const at = ['2026-12-31T16:59:00Z', '2026-12-31T17:30:00Z', '2027-01-01T16:59:00Z'];
    const made = [];
    for (const [i, iso] of at.entries()) {
      const p = await data.given(`N${i}`, UNIT7);
      await k.pg.query('UPDATE petitions SET "ketQuaBaoCaoLuc" = $1 WHERE id = $2', [iso.replace('T', ' ').replace('Z', ''), p.id]);
      made.push(p);
    }
    t.note('report moments set by SQL (the server clock cannot be moved)');
    const page = await as('ql');
    const found = async (day) => {
      await list(page, data.run, `&petitions_tk=${encodeURIComponent(`ketQuaBaoCaoLuc~${day}`)}`);
      const texts = await page.locator('tbody tr').allInnerTexts();
      return made.map((p) => (texts.some((x) => x.includes(p.senderName)) ? 1 : 0)).join('');
    };
    await k.go(page, '/petitions');
    await appears(page.getByRole('combobox', { name: 'Tìm kiếm trong danh sách' }));
    const one = await found('01/01/2027');
    const two = await found('31/12/2026');
    t.ok('01/01/2027 finds 00:30 and 23:59', one === '011', `${one} chips: ${await textOf(k.id(page, 'the-tim-kiem'))}`);
    t.ok('31/12/2026 finds only 23:59 of that day', two === '100', two);
    await k.pg.query('UPDATE petitions SET "ketQuaBaoCaoLuc" = NULL WHERE id = ANY($1)', [made.map((p) => p.id)]);
  });

  await scenario('DVX-03-04', async (t) => {
    await data.reported('X1', 1);
    const page = await as('t7a');
    await list(page, '');
    await appears(id(page, 'so-dong-khop-bo-loc'));
    const total = Number((await textOf(id(page, 'so-dong-khop-bo-loc'))).replace(/\D/g, ''));
    const names = await headers(page);
    const column = names.findIndex((n) => /^Thời điểm báo cáo/i.test(n));
    const onScreen = [];
    for (const row of (await page.locator('tbody tr').all()).slice(0, 10)) {
      const tds = await row.locator('td').allInnerTexts();
      onScreen.push(tds[column].trim().split('\n')[0].trim());
    }
    const rows = await k.exported(page, page.getByRole('button', { name: /Xuất Excel \(đang xem\)/ }));
    const head = rows.findIndex((r) => r.some((c) => /^Thời điểm báo cáo/i.test(c)));
    const h = head >= 0 ? rows[head] : [];
    const i = h.findIndex((c) => /^Thời điểm báo cáo/i.test(c));
    t.ok('Excel column right after the result column', i > 0 && /^Kết quả xử lý/i.test(h[i - 1]), h.slice(Math.max(0, i - 2), i + 1).join(' | '));
    // Data rows carry a number; the lines under the table (who exported, when) do not.
    const stt = h.findIndex((c) => /^STT/i.test(c));
    const body = rows.slice(head + 1).filter((r) => /\d/.test(r[stt] ?? ''));
    // The database is shared with other runs: the total is read again after the export.
    await list(page, '');
    await appears(id(page, 'so-dong-khop-bo-loc'));
    const now = Number((await textOf(id(page, 'so-dong-khop-bo-loc'))).replace(/\D/g, ''));
    t.ok('row count equals the total on screen', body.length === total || body.length === now, `${body.length} / ${total} then ${now}`);
    const same = onScreen.filter((v, n) => (v === '—' ? ['', '—'].includes(body[n]?.[i] ?? '') : body[n]?.[i] === v)).length;
    t.ok('first rows: same values', same === onScreen.length && same > 0, `${same}/${onScreen.length}`);
  });
};
