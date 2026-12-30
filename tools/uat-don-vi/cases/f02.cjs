/** Folders 02 (server part) and 03. Oracle: uat/approved/02, 03 and SPEC BR-07..BR-13, AC-24..AC-27. */

const RESULT_FILE = 'KET_QUA_DON_VI_XU_LY';

module.exports = async ({ L, api, pg, s }) => {
  const { scenario, d, brief, rowsOf, access, WIDE } = L;
  const hist = async (p, who = 'ql', query = '') => rowsOf((await s.history(p, who, query)).body);
  const column = async (p) => (await pg.query('SELECT "ketQuaXuLyKhac" AS t, "ketQuaBaoCaoLuc" AS at, "notes" FROM "petitions" WHERE "id" = $1', [p.id])).rows[0];
  const count = async (p) => (await pg.query('SELECT count(*)::int AS n FROM "petition_result_entries" WHERE "petitionId" = $1', [p.id])).rows[0].n;
  const given = () => s.given('D-T7', 'Tổ công tác Số 7');

  await scenario('DVX-02-01', async (t) => {
    t.note('server side; real clock (popup sentences and no-reload are screen checks)');
    const p = await given();
    const empty = await s.history(p, 't7a');
    t.ok('empty history first', empty.status === 200 && rowsOf(empty.body).length === 0, empty.status);
    const a = await s.report(p, 't7a', 'Đã mời làm việc ngày 05/01/2027');
    const b = await s.report(p, 't7a', 'Dòng một\nDòng hai');
    t.ok('two saves 201', a.status === 201 && b.status === 201, `${brief(a)} ${brief(b)}`);
    const rows = await hist(p, 't7a');
    t.ok('2 entries, newest first, line break kept', rows.length === 2 && rows[0].content === 'Dòng một\nDòng hai' && rows[1].content === 'Đã mời làm việc ngày 05/01/2027', rows.length);
    t.ok('entry has time, person, unit', !!rows[0]?.reportedAt && !!rows[0]?.enteredBy?.name && /Số 7/.test(rows[0]?.enteredTeam?.name ?? ''), rows[0]?.enteredTeam?.name);
    const row = (await s.list('t7a')).find((r) => r.id === p.id);
    t.ok('list column = latest and its time', row?.ketQuaXuLyKhac === 'Dòng một\nDòng hai' && row?.ketQuaBaoCaoLuc === rows[0]?.reportedAt, row?.ketQuaBaoCaoLuc);
  });

  await scenario('DVX-02-02', async (t) => {
    t.note('server side');
    const p = await given();
    const values = [['empty', '', 400], ['3 spaces', '   ', 400], ['5000 chars', 'a'.repeat(5000), 201], ['5001 chars', 'a'.repeat(5001), 400]];
    for (const [name, value, want] of values) {
      const res = await s.report(p, 't7a', value);
      t.ok(`${name} -> ${want}`, res.status === want, brief(res));
    }
    t.ok('exactly 1 entry added', (await count(p)) === 1, await count(p));
  });

  await scenario('DVX-02-03', async (t) => {
    const p = await s.reported('D-T7-3', 3);
    const rows = await hist(p);
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      for (const url of [`/petitions/${p.id}/results/${rows[0].id}`, `/petitions/${p.id}/results`]) {
        const res = await api.call('ql', method, url, method === 'DELETE' ? undefined : { content: 'sửa' });
        if (!t.ok(`${method} ${url.endsWith('results') ? 'list' : 'entry'} not accepted`, res.status === 404 || res.status === 405, res.status)) break;
      }
    }
    for (const [name, sql] of [['UPDATE', `UPDATE "petition_result_entries" SET "content" = 'x' WHERE "petitionId" = $1`], ['DELETE', 'DELETE FROM "petition_result_entries" WHERE "petitionId" = $1']]) {
      const err = await pg.query(sql, [p.id]).then(() => null, (e) => e.message);
      t.ok(`database refuses ${name}`, err !== null, err?.slice(0, 60) ?? 'accepted');
    }
    const after = await hist(p);
    t.ok('still 3 entries, same text', after.length === 3 && after.map((r) => r.content).join() === rows.map((r) => r.content).join(), after.length);
  });

  await scenario('DVX-02-04', async (t) => {
    const p = await given();
    const [a, b] = await Promise.all([s.report(p, 't7a', 'Của t7a'), s.report(p, 't7b', 'Của t7b')]);
    t.ok('two at once, two entries, different numbers', a.status === 201 && b.status === 201 && d(a)?.seq !== d(b)?.seq, `${a.status}/${b.status} seq ${d(a)?.seq},${d(b)?.seq}`);
    const key = `uat-02-04-${s.run}`;
    const five = await Promise.all(Array.from({ length: 5 }, () => s.report(p, 't7a', 'Bấm đúp', { requestKey: key })));
    t.ok('5 same key: all accepted', five.every((r) => r.status === 201), five.map((r) => r.status).join());
    const keyed = (await pg.query('SELECT count(*)::int AS n FROM "petition_result_entries" WHERE "petitionId" = $1 AND "requestKey" = $2', [p.id, key])).rows[0].n;
    t.ok('1 row for the key, 3 in total', keyed === 1 && (await count(p)) === 3, `${keyed}/${await count(p)}`);
    const rows = await hist(p);
    const top = rows.reduce((m, r) => (r.seq > m.seq ? r : m), rows[0]);
    t.ok('column = entry with the highest number', (await column(p)).t === top.content, top.seq);
  });

  await scenario('DVX-02-05', async (t) => {
    t.note('server side');
    const p = await s.reported('D-T7-3', 3);
    const edit = await s.edit(p, 'd1b', { ketQuaXuLyKhac: `Sửa trong form ${s.run}` });
    const rows = await hist(p);
    t.ok('form edit adds one entry by d1b', edit.status === 200 && rows.length === 4 && /d1b/.test(rows[0]?.enteredBy?.name ?? ''), `${brief(edit)} ${rows.length}`);
    const again = await s.edit(p, 'd1b', { ketQuaXuLyKhac: `Sửa trong form ${s.run}`, notes: 'chỉ ghi chú' });
    t.ok('note only: still 4', again.status === 200 && (await count(p)) === 4, await count(p));
    const fresh = await s.given('D-NEW', 'Tổ công tác Số 7', 'd1b', { ketQuaXuLyKhac: `Có sẵn ${s.run}` });
    t.ok('new petition with a result: 1 entry', (await count(fresh)) === 1, await count(fresh));
  });

  await scenario('DVX-02-06', async (t) => {
    t.note('server side');
    const p = await s.reported('D-T7-3', 3);
    const before = await column(p);
    const res = await s.edit(p, 'd1b', { ketQuaXuLyKhac: '', notes: 'ghi chú mới' });
    t.ok('refused with its code', res.status === 400 && /CANNOT_BE_CLEARED/.test(res.text), brief(res));
    const after = await column(p);
    t.ok('petition unchanged', after.t === before.t && after.notes === before.notes && (await count(p)) === 3);
  });

  await scenario('DVX-02-07', async (t) => {
    const p = await s.old('D-CUKQ', { assignedTeamId: L.UNIT.t7, ketQuaXuLyKhac: 'Đã ra quyết định phân công' });
    await pg.query('SELECT * FROM pc02_reconcile_petition_results()');
    const rows = await hist(p, 't7a');
    t.ok('1 LEGACY entry without time', rows.length === 1 && rows[0].source === 'LEGACY' && rows[0].reportedAt === null, `${rows.length} ${rows[0]?.source}`);
    const row = (await s.list('t7a')).find((r) => r.id === p.id);
    t.ok('list time empty', row && row.ketQuaBaoCaoLuc === null, String(row?.ketQuaBaoCaoLuc));
    const q = (await pg.query(`SELECT (SELECT count(DISTINCT "petitionId") FROM "petition_result_entries" WHERE "source" = 'LEGACY')::int AS legacy,
      (SELECT count(*) FROM "petitions" x WHERE btrim(coalesce(x."ketQuaXuLyKhac", ''), E' \\t\\r\\n') <> '' AND NOT EXISTS (SELECT 1 FROM "petition_result_entries" e WHERE e."petitionId" = x."id"))::int AS missing,
      (SELECT count(*) FROM "petitions" x JOIN LATERAL (SELECT "content" FROM "petition_result_entries" e WHERE e."petitionId" = x."id" ORDER BY "seq" DESC LIMIT 1) l ON true WHERE l."content" IS DISTINCT FROM x."ketQuaXuLyKhac")::int AS cut`)).rows[0];
    t.ok('every petition with a result has its entry, nothing cut', q.missing === 0 && q.cut === 0, `legacy ${q.legacy}, missing ${q.missing}, different ${q.cut}`);
  });

  await scenario('DVX-02-08', async (t) => {
    t.note('server side of step 2 only; network loss, close confirmation and session expiry are screen checks');
    const p = await given();
    const move = await s.edit(p, 'd1b', { donViGiaiQuyet: 'Tổ công tác Số 8' });
    const res = await s.report(p, 't7a', 'x'.repeat(300));
    t.ok('after the move: refused, nothing added', move.status === 200 && res.status === 403 && (await count(p)) === 0, `${move.status} ${brief(res)}`);
  });

  await scenario('DVX-02-09', async (t) => {
    const p = await given();
    const up = (who, type, name = 'Biên bản làm việc.pdf') => api.upload(who, '/documents', { title: `UATDV ${s.run}`, petitionId: p.id, ...(type && { documentType: type }) }, name, 'application/pdf', L.PDF);
    const theirs = await up('d1b', null);
    t.ok('set-up file by d1b', theirs.status === 201, brief(theirs));
    const own = await up('t7a', RESULT_FILE);
    t.ok('t7a uploads a result file', own.status === 201, brief(own));
    const listed = rowsOf((await api.call('t7a', 'GET', `/documents?petitionId=${p.id}`)).body);
    const row = listed.find((x) => x.id === d(own)?.id);
    t.ok('name keeps its accents', row?.originalName === 'Biên bản làm việc.pdf', row?.originalName);
    const down = await api.bytes('t7a', 'GET', `/documents/${d(own)?.id}/download`);
    t.ok('download equals the file', down.status === 200 && down.buf.equals(L.PDF), down.status);
    const other = await up('t7a', null);
    t.ok('other type 403', other.status === 403, brief(other));
    const delTheirs = await api.call('t7a', 'DELETE', `/documents/${d(theirs)?.id}`);
    t.ok("t7a deletes d1b's file 403", delTheirs.status === 403, delTheirs.status);
    const delOwn = await api.call('t7a', 'DELETE', `/documents/${d(own)?.id}`);
    t.ok('t7a deletes own', delOwn.status === 200, brief(delOwn));
    const again = await up('t7a', RESULT_FILE);
    const byB = await api.call('t7b', 'DELETE', `/documents/${d(again)?.id}`);
    t.ok("t7b deletes t7a's file 403", byB.status === 403, byB.status);
    const flags = rowsOf((await api.call('t7b', 'GET', `/documents?petitionId=${p.id}`)).body);
    t.ok('t7b gets no remove flag', flags.length > 0 && flags.every((x) => x.quyenXoa === false), flags.map((x) => x.quyenXoa).join());
    await access(t, api, { method: 'POST', url: `/petitions/${p.id}/results`, allow: ['t7a', 't7b', 't7t', 'd1a', 'd1b', 'ql', 'ql2'], body: { content: 'Kiểm quyền' } });
  });

  await scenario('DVX-02-10', async (t) => {
    t.note('server side');
    const p = await s.reported('D-T7-3', 3);
    const grant = await api.call('ql', 'POST', '/admin/data-grants', { granteeId: 'uatdv-u-cp', teamId: L.UNIT.t7, accessLevel: 'READ' });
    t.ok('cp gets Xem Tổ 7', grant.status === 201, brief(grant));
    try {
      await L.sleep(5500);
      const one = await s.detail(p, 'cp');
      t.ok('cp reads, no write flags', one?.quyenGhi === false && one?.quyenNhapKetQua === false, `ghi=${one?.quyenGhi} nhap=${one?.quyenNhapKetQua}`);
      const res = await s.report(p, 'cp', 'x');
      t.ok('POST 403, nothing added', res.status === 403 && (await count(p)) === 3, brief(res));
      await access(t, api, { method: 'POST', url: `/petitions/${p.id}/results`, allow: ['t7a', 't7b', 't7t', 'd1a', 'd1b', 'ql', 'ql2'], body: { content: 'Kiểm quyền' } });
    } finally {
      if (d(grant)?.id) await api.call('ql', 'DELETE', `/admin/data-grants/${d(grant).id}`);
    }
  });

  await scenario('DVX-02-11', async (t) => {
    t.note('server side');
    const p = L.readState().fixtures['D-T7-200'];
    const times = [];
    for (let i = 0; i < 23; i += 1) {
      const t0 = performance.now();
      const res = await s.history(p, 't7a', '?limit=20');
      if (i >= 3) times.push(res.status === 200 ? performance.now() - t0 : Infinity);
    }
    times.sort((a, b) => a - b);
    t.ok('p95 of 20 calls <= 1000 ms', times[18] <= 1000, `${Math.round(times[18])} ms`);
    const seen = [];
    let cursor = null;
    let pages = 0;
    do {
      const res = await s.history(p, 't7a', `?limit=20${cursor ? `&cursor=${cursor}` : ''}`);
      const rows = rowsOf(res.body);
      if (pages === 0) t.ok('first page 20 rows', rows.length === 20, rows.length);
      seen.push(...rows.map((r) => r.seq));
      cursor = res.body?.nextCursor ?? res.body?.data?.nextCursor ?? null;
      pages += 1;
    } while (cursor && pages < 20);
    t.ok('200 entries, no repeat, none missing', seen.length === 200 && new Set(seen).size === 200 && Math.max(...seen) === 200, `${seen.length} in ${pages} pages`);
  });

  await scenario('DVX-02-12', async (t) => {
    const gone = await given();
    const moved = await given();
    const del = await api.call('ql', 'DELETE', `/petitions/${gone.id}`);
    const conv = await api.call('ql', 'POST', `/petitions/${moved.id}/convert-incident`, { incidentName: `Vụ việc UATDV ${s.run}`, incidentType: 'Khác', expectedUpdatedAt: (await s.detail(moved))?.updatedAt });
    t.ok('set-up delete and convert', del.status === 200 && conv.status < 300, `${brief(del)} ${brief(conv)}`);
    const a = await s.report(gone, 't7a', 'x');
    t.ok('deleted petition: not found, nothing added', a.status === 404 && /PETITION_NOT_FOUND/.test(a.text) && (await count(gone)) === 0, brief(a));
    const b = await s.report(moved, 't7a', 'Sau khi chuyển vụ việc');
    t.ok('converted petition: saved', b.status === 201, brief(b));
  });

  await scenario('DVX-02-13', async (t) => {
    t.note('server side');
    const p = await given();
    const stale = (await s.detail(p, 'd1b'))?.updatedAt;
    await L.sleep(50);
    const rep = await s.report(p, 't7a', `Kết quả mới ${s.run}`);
    const save = await api.call('d1b', 'PUT', `/petitions/${p.id}`, { notes: 'chữ của d1b', ketQuaXuLyKhac: null, expectedUpdatedAt: stale });
    t.ok('stale form refused', rep.status === 201 && save.status === 409, `${rep.status} ${brief(save)}`);
    t.ok('report intact', (await column(p)).t === `Kết quả mới ${s.run}` && (await count(p)) === 1);
  });

  await scenario('DVX-02-14', async (t) => {
    t.note('old-system records given to the commit API (the Mongo reader needs the live old system); copying a petition on the form is a screen check');
    const reported = await s.reported('D-CU-1', 1);
    const unreported = await s.old('D-CU-2', { assignedTeamId: L.UNIT.t7, ketQuaXuLyKhac: 'Kết quả hệ mới đang có' });
    const blank = await s.old('D-CU-3', { assignedTeamId: L.UNIT.t7, ketQuaXuLyKhac: 'Giữ nguyên' });
    await pg.query('SELECT * FROM pc02_reconcile_petition_results()');
    const made = [[reported, `Nguồn hệ cũ ${s.run}`], [unreported, `Nguồn hệ cũ ${s.run}`], [blank, '']];
    const records = [];
    for (const [i, [p, result]] of made.entries()) {
      const key = `uatdv-${s.run}-legacy-${i}`;
      await pg.query('UPDATE "petitions" SET "legacySourceId" = $2 WHERE "id" = $1', [p.id, key]);
      records.push({ id: key, loai: 'don_thu', ngay_tiep_nhan_nguon_tin: '05/01/2026', ten_ca_nhan_co_quan_to_chuc_cung_cap: p.senderName, ket_qua_xu_ly_giai_quyet_khac: result });
    }
    const before = [await column(reported), await column(blank)];
    const res = await api.call('ql', 'POST', '/legacy-migration/commit', { records });
    const summary = L.short(Object.fromEntries(Object.entries(d(res) ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.length : v])));
    t.ok('tool runs', res.status < 300, `${brief(res)} ${summary}`);
    const errs = d(res)?.errors;
    t.note(`commit answered ${res.status} created ${JSON.stringify(d(res)?.created?.petitions)} errors ${L.short(Array.isArray(errs) ? errs.map((e) => String(e.message ?? e.error ?? JSON.stringify(e)).split('\n').filter(Boolean).pop()).slice(0, 1) : errs)}`);
    const after = [await column(reported), await column(blank)];
    t.ok('petitions 1 and 3 unchanged', after[0].t === before[0].t && after[1].t === before[1].t && (await count(reported)) === 1, `${await count(reported)} entries`);
    const two = await hist(unreported);
    t.ok('petition 2: exactly one more entry, source IMPORT', two.length === 2 && two[0].source === 'IMPORT' && two[0].content === `Nguồn hệ cũ ${s.run}`, two.map((r) => r.source).join());
  });

  // ── folder 03 ────────────────────────────────────────────────────────────────────────────────────────────────
  await scenario('DVX-03-01', async (t) => {
    t.note('server side: the value behind the column (its place and hiding it are screen checks)');
    const p = await s.reported('D-T7-3', 3);
    const q = await given();
    const rows = await s.list('d1b');
    t.ok('reported row has the time, unreported has none', !!rows.find((r) => r.id === p.id)?.ketQuaBaoCaoLuc && rows.find((r) => r.id === q.id)?.ketQuaBaoCaoLuc === null);
  });

  // Fixed instants (Viet Nam time): a report cannot be back-dated through the API, so the mirrored column is set by SQL.
  const dated = async (mark) => {
    const at = ['2026-12-31T23:59:00+07:00', '2027-01-01T00:30:00+07:00', '2027-01-01T23:59:00+07:00', null];
    const made = [];
    for (const when of at) {
      const p = await s.given(`D-${mark}`, 'Tổ công tác Số 7');
      if (when) await pg.query('UPDATE "petitions" SET "ketQuaBaoCaoLuc" = $2, "ketQuaXuLyKhac" = $3 WHERE "id" = $1', [p.id, new Date(when), `UATDV ${s.run}`]);
      made.push(p);
    }
    return made;
  };
  const pick = async (made, more) => {
    const ids = made.map((p) => p.id);
    return (await s.list('ql', s.run, more)).map((r) => ids.indexOf(r.id)).filter((i) => i >= 0);
  };

  await scenario('DVX-03-02', async (t) => {
    t.note('server side');
    const made = await dated('SORT');
    const asc = await pick(made, '&sortBy=ketQuaBaoCaoLuc&sortOrder=asc');
    const desc = await pick(made, '&sortBy=ketQuaBaoCaoLuc&sortOrder=desc');
    t.ok('ascending, empty last', asc.join() === '0,1,2,3', asc.join());
    t.ok('descending, empty last', desc.join() === '2,1,0,3', desc.join());
    const all = await api.call('ql', 'GET', `/petitions?${WIDE}&limit=20&sortBy=ketQuaBaoCaoLuc&sortOrder=desc`);
    t.ok('whole database: first page holds no empty time', rowsOf(all.body).length > 0 && rowsOf(all.body)[0].ketQuaBaoCaoLuc !== null, all.status);
  });

  await scenario('DVX-03-03', async (t) => {
    t.note('server side');
    const made = await dated('NGAY');
    const tag = (from, to) => `&tk=${encodeURIComponent(`ketQuaBaoCaoLuc~${from}${to ? `..${to}` : ''}`)}`;
    const one = (await pick(made, tag('01/01/2027'))).sort();
    const two = (await pick(made, tag('31/12/2026'))).sort();
    t.ok('01/01/2027 -> 00:30 and 23:59', one.join() === '1,2', one.join() || 'none');
    t.ok('31/12/2026 -> one', two.join() === '0', two.join() || 'none');
  });

  await scenario('DVX-03-04', async (t) => {
    t.note('server side');
    await dated('XUAT');
    const rows = await s.list('t7a');
    const res = await api.bytes('t7a', 'GET', `/petitions/export/danh-sach?${WIDE}&search=${s.run}`);
    const cells = res.status === 200 ? await L.sheet(res.buf) : [];
    const h = cells.findIndex((r) => r.includes('Thời điểm báo cáo'));
    const head = cells[h] ?? [];
    const col = head.indexOf('Thời điểm báo cáo');
    t.ok('column right after the result column', col > 0 && head[col - 1] === 'Kết quả xử lý, giải quyết khác', `${res.status} after "${head[col - 1]}"`);
    const body = cells.slice(h + 1).filter((r) => r.some((c) => c.includes(s.run)));
    t.ok('as many rows as the list', body.length === rows.length, `${body.length}/${rows.length}`);
    const vn = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)).replace(',', '');
    const want = rows.filter((r) => r.ketQuaBaoCaoLuc).map((r) => vn(r.ketQuaBaoCaoLuc)).sort();
    const got = body.map((r) => r[col]).filter((v) => v && v !== '—').sort();
    t.ok('times equal the screen values', want.join('|') === got.join('|'), `${got.slice(0, 3).join(', ')} vs ${want.slice(0, 3).join(', ')}`);
  });
};
