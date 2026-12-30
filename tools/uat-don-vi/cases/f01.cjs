/** Folder 01, scope and permissions on petitions. Oracle: uat/approved/01-pham-vi-don-thu and SPEC BR-01..BR-07, BR-26. */

const ALL_FOUR = ['t7t', 't7a', 't7b', 't7c'];

module.exports = async ({ L, api, pg, s }) => {
  const { scenario, d, brief, UNIT, WIDE, access, rowsOf } = L;
  const ids = (rows) => rows.map((r) => r.id);
  const units = async (p) => (await pg.query('SELECT "processingTeamId" AS p, "assignedTeamId" AS a, "createdTeamId" AS c, "donViGiaiQuyet" AS name FROM "petitions" WHERE "id" = $1', [p.id])).rows[0];

  await scenario('DVX-01-01', async (t) => {
    t.note('server side (the sentence under the field is a screen check)');
    const name = `Trần Văn Bảy ${s.run}`;
    const p = await s.given('D-01-01', 'Tổ công tác Số 7', 'd1b', { senderName: name });
    for (const who of ALL_FOUR) {
      const rows = await s.list(who, `tran van bay ${s.run}`);
      t.ok(`${who} rows`, rows.length === 1 && rows[0].id === p.id, rows.length);
      const got = await api.call(who, 'GET', `/petitions/${p.id}`);
      t.ok(`${who} detail`, got.status === 200 && d(got)?.senderName === name, got.status);
    }
  });

  await scenario('DVX-01-02', async (t) => {
    const names = ['đội 4 (tt)', '  TỔ CÔNG TÁC  số 7 ', 'Đội 4', 'BCH Tổ công tác số 8', 'Phòng PC01 Công an TP Hồ Chí Minh'];
    const made = [];
    for (const [i, name] of names.entries()) made.push(await s.given(`D-01-02-${i + 1}`, name));
    t.ok('5 petitions saved', made.length === 5, made.length);
    const expected = { d4a: [0, 2], t7a: [1], t8a: [3], cs2a: [] };
    for (const [who, want] of Object.entries(expected)) {
      const seen = ids(await s.list(who));
      const got = made.map((p, i) => (seen.includes(p.id) ? i : null)).filter((i) => i !== null);
      t.ok(`${who} sees petitions ${want.map((i) => i + 1).join(',') || 'none'}`, got.join() === want.join(), got.map((i) => i + 1).join(',') || 'none');
    }
  });

  await scenario('DVX-01-03', async (t) => {
    const sender = `Nguyễn Thị Thanh Hằng ${s.run}`;
    const p = await s.given('D-T8', 'Tổ công tác Số 8', 'd1b', { senderName: sender });
    await pg.query(`UPDATE "petitions" SET "deadline" = now() - interval '20 days' WHERE "id" = $1`, [p.id]);
    const other = { incident: `uatdv-${s.run}-i8`, case: `uatdv-${s.run}-c8` };
    await pg.query(`INSERT INTO "incidents" ("id","code","name","assignedTeamId","ngayDeXuat","deadline","updatedAt") VALUES ($1,$2,$3,$4,now(),now() - interval '10 days',now())`, [other.incident, `VV-${other.incident}`, `Vụ việc ${other.incident}`, UNIT.t8]);
    await pg.query(`INSERT INTO "cases" ("id","name","caseProvenance","assignedTeamId","ngayDeXuat","deadline","updatedAt") VALUES ($1,$2,'DIRECT_DISCOVERY',$3,now(),now() - interval '10 days',now())`, [other.case, `Vụ án ${other.case}`, UNIT.t8]);
    const file = await api.upload('d1b', '/documents', { title: `UATDV ${s.run}`, petitionId: p.id }, 'uatdv.pdf', 'application/pdf', L.PDF);
    t.ok('set-up file by d1b', file.status === 201, brief(file));

    // t7a needs a row of its own: an export of an empty list answers 400, which would prove nothing.
    await s.make('D-7TAO', 't7a');
    const marks = [p.id, p.stt, sender, other.incident, other.case];
    const clean = async (name, url) => {
      const res = await api.bytes('t7a', 'GET', url);
      let text = res.buf.toString('utf8');
      if (res.status === 200 && /spreadsheet/.test(res.type ?? '')) text = (await L.sheet(res.buf)).flat().join('\n');
      const found = marks.filter((m) => m && text.includes(m));
      t.ok(name, found.length === 0 && res.status < 500 && res.status !== 400, `${res.status}${found.length ? ' LEAKS D-T8/unit 8' : ''}`);
      return res;
    };
    const q = `search=${s.run}`;
    await clean('list', `/petitions?${WIDE}&limit=100&${q}`);
    await clean('export list', `/petitions/export/danh-sach?${WIDE}&${q}`);
    await clean('export full', `/petitions/export/day-du?${WIDE}&${q}`);
    await clean('duplicates', `/petitions/duplicates?${q}`);
    await clean('duplicate search', `/petitions/duplicate-search?q=${encodeURIComponent(sender)}&name=${encodeURIComponent(sender)}&senderName=${encodeURIComponent(sender)}`).catch((e) => t.ok('duplicate search', false, e.message));
    await clean('suggest by name', `/petitions/goi-y-don-theo-ten?q=${encodeURIComponent(sender)}`);
    await clean('linkable', `/petitions/linkable?search=${encodeURIComponent(s.run)}`);
    await clean('dashboard stats', '/dashboard/stats');
    await clean('dashboard badges', '/dashboard/badge-counts');
    await clean('overdue records', '/reports/overdue');
    const now = new Date();
    for (const back of [0, 1]) {
      const day = new Date(now.getTime() - back * 20 * 86400000);
      await clean(`calendar ${day.getUTCFullYear()}-${day.getUTCMonth() + 1}`, `/calendar/events?year=${day.getUTCFullYear()}&month=${day.getUTCMonth() + 1}`);
    }
    const stats = d(await api.call('t7a', 'GET', `/petitions/stats?${WIDE}`));
    const all = await api.call('t7a', 'GET', `/petitions?${WIDE}&limit=1`);
    const total = all.body?.total ?? all.body?.data?.total ?? all.body?.meta?.total;
    t.ok('card total = list total of t7a', total !== undefined && stats?.total === total, `${stats?.total}/${total}`);
    for (const [name, method, url, body] of [
      ['detail', 'GET', `/petitions/${p.id}`],
      ['print', 'POST', `/petitions/${p.id}/export-documents`, { templateIds: [L.readState().templateId ?? 'x'], mode: 'merged' }],
      ['word', 'GET', `/petitions/${p.id}/export-word`],
      ['file download', 'GET', `/documents/${d(file)?.id}/download`],
      ['result history', 'GET', `/petitions/${p.id}/results`],
    ]) {
      const res = await api.call('t7a', method, url, body);
      t.ok(`${name} 403`, res.status === 403, res.status);
    }
    await access(t, api, { method: 'GET', url: `/petitions/${p.id}`, allow: ['t8a', 'd1a', 'd1b', 'dp', 'ql', 'ql2'], mustNotContain: ['Nguyễn Thị Thanh Hằng'] });
  });

  await scenario('DVX-01-04', async (t) => {
    t.note('server side');
    const p = await s.make('D-7TAO', 't7a');
    t.ok('t7b opens', (await api.call('t7b', 'GET', `/petitions/${p.id}`)).status === 200);
    t.ok('t7b flag quyenGhi', (await s.detail(p, 't7b'))?.quyenGhi === true);
    const put = await s.edit(p, 't7b', { detailContent: `Sửa bởi t7b ${s.run}` });
    t.ok('t7b saves', put.status === 200, brief(put));
    t.ok('t7t reads new text', (await s.detail(p, 't7t'))?.detailContent === `Sửa bởi t7b ${s.run}`);
  });

  await scenario('DVX-01-05', async (t) => {
    const p = await s.old('D-TRONG', { donViGiaiQuyet: 'Trả đơn', enteredById: 'uatdv-u-goc' });
    const who = L.WALK.filter((w) => !['ql', 'ql2'].includes(w));
    const listed = [];
    for (const w of who) {
      const res = await api.call(w, 'GET', `/petitions?${WIDE}&limit=100&search=${s.run}`);
      if (res.status === 200 && rowsOf(res.body).some((r) => r.id === p.id)) listed.push(w);
    }
    t.ok('in no list but ADMIN', listed.length === 0, listed.join(',') || 'none');
    for (const w of ['ql', 'ql2']) t.ok(`${w} lists it`, await s.sees(w, p));
    const assign = await api.call('dp', 'PATCH', `/petitions/${p.id}/assign`, { assignedTeamId: UNIT.t7 });
    t.ok('dp assign 403', assign.status === 403, brief(assign));
    await access(t, api, { method: 'GET', url: `/petitions/${p.id}`, allow: ['ql', 'ql2'] });
  });

  await scenario('DVX-01-06', async (t) => {
    t.note('server side');
    const p = await s.reported('D-T7-3', 3);
    const mine = await s.make('D-7TAO', 't7a');
    const to8 = await s.edit(p, 'd1b', { donViGiaiQuyet: 'Tổ công tác Số 8' });
    t.ok('d1b moves to Tổ 8', to8.status === 200, brief(to8));
    t.ok('t7a no longer sees', !(await s.sees('t7a', p)) && (await api.call('t7a', 'GET', `/petitions/${p.id}`)).status === 403);
    t.ok('t8a sees', await s.sees('t8a', p));
    const hist = await s.history(p, 't8a');
    t.ok('t8a reads 3 reports', hist.status === 200 && rowsOf(hist.body).length === 3, `${hist.status}/${rowsOf(hist.body).length}`);
    const own = await s.edit(mine, 'ql', { donViGiaiQuyet: 'Tổ công tác Số 8', huongXuLy: 'GIAO_DON' });
    t.ok('ql moves D-7TAO', own.status === 200, brief(own));
    t.ok('t7a still sees D-7TAO', await s.sees('t7a', mine));
    const out = await s.edit(p, 'd1b', { donViGiaiQuyet: 'Phòng PC01 Công an TP Hồ Chí Minh' });
    t.ok('moved outside', out.status === 200, brief(out));
    t.ok('neither t7a nor t8a sees', !(await s.sees('t7a', p)) && !(await s.sees('t8a', p)), JSON.stringify(await units(p).then((u) => ({ p: u.p, a: u.a }))));
  });

  await scenario('DVX-01-07', async (t) => {
    const p = await s.given('D-T7', 'Tổ công tác Số 7');
    const mine = await s.make('D-7TAO', 't7a');
    const row = async (x) => JSON.stringify((await pg.query('SELECT * FROM "petitions" WHERE "id" = $1', [x.id])).rows[0]);
    const links = async () => (await pg.query('SELECT count(*)::int AS n FROM "petition_assignments" WHERE "petitionId" = $1', [p.id])).rows[0].n;
    const before = [await row(p), await row(mine), await links()];
    const stamp = (await s.detail(p))?.updatedAt;
    for (const [name, method, url, body] of [
      ['edit sender', 'PUT', `/petitions/${p.id}`, { senderName: 'Đổi tên', expectedUpdatedAt: stamp }],
      ['edit unit', 'PUT', `/petitions/${p.id}`, { donViGiaiQuyet: 'Tổ công tác Số 8', expectedUpdatedAt: stamp }],
      ['delete', 'DELETE', `/petitions/${p.id}`],
      ['to incident', 'POST', `/petitions/${p.id}/convert-incident`, { incidentName: `UATDV ${s.run}`, incidentType: 'Khác', expectedUpdatedAt: stamp }],
      ['to case', 'POST', `/petitions/${p.id}/convert-case`, { caseName: `UATDV ${s.run}`, crime: 'Trộm cắp', jurisdiction: 'PC02', expectedUpdatedAt: stamp }],
      ['add officer', 'POST', `/petitions/${p.id}/assignments`, { userId: (await pg.query(`SELECT "id" FROM "users" WHERE "username" = 'tct7.canbo'`)).rows[0].id }],
    ]) {
      const res = await api.call('t7a', method, url, body);
      t.ok(`${name} 403`, res.status === 403, brief(res));
    }
    const bulk = await api.call('t7a', 'POST', '/petitions/bulk-delete', { ids: [p.id, mine.id], reason: 'UATDV xoá hàng loạt kiểm thử' });
    t.ok('bulk delete refused naming D-T7', bulk.status >= 400 && bulk.text.includes(p.id), brief(bulk));
    const after = [await row(p), await row(mine), await links()];
    t.ok('both petitions unchanged', before.join() === after.join(), before.join() === after.join() ? 'unchanged' : 'CHANGED');
    await access(t, api, { method: 'PUT', url: `/petitions/${p.id}`, allow: ['d1a', 'd1b', 'ql', 'ql2'], body: { senderName: `Đổi tên ${s.run}` } });
  });

  await scenario('DVX-01-08', async (t) => {
    t.note('server side');
    const p = await s.given('D-4TAO', 'Đội 4', 'd4t');
    const second = await s.make('D-4TAO-2', 'd4t');
    const put = await s.edit(p, 'd4t', { senderName: `Đội 4 sửa ${s.run}`, detailContent: `Nội dung sửa ${s.run}` });
    t.ok('d4t edits D-4TAO', put.status === 200, brief(put));
    const conv = await api.call('d4t', 'POST', `/petitions/${p.id}/convert-incident`, { incidentName: `Vụ việc UATDV ${s.run}`, incidentType: 'Khác', expectedUpdatedAt: (await s.detail(p))?.updatedAt });
    t.ok('converted to incident', conv.status < 300, brief(conv));
    const del = await api.call('d4t', 'DELETE', `/petitions/${second.id}`);
    t.ok('d4t deletes the other', del.status === 200, brief(del));
    t.ok('gone from list', !(await s.sees('d4t', second)));
    const none = await api.call('t10a', 'POST', '/petitions', { receivedDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10), senderName: `T10 UATDV ${s.run}`, crimeChinhId: L.readState().crimeId });
    t.ok('t10a create 403', none.status === 403, brief(none));
  });

  await scenario('DVX-01-09', async (t) => {
    t.note('server side: row flags only; buttons, filter kept and empty texts are screen checks');
    const p = await s.given('D-T7', 'Tổ công tác Số 7');
    const mine = await s.make('D-7TAO', 't7a');
    const rows = await s.list('t7a');
    const row = (x) => rows.find((r) => r.id === x.id);
    t.ok('D-T7 row report only', row(p)?.quyenNhapKetQua === true && row(p)?.quyenGhi === false, `ghi=${row(p)?.quyenGhi} nhap=${row(p)?.quyenNhapKetQua}`);
    t.ok('D-7TAO row full', row(mine)?.quyenNhapKetQua === true && row(mine)?.quyenGhi === true, `ghi=${row(mine)?.quyenGhi} nhap=${row(mine)?.quyenNhapKetQua}`);
    t.ok('delete flag: D-T7 no, D-7TAO yes', row(p)?.quyenXoa === false && row(mine)?.quyenXoa === true, `${row(p)?.quyenXoa}/${row(mine)?.quyenXoa}`);
    const one = await s.detail(p, 't7a');
    t.ok('detail flags', one?.quyenGhi === false && one?.quyenNhapKetQua === true, `ghi=${one?.quyenGhi} nhap=${one?.quyenNhapKetQua}`);
  });

  await scenario('DVX-01-10', async (t) => {
    const body = {
      receivedDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10), senderName: `Giả đơn vị UATDV ${s.run}`, crimeChinhId: L.readState().crimeId,
      createdTeamId: UNIT.d4, enteredById: (await pg.query(`SELECT "id" FROM "users" WHERE "username" = 'doi4.truong'`)).rows[0].id,
    };
    const res = await api.call('t7a', 'POST', '/petitions', body);
    if (res.status >= 400) {
      t.ok('refused', res.status === 400 || res.status === 403, brief(res));
      return;
    }
    const p = { id: d(res).id };
    const row = (await pg.query(`SELECT p."createdTeamId" AS c, u."username" AS u FROM "petitions" p JOIN "users" u ON u."id" = p."enteredById" WHERE p."id" = $1`, [p.id])).rows[0];
    t.ok('creator unit Tổ 7, entered by t7a', row.c === UNIT.t7 && row.u === 'tct7.canbo', `${row.c} ${row.u}`);
    t.ok('d4a does not see', (await api.call('d4a', 'GET', `/petitions/${p.id}`)).status === 403);
    t.ok('ql sees', (await api.call('ql', 'GET', `/petitions/${p.id}`)).status === 200);
  });

  await scenario('DVX-01-11', async (t) => {
    t.note('server side: merge and record move through the API');
    // Scratch teams under Đội 7 so the 17 units and the data-access list are left alone; archived again below.
    const mk = async (letter) => {
      const id = `uatdv-team-${s.run}-${letter}`;
      await pg.query(`INSERT INTO "teams" ("id","name","code","parentId","level","updatedAt") VALUES ($1,$2,$1,$3,2,now())`, [id, `Tổ thử ${letter} ${s.run}`, UNIT.d7]);
      return { id, name: `Tổ thử ${letter} ${s.run}` };
    };
    const a = await mk('A');
    const b = await mk('B');
    try {
      const user = async (letter, team) => {
        await pg.query(`UPDATE "user_teams" SET "teamId" = $2 WHERE "userId" = $1`, [`uatdv-u-${letter}`, team]);
      };
      await user('t1a', a.id);
      await user('t3a', b.id);
      await L.sleep(5500);
      const p1 = await s.given('D-A1', a.name, 'ql');
      const p2 = await s.given('D-A2', a.name, 'ql');
      const p3 = await s.make('D-A3', 't1a');
      const rep = await s.report(p1, 't1a', `Báo cáo tổ A ${s.run}`);
      t.ok('set-up report by A', rep.status === 201, brief(rep));
      const preview = await api.call('ql', 'POST', `/teams/${a.id}/merge-preview`, { targetTeamId: b.id });
      const merge = await api.call('ql', 'POST', `/teams/${a.id}/merge`, { targetTeamId: b.id });
      t.ok('merge', merge.status < 300, `${brief(merge)} preview ${preview.status}`);
      if (merge.status >= 300) return;
      await L.sleep(2500);
      let seen = (await s.list('t3a')).map((r) => r.id);
      t.ok('B sees 3', [p1, p2, p3].every((p) => seen.includes(p.id)), [p1, p2, p3].filter((p) => seen.includes(p.id)).length);
      const hist = await s.history(p1, 't3a');
      t.ok('old report still names A', rowsOf(hist.body)[0]?.enteredTeam?.id === a.id, rowsOf(hist.body)[0]?.enteredTeam?.name);
      const op = d(merge)?.operationId ?? d(merge)?.id;
      const undo = await api.call('ql', 'POST', `/teams/merges/${op}/undo`);
      t.ok('undo merge', undo.status < 300, brief(undo));
      const cols = (await pg.query('SELECT count(*) FILTER (WHERE "processingTeamId" = $2 OR "createdTeamId" = $2)::int AS n FROM "petitions" WHERE "id" = ANY($1)', [[p1.id, p2.id, p3.id], a.id])).rows[0].n;
      t.ok('the 3 petitions are on A again', cols === 3, cols);
    } finally {
      await pg.query(`UPDATE "user_teams" SET "teamId" = $2 WHERE "userId" = $1`, ['uatdv-u-t1a', UNIT.to1]);
      await pg.query(`UPDATE "user_teams" SET "teamId" = $2 WHERE "userId" = $1`, ['uatdv-u-t3a', UNIT.to3]);
      await pg.query(`UPDATE "teams" SET "isActive" = false, "status" = 'ARCHIVED' WHERE "id" = ANY($1)`, [[a.id, b.id]]);
    }
    t.note('the record-move tool of step 4 is run by cli.cjs (not repeated here)');
  });

  await scenario('DVX-01-12', async (t) => {
    t.note('server side');
    const p = await s.old('D-BCH4', { donViGiaiQuyet: 'BCH Đội 4', processingTeamId: UNIT.d4, assignedTeamId: UNIT.d4, huongXuLy: 'GIAO_DON' });
    const before = await units(p);
    let put = await s.edit(p, 'd1b', { notes: `Ghi chú ${s.run}` });
    if (put.status === 403) {
      t.note('d1b may not edit it, ql saves instead (precondition)');
      put = await s.edit(p, 'ql', { notes: `Ghi chú ${s.run}`, donViGiaiQuyet: 'BCH Đội 4', huongXuLy: 'GIAO_DON' });
    }
    t.ok('saved', put.status === 200, brief(put));
    const after = await units(p);
    t.ok('three units unchanged', JSON.stringify(before) === JSON.stringify(after), `${after.p}/${after.a}/${after.c}`);
    t.ok('d4a still sees', await s.sees('d4a', p));
  });

  await scenario('DVX-01-14', async (t) => {
    t.note('server side');
    const name = `UATDV mẫu thử ${s.run}`;
    const bad = await api.call('ql', 'POST', '/authz/templates', { name, entries: { 'read:Petition': 'TEAM_OWN', 'edit:Petition': 'TEAM_CREATED' }, reason: 'UATDV' });
    // AC-65: compared by the set of records. "Đúng tổ" (TEAM) lacks one's own records, which TEAM_CREATED has.
    const wider = await api.call('ql', 'POST', '/authz/templates', { name: `${name} 2`, entries: { 'read:Petition': 'TEAM_CREATED', 'edit:Petition': 'TEAM_OWN' }, reason: 'UATDV' });
    const exact = await api.call('ql', 'POST', '/authz/templates', { name: `${name} 3`, entries: { 'read:Petition': 'TEAM', 'edit:Petition': 'TEAM_CREATED' }, reason: 'UATDV' });
    t.note(`read TEAM_OWN + edit TEAM_CREATED -> ${brief(bad)}`);
    t.ok('edit wider than read refused', wider.status === 400 || wider.status === 409 || wider.status === 422, brief(wider));
    t.ok('refusal names the problem', /EDIT|WIDER|REACH/i.test(wider.text), brief(wider));
    t.ok('read "Đúng tổ" + edit "Đơn do đơn vị tạo" (data of the scenario) refused', exact.status >= 400 && exact.status < 500, brief(exact));
    t.ok('read "Tổ mình và của mình" + edit TEAM_CREATED saves', bad.status < 300, brief(bad));
    for (const r of [bad, wider, exact]) if (r.status < 300) await api.call('ql', 'DELETE', `/authz/templates/${d(r)?.id}?expectedRevision=${d(r)?.revision ?? 1}`);
  });

  await scenario('DVX-01-13', async (t) => {
    const p = await s.old('D-CU7', { assignedTeamId: UNIT.t7, huongXuLy: 'GIAO_DON' });
    t.ok('t7a sees before', await s.sees('t7a', p));
    const put = await s.edit(p, 'ql', { donViGiaiQuyet: 'Tổ công tác Số 8', huongXuLy: 'GIAO_DON' });
    t.ok('ql sets Tổ 8', put.status === 200, brief(put));
    t.ok('t7a does not see', !(await s.sees('t7a', p)));
    t.ok('t8a sees', await s.sees('t8a', p));
  });
};
