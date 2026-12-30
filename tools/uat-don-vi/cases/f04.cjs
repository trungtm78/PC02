/** Folder 04, data access per unit (server side). Oracle: uat/approved/04 and SPEC BR-15..BR-17, AC-28..AC-35, AC-61. */

module.exports = async ({ L, api, pg, s }) => {
  const { scenario, d, brief, rowsOf, access, UNIT, WIDE } = L;
  const CP = 'uatdv-u-cp';
  const url = (id = CP) => `/admin/users/${id}/data-access`;
  const read = async (id = CP, who = 'ql') => d(await api.call(who, 'GET', url(id)));
  const save = async (view, update, who = 'ql', version = undefined, id = CP) => api.call(who, 'PUT', url(id), { version: version ?? (await read(id, who))?.version, view, update });
  const set = async (view, update) => {
    const res = await save(view, update);
    if (res.status >= 300) throw new Error(`save data access: ${brief(res)}`);
    await L.sleep(5200);
    return res;
  };
  const granted = async () => {
    const units = (await read())?.units ?? [];
    return { view: units.filter((u) => u.view).map((u) => u.id).sort(), update: units.filter((u) => u.update).map((u) => u.id).sort() };
  };
  const total = async (who) => {
    const res = await api.call(who, 'GET', `/petitions?${WIDE}&limit=1`);
    return res.body?.total ?? res.body?.data?.total ?? res.body?.meta?.total;
  };
  const clear = async () => {
    const now = await read();
    if (now?.units?.some((u) => u.view || u.update)) {
      await save([], [], 'ql', now.version);
      await L.sleep(5200);
    }
  };
  const pair = async () => ({ g4: await s.given('D-G4', 'Đội 4'), own: await s.given('D-4TAO', 'Đội 4', 'd4t') });
  const flags = async (p, who) => {
    const x = await s.detail(p, who);
    return `${x?.quyenGhi ? 'ghi' : '-'}/${x?.quyenNhapKetQua ? 'nhap' : '-'}`;
  };

  await scenario('DVX-04-01', async (t) => {
    t.note('server side (toast and buttons are screen checks)');
    await clear();
    const { g4, own } = await pair();
    t.ok('cp sees neither before', !(await s.sees('cp', g4)) && !(await s.sees('cp', own)));
    const res = await set([UNIT.d4], []);
    t.ok('saved', res.status === 200, brief(res));
    t.ok('cp sees D-G4 and D-4TAO within 5 s', (await s.sees('cp', g4)) && (await s.sees('cp', own)));
    for (const p of [g4, own]) {
      t.ok('no edit, no report', (await flags(p, 'cp')) === '-/-' && (await s.report(p, 'cp', 'x')).status === 403 && (await s.edit(p, 'cp', { notes: 'x' })).status === 403, await flags(p, 'cp'));
    }
    await clear();
  });

  await scenario('DVX-04-02', async (t) => {
    t.note('server side');
    await clear();
    const { g4, own } = await pair();
    await set([UNIT.d4], [UNIT.d4]);
    const run = async (who) => [
      (await s.report(g4, who, `Kết quả ${who}`)).status,
      (await s.edit(g4, who, { senderName: `${g4.senderName} ${who}` })).status,
      (await s.edit(own, who, { detailContent: `Sửa bởi ${who} ${s.run}` })).status,
    ].join();
    const a = await run('cp');
    const b = await run('d4a');
    t.ok('cp: report ok, edit given 403, edit unit-made ok', a === '201,403,200', a);
    t.ok('d4a identical', a === b, b);
    t.ok('same flags as d4a', (await flags(g4, 'cp')) === (await flags(g4, 'd4a')) && (await flags(own, 'cp')) === (await flags(own, 'd4a')), `${await flags(g4, 'cp')} ${await flags(own, 'cp')}`);
    await access(t, api, { method: 'POST', url: `/petitions/${g4.id}/results`, allow: ['cp', 'd4a', 'd4t', 'd1a', 'd1b', 'ql', 'ql2'], body: { content: 'Kiểm quyền' } });
    await clear();
  });

  await scenario('DVX-04-03', async (t) => {
    await clear();
    const rows = { i1: `uatdv-${s.run}-gi1`, i2: `uatdv-${s.run}-gi2`, c1: `uatdv-${s.run}-gc1`, none: `uatdv-${s.run}-gi0` };
    for (const [id, team] of [[rows.i1, UNIT.d4], [rows.i2, UNIT.d4], [rows.none, null]]) await pg.query(`INSERT INTO "incidents" ("id","code","name","assignedTeamId","ngayDeXuat","updatedAt") VALUES ($1,$2,$3,$4,now(),now())`, [id, `VV-${id}`, `Hồ sơ UATDV ${s.run} ${id}`, team]);
    await pg.query(`INSERT INTO "cases" ("id","name","caseProvenance","assignedTeamId","ngayDeXuat","updatedAt") VALUES ($1,$2,'DIRECT_DISCOVERY',$3,now(),now())`, [rows.c1, `Hồ sơ UATDV ${s.run} ${rows.c1}`, UNIT.d4]);
    const list = async (who, kind) => {
      const period = kind === 'incidents' ? WIDE.replace('fromDate', 'fromDateRange').replace('toDate', 'toDateRange') : WIDE;
      const res = await api.call(who, 'GET', `/${kind}?${period}&limit=100&search=${s.run}`);
      return rowsOf(res.body).map((x) => x.id);
    };
    const sees = async (who) => `${(await list(who, 'incidents')).filter((id) => [rows.i1, rows.i2].includes(id)).length}+${(await list(who, 'cases')).includes(rows.c1) ? 1 : 0}`;
    const edit = async (who, kind, id) => {
      const before = d(await api.call('ql', 'GET', `/${kind}/${id}`));
      return (await api.call(who, 'PUT', `/${kind}/${id}`, { [kind === 'cases' ? 'name' : 'description']: `Hồ sơ UATDV ${s.run} sửa ${who}`, expectedUpdatedAt: before?.updatedAt })).status;
    };
    t.ok('before: nothing', (await sees('cp')) === '0+0', await sees('cp'));
    await set([UNIT.d4], []);
    t.ok('view: sees 2 incidents + 1 case, edit 403', (await sees('cp')) === '2+1' && (await edit('cp', 'incidents', rows.i1)) === 403 && (await edit('cp', 'cases', rows.c1)) === 403, await sees('cp'));
    await set([UNIT.d4], [UNIT.d4]);
    const cp = [await edit('cp', 'incidents', rows.i1), await edit('cp', 'cases', rows.c1)].join();
    const d4a = [await edit('d4a', 'incidents', rows.i2), await edit('d4a', 'cases', rows.c1)].join();
    t.ok('update: edits as d4a', cp === '200,200' && cp === d4a, `cp ${cp} d4a ${d4a}`);
    await set([UNIT.d1], []);
    t.ok('view Đội 1: incident without a team not seen', !(await list('cp', 'incidents')).includes(rows.none));
    await clear();
  });

  await scenario('DVX-04-04', async (t) => {
    t.note('server side');
    await clear();
    const now = await read();
    const listed = new Set((now?.units ?? []).map((u) => u.id));
    const teams = (await pg.query('SELECT "id", "name", "parentId", "wardId", "isActive" FROM "teams"')).rows;
    const must = teams.filter((x) => x.isActive && !x.wardId && x.parentId && x.id !== UNIT.d3);
    const missing = must.filter((x) => !listed.has(x.id)).map((x) => x.name);
    t.ok(`lists every active unit but cp's own (${must.length}), incl. Đội 1, 7, 8, 9`, missing.length === 0 && listed.has(UNIT.d1) && listed.has(UNIT.d7), missing.join() || `${listed.size} listed`);
    const banned = teams.filter((x) => listed.has(x.id) && (!x.isActive || x.wardId || x.id === UNIT.root || x.id === UNIT.d3));
    t.ok('no own unit, ward, root or stopped unit listed', banned.length === 0, banned.map((x) => x.name).join() || 'none');
    t.ok('Đội 3 shown as own unit', now?.ownUnits?.some((u) => u.id === UNIT.d3), now?.ownUnits?.map((u) => u.name).join());
    const forbidden = { 'Đội 3': UNIT.d3, ward: teams.find((x) => x.wardId && x.isActive).id, root: UNIT.root, stopped: teams.find((x) => !x.isActive && !x.wardId).id };
    for (const [name, id] of Object.entries(forbidden)) {
      const a = await save([id], [], 'ql', now.version);
      const b = await api.call('ql', 'POST', '/admin/data-grants', { granteeId: CP, teamId: id, accessLevel: 'READ' });
      t.ok(`${name}: 400 on both APIs`, a.status === 400 && b.status === 400, `${a.status}/${b.status}`);
      if (b.status === 201) await api.call('ql', 'DELETE', `/admin/data-grants/${d(b).id}`);
    }
    const after = await granted();
    t.ok('rights unchanged', after.view.length === 0 && after.update.length === 0, after.view.join() || 'none');
  });

  await scenario('DVX-04-05', async (t) => {
    t.note('server side: all units at once and the two-column rule (select-all, search and keyboard are screen checks)');
    await clear();
    const ids = ((await read())?.units ?? []).map((u) => u.id).sort();
    const all = await save(ids, ids);
    let now = await granted();
    t.ok('all units in both columns', all.status === 200 && now.view.join() === ids.join() && now.update.join() === ids.join(), `${brief(all)} ${now.view.length}/${now.update.length} of ${ids.length}`);
    const without = ids.filter((x) => x !== UNIT.d4);
    await save(without, without);
    now = await granted();
    t.ok('Đội 4 removed: count drops by one', now.view.length === ids.length - 1 && now.update.length === ids.length - 1, `${now.view.length}/${now.update.length}`);
    const only = await save([], [UNIT.d4]);
    now = await granted();
    t.ok('update without view: view implied (or refused)', only.status === 400 || (now.update.join() === UNIT.d4 && now.view.join() === UNIT.d4), `${only.status} view ${now.view.length} update ${now.update.length}`);
    await clear();
  });

  await scenario('DVX-04-06', async (t) => {
    t.note('server side');
    await clear();
    await L.sleep(5200);
    const start = await total('cp');
    const ids = ((await read())?.units ?? []).map((u) => u.id);
    await set(ids, [UNIT.d4]);
    const wide = await total('cp');
    const res = await set([], []);
    const end = await total('cp');
    const rows = (await pg.query('SELECT count(*)::int AS n FROM "data_access_grants" WHERE "granteeId" = $1 AND ("expiresAt" IS NULL OR "expiresAt" > now())', [CP])).rows[0].n;
    t.ok('cleared: back to the starting count', res.status === 200 && wide > start && end === start, `${start} -> ${wide} -> ${end}`);
    t.ok('no grant row left', rows === 0, rows);
  });

  await scenario('DVX-04-07', async (t) => {
    t.note('server side');
    await clear();
    const version = (await read())?.version;
    const a = await save([UNIT.d4], [], 'ql', version);
    const b = await save([UNIT.d5], [], 'ql2', version);
    let now = await granted();
    t.ok('second admin refused (409), Đội 4 stays', a.status === 200 && b.status === 409 && now.view.join() === UNIT.d4, `${a.status}/${brief(b)}`);
    await clear();
    const v2 = (await read(CP, 'ql2'))?.version;
    const row = await api.call('ql', 'POST', '/admin/data-grants', { granteeId: CP, teamId: UNIT.d4, accessLevel: 'READ' });
    const c = await save([UNIT.d5], [], 'ql2', v2);
    now = await granted();
    t.ok('after a row-by-row save: 409 too, Đội 4 stays', row.status === 201 && c.status === 409 && now.view.join() === UNIT.d4, `${row.status}/${brief(c)}`);
    await clear();
  });

  await scenario('DVX-04-08', async (t) => {
    t.note('server side (no button for non-admins and the sentence are screen checks)');
    await access(t, api, { method: 'GET', url: url(), allow: ['ql', 'ql2'] });
    const version = (await read())?.version;
    for (const who of ['cp', 'd4t', 'd1a']) {
      const res = await api.call(who, 'PUT', url(), { version, view: [UNIT.d4], update: [] });
      t.ok(`${who} save 403`, res.status === 403, res.status);
    }
    const admin = await read('uatdv-u-ql2');
    t.ok('an ADMIN is flagged', admin?.user?.isAdmin === true, admin?.user?.isAdmin);
    const res = await save([UNIT.d4], [], 'ql', admin?.version, 'uatdv-u-ql2');
    t.ok('granting to an ADMIN refused', res.status === 400, brief(res));
  });

  await scenario('DVX-04-09', async (t) => {
    await clear();
    const id = `uatdv-team-${s.run}-stop`;
    const name = `Tổ thử ngừng ${s.run}`;
    await pg.query(`INSERT INTO "teams" ("id","name","code","parentId","level","updatedAt") VALUES ($1,$2,$1,$3,2,now())`, [id, name, UNIT.d7]);
    const made = [await s.given('D-STOP-1', name, 'ql'), await s.given('D-STOP-2', name, 'ql')];
    await set([id], []);
    t.ok('cp sees the 2 petitions', (await s.sees('cp', made[0])) && (await s.sees('cp', made[1])));
    const stop = await api.call('ql', 'PATCH', `/teams/${id}/status`, { status: 'INACTIVE' });
    t.ok('unit stopped', stop.status < 300, brief(stop));
    await L.sleep(5200);
    t.ok('cp no longer sees them', !(await s.sees('cp', made[0])) && !(await s.sees('cp', made[1])));
    await clear().catch(() => {});
    await pg.query(`UPDATE "teams" SET "isActive" = false, "status" = 'ARCHIVED' WHERE "id" = $1`, [id]);
  });
};
