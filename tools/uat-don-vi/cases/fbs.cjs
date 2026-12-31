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

  await scenario('DVX-BS-07', async (t) => {
    const p = await s.given('BS7', 'Tổ công tác Số 7');
    const owed = async (who) => (await s.list(who, p.senderName, '&reported=WAITING')).some((r) => r.id === p.id);
    const tile = async (who) => d(await api.call(who, 'GET', '/dashboard/stats'))?.awaitingReport;
    t.ok('waits for Tổ 7', await owed('t7a'));
    t.ok('Tổ 7 reports', (await s.report(p, 't7a', 'Tổ 7 báo cáo')).status === 201);
    t.ok('no longer waits for Tổ 7', !(await owed('t7a')));
    const before = await tile('t8a');
    const moved = await s.edit(p, 'd1b', { donViGiaiQuyet: 'Tổ công tác Số 8', huongXuLy: 'GIAO_DON' });
    t.ok('moved to Tổ 8', moved.status === 200, brief(moved));
    t.ok('waits for Tổ 8', await owed('t8a'));
    t.ok('home tile of Tổ 8 is one more', (await tile('t8a')) === before + 1, `${before} -> ${await tile('t8a')}`);
    t.ok('Tổ 8 reports', (await s.report(p, 't8a', 'Tổ 8 báo cáo')).status === 201);
    t.ok('no longer waits for Tổ 8', !(await owed('t8a')) && (await tile('t8a')) === before, await tile('t8a'));
  });

  await scenario('DVX-BS-08', async (t) => {
    const ask = (who) => api.call(who, 'POST', '/auth/change-password', { currentPassword: `Sai-${Date.now()}aA!`, newPassword: `Moi-${Date.now()}aA!` });
    for (const who of ['t7a', 'd4t']) {
      const res = await ask(who);
      t.ok(`${who} may change it (only the wrong current one is refused)`, res.status === 401, brief(res));
    }
    // cp sits at the shared desk for a moment, then goes back to its own unit.
    const desk = (await pg.query(`SELECT "id" FROM "teams" WHERE "name" = 'Bàn nhập hồ sơ phường/xã' AND "isActive"`)).rows[0]?.id;
    if (!desk) return t.notRun('this copy has no shared desk');
    const home = (await pg.query(`SELECT "teamId" FROM "user_teams" WHERE "userId" = 'uatdv-u-cp'`)).rows[0];
    const sit = async (teamId) => {
      await pg.query(`UPDATE "user_teams" SET "teamId" = $1 WHERE "userId" = 'uatdv-u-cp'`, [teamId]);
      await L.sleep(6500);
    };
    try {
      await sit(desk);
      const res = await ask('cp');
      t.ok('the shared desk may not', res.status === 403 && JSON.stringify(res.body).includes('SHARED_ACCOUNT_PASSWORD_BY_ADMIN'), brief(res));
    } finally {
      await sit(home.teamId);
      t.ok('cp is back in its unit', (await ask('cp')).status === 401);
    }
  });

  await scenario('DVX-BS-09', async (t) => {
    t.note('server side (the boxes themselves are a screen check)');
    for (const who of ['t7t', 't7a']) {
      const res = await api.call(who, 'GET', '/admin/users/options');
      const people = rowsOf(res.body);
      t.ok(`${who} reads whom to choose, colleagues included`, res.status === 200 && people.some((u) => u.username === L.username('t7b')), `${res.status}, ${people.length} people`);
      t.ok('nothing in it to reach or manage an account', people.every((u) => !('email' in u) && !('phone' in u) && !('role' in u)), Object.keys(people[0] ?? {}).join(','));
    }
    const managed = await api.call('t7a', 'GET', '/admin/users');
    t.ok('the management list stays closed', managed.status === 403, brief(managed));
  });

  await scenario('DVX-BS-11', async (t) => {
    const kit = await wardKit(api, pg, s.run);
    const w = await kit.make('BS11', 'APPROVED');
    const now = async () => kit.read(w.id);
    const first = (await now()).resultDueOn.slice(0, 10);
    const later = new Date(Date.parse(first) + 30 * 86400000).toISOString().slice(0, 10);
    const far = await kit.stamped('td', 'POST', w.id, '/deadline/extend', { newDueOn: '2099-12-31', reason: 'UATDV' });
    t.ok('2099 refused, naming the limit', far.status === 400 && JSON.stringify(far.body).includes('WARD_EXTEND_TOO_FAR'), brief(far));
    t.ok('nothing to take back yet', !(await now()).can.withdrawExtension);
    const ext = await kit.stamped('td', 'POST', w.id, '/deadline/extend', { newDueOn: later, reason: 'UATDV' });
    t.ok('a month later accepted', ext.status < 300 && (await now()).resultDueOn.startsWith(later), brief(ext));
    const bare = await kit.stamped('td', 'POST', w.id, '/deadline/withdraw', { reason: ' ' });
    t.ok('taking it back needs a reason', bare.status === 400, brief(bare));
    const ward = await kit.stamped('ph', 'POST', w.id, '/deadline/withdraw', { reason: 'UATDV' });
    t.ok('the ward unit may not', ward.status === 403, brief(ward));
    const back = await kit.stamped('td', 'POST', w.id, '/deadline/withdraw', { reason: 'UATDV gõ nhầm' });
    const after = await now();
    t.ok('the first deadline again', back.status < 300 && after.resultDueOn.startsWith(first), `${brief(back)} ${after.resultDueOn}`);
    t.ok('both changes stay in the history', after.deadlineChanges.length === 2 && !after.can.withdrawExtension, after.deadlineChanges.length);
  });

  await scenario('DVX-BS-12', async (t) => {
    const p = await s.given('BS12', 'Tổ công tác Số 7');
    t.ok('Tổ 7 reports', (await s.report(p, 't7a', 'Tổ 7 báo cáo')).status === 201);
    const res = await api.call('ql', 'PATCH', `/petitions/${p.id}/assign`, { assignedTeamId: UNIT.t8, expectedUpdatedAt: (await s.detail(p)).updatedAt });
    t.ok('assigned to Tổ 8', res.status === 200, brief(res));
    t.ok('Tổ 8 is the processing unit', (await s.detail(p)).donViGiaiQuyet === 'Tổ công tác Số 8', (await s.detail(p)).donViGiaiQuyet);
    t.ok('waits for Tổ 8', (await s.list('t8a', p.senderName, '&reported=WAITING')).some((r) => r.id === p.id));
    t.ok('Tổ 8 is told', (await bell('t8a', p, 1)).length === 1);
    const opened = await api.call('t7a', 'GET', `/petitions/${p.id}`);
    t.ok('Tổ 7 no longer opens it', [403, 404].includes(opened.status), brief(opened));
    const late = await s.report(p, 't7a', 'Tổ 7 báo cáo nữa');
    t.ok('nor reports on it', [403, 404].includes(late.status), brief(late));
    t.ok('Tổ 8 reports', (await s.report(p, 't8a', 'Tổ 8 báo cáo')).status === 201);
  });

  await scenario('DVX-BS-13', async (t) => {
    // Scratch teams under Đội 7, archived again below, as in DVX-01-11.
    const teams = ['A', 'B'].map((letter) => ({ id: `uatdv-team-${s.run}-bs13${letter}`, name: `Tổ gộp ${letter} ${s.run}` }));
    const [a, b] = teams;
    for (const one of teams) await pg.query(`INSERT INTO "teams" ("id","name","code","parentId","level","updatedAt") VALUES ($1,$2,$1,$3,2,now())`, [one.id, one.name, UNIT.d7]);
    const sit = (who, team) => pg.query(`UPDATE "user_teams" SET "teamId" = $2 WHERE "userId" = $1`, [`uatdv-u-${who}`, team]);
    try {
      await sit('t1a', a.id);
      await sit('t3a', b.id);
      await L.sleep(5500);
      const done = await s.given('BS13X', a.name, 'ql');
      const open = await s.given('BS13Y', a.name, 'ql');
      t.ok('A reports on one', (await s.report(done, 't1a', 'Tổ A báo cáo')).status === 201);
      const merge = await api.call('ql', 'POST', `/teams/${a.id}/merge`, { targetTeamId: b.id });
      if (!t.ok('A merged into B', merge.status < 300, brief(merge))) return;
      await L.sleep(2500);
      const waiting = (await s.list('t3a', s.run, '&reported=WAITING')).map((r) => r.id);
      t.ok('the one A reported on does not wait for B', !waiting.includes(done.id), waiting.length);
      t.ok('the other does', waiting.includes(open.id), waiting.length);
    } finally {
      await sit('t1a', UNIT.to1);
      await sit('t3a', UNIT.to3);
      await pg.query(`UPDATE "teams" SET "isActive" = false, "status" = 'ARCHIVED' WHERE "id" = ANY($1)`, [teams.map((one) => one.id)]);
      await L.sleep(5500);
    }
  });
};
