/** Scenarios added on 31/12/2026. Oracle: uat/added/don-vi-xu-ly-bo-sung.md. */
const { wardKit } = require('../ward.cjs');

module.exports = async ({ L, api, pg, s }) => {
  const { scenario, d, brief, rowsOf, UNIT } = L;
  const SWITCH = 'THONG_BAO_DON_VI_XU_LY';
  /** The bell of `who` about one petition. Notices are written after the answer, so a new one is waited for. */
  const bell = async (who, p, want = 0) => {
    for (let i = 0; ; i += 1) {
      const rows = rowsOf((await api.call(who, 'GET', '/notifications?limit=50')).body).filter((n) => JSON.stringify(n).includes(p.id));
      if (rows.length > want || (want > 0 && rows.length === want) || i >= 8) return rows;
      await L.sleep(250);
    }
  };

  await scenario('DVX-BS-01', async (t) => {
    t.note('server side (opening the petition from the bell is a screen check)');
    const p = await s.given('BS1', 'Tổ công tác Số 7');
    t.ok('one notice at the unit', (await bell('t7a', p, 1)).length === 1, (await bell('t7a', p, 1)).length);
    const saved = await s.edit(p, 'd1b', { notes: `UATDV ${s.run} sửa` });
    t.ok('edit of another field saved', saved.status === 200, brief(saved));
    const rows = await bell('t7a', p);
    t.ok('still one notice after that edit', rows.length === 1, rows.length);
    const text = `${rows[0]?.title} ${rows[0]?.message ?? rows[0]?.body ?? rows[0]?.content}`;
    t.ok('names no sender and no content', !text.includes(s.run) && !text.includes(p.senderName), text);
    t.ok('nothing to the person who assigned it', (await bell('d1b', p)).length === 0, 0);
  });

  await scenario('DVX-BS-02', async (t) => {
    const p = await s.given('BS2', 'Tổ công tác Số 7');
    const own = (await bell('t7a', p, 1)).length;
    const words = `Kết quả riêng ${s.run}`;
    const made = await s.report(p, 't7a', words);
    t.ok('report saved', made.status === 201, brief(made));
    const rows = await bell('d1b', p, 1);
    t.ok('sender side has 1 notice', rows.length === 1, rows.length);
    t.ok('it does not carry the content', !JSON.stringify(rows).includes(words), 'checked');
    t.ok('nothing new at the one who reported', (await bell('t7a', p)).length === own, own);
    const set = (value) => api.call('ql', 'PUT', `/settings/${SWITCH}`, { value });
    const off = await set('false');
    try {
      t.ok('administrator turns it off', off.status === 200, brief(off));
      t.ok('second report saved', (await s.report(p, 't7a', `${words} 2`)).status === 201);
      const after = await bell('d1b', p, 2);
      t.ok('no new notice when off', after.length === 1, after.length);
    } finally {
      const on = await set('true');
      t.ok('switch put back', on.status === 200, brief(on));
    }
  });

  await scenario('DVX-BS-03', async (t) => {
    const made = [];
    for (let i = 0; i < 3; i += 1) made.push(await s.given(`BS3-${i}`, 'Tổ công tác Số 7'));
    const ids = async (more) => (await s.list('t7a', s.run, more)).map((r) => r.id);
    const split = async () => ({ all: await ids(''), no: await ids('&reported=NO'), yes: await ids('&reported=YES') });
    const before = await split();
    t.ok('the two filters add up to the list', before.no.length + before.yes.length === before.all.length && made.every((p) => before.no.includes(p.id)), `${before.no.length}+${before.yes.length}/${before.all.length}`);
    await s.report(made[0], 't7a', 'Đã làm việc');
    const after = await split();
    t.ok('the reported one moved', !after.no.includes(made[0].id) && after.yes.includes(made[0].id), `${after.no.length}+${after.yes.length}/${after.all.length}`);
    t.ok('they still add up', after.no.length + after.yes.length === after.all.length);
    const tile = async () => d(await api.call('t7a', 'GET', '/dashboard/stats'))?.awaitingReport;
    const waiting = async () => (await api.call('t7a', 'GET', '/petitions?reported=WAITING&limit=1')).body;
    const total = (b) => b?.total ?? b?.data?.total ?? b?.meta?.total;
    const [n, list] = [await tile(), await waiting()];
    t.ok('home tile = its list', typeof n === 'number' && n === total(list), `${n}/${total(list)}`);
  });

  await scenario('DVX-BS-04', async (t) => {
    const kit = await wardKit(api, pg, s.run);
    const { proposedInvestigatorId, ...content } = kit.content('BS4');
    const res = await api.call('t7a', 'POST', '/ward-assignments', { ...content, proposedInvestigatorId, assignedTeamId: kit.teams.ph });
    if (!t.ok('unit saves a draft for a ward', res.status === 201, brief(res))) return;
    const id = d(res).id;
    const as = async (who) => (await api.call(who, 'GET', `/ward-assignments/${id}`)).status;
    t.ok('its author opens it', (await as('t7a')) === 200, await as('t7a'));
    t.ok('a colleague does not', [403, 404].includes(await as('t7t')), await as('t7t'));
    const mine = d(await api.call('t7a', 'GET', `/ward-assignments/${id}`));
    const sent = await api.call('t7a', 'POST', `/ward-assignments/${id}/submit`, { expectedUpdatedAt: mine.updatedAt });
    t.ok('submitted', sent.status < 300, brief(sent));
    t.ok('after that the author no longer sees it', [403, 404].includes(await as('t7a')), await as('t7a'));
    t.ok('PC02 sees it', (await as('td')) === 200, await as('td'));
  });

  await scenario('DVX-BS-05', async (t) => {
    t.note('d1b is given the reach the template of Tổ 2 carries on production, and gets its own rights back at the end');
    const stamp = Date.now();
    const held = await s.old('BS5A', { assignedTeamId: UNIT.t7 });
    const free = await s.old('BS5B', {});
    const ALL = { 'read:Petition': 'ALL', 'edit:Petition': 'ALL', 'reportResult:Petition': 'ALL' };
    t.ok('reach given', await L.overrides(api, 'd1b', { ...L.OVERRIDES.d1b, ...ALL }));
    try {
      const get = async (who, p) => (await api.call(who, 'GET', `/petitions/${p.id}`)).status;
      t.ok('opens an old petition of Tổ 7', (await get('d1b', held)) === 200, await get('d1b', held));
      const saved = await s.edit(held, 'd1b', { notes: `UATDV ${stamp}` });
      t.ok('edits it', saved.status === 200 && (await s.detail(held)).notes === `UATDV ${stamp}`, brief(saved));
      t.ok('refused the one no unit holds', [403, 404].includes(await get('d1b', free)), await get('d1b', free));
      for (const who of ['t1a', 't8a']) t.ok(`${who} refused`, [403, 404].includes(await get(who, held)), await get(who, held));
    } finally {
      t.ok('rights put back', await L.overrides(api, 'd1b'));
    }
  });
};
