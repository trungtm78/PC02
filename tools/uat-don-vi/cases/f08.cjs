/** Folder 08, behaviour that existed before (DVX-08-04 is compare-lists.cjs). Oracle: uat/approved/08, SPEC AC-R01..R10. */
const { wardKit } = require('../ward.cjs');

module.exports = async ({ L, api, pg, s }) => {
  const { scenario, d, brief, rowsOf, UNIT, WIDE } = L;

  await scenario('DVX-08-01', async (t) => {
    const work = async (who, unitName) => {
      const p = await s.given(`D-R01-${who}`, unitName, who);
      const change = { senderName: `Sửa ${who} ${s.run}`, detailContent: `Nội dung sửa ${s.run}`, donViGiaiQuyet: 'Đội 4' };
      const put = await s.edit(p, who, change);
      const now = await s.detail(p, who);
      t.ok(`${who} creates, edits, reads back`, put.status === 200 && Object.entries(change).every(([k, v]) => now?.[k] === v), brief(put));
      return p;
    };
    const first = await work('d1b', 'Tổ công tác Số 7');
    await work('t1a', 'Tổ công tác Số 7');
    await work('t3a', 'Tổ công tác Số 7');
    t.ok('set view-only', await L.overrides(api, 'd1b', {}));
    try {
      await L.sleep(3000);
      t.ok('view-only: reads', (await api.call('d1b', 'GET', `/petitions/${first.id}`)).status === 200);
      const add = await api.call('d1b', 'POST', '/petitions', { receivedDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10), senderName: `Chỉ xem UATDV ${s.run}`, crimeChinhId: L.readState().crimeId });
      const put = await s.edit(first, 'd1b', { notes: 'x' });
      t.ok('view-only: add and edit 403', add.status === 403 && put.status === 403, `${add.status}/${put.status}`);
    } finally {
      await L.overrides(api, 'd1b');
    }
  });

  await scenario('DVX-08-02', async (t) => {
    const p = await s.given('D-T7', 'Tổ công tác Số 7');
    const empty = await s.old('D-TRONG', { donViGiaiQuyet: 'Trả đơn', enteredById: 'uatdv-u-goc' });
    const res = await api.call('ql', 'GET', `/petitions?${WIDE}&limit=1`);
    const total = res.body?.total ?? res.body?.data?.total ?? res.body?.meta?.total;
    const q = (await pg.query('SELECT count(*)::int AS all, count(*) FILTER (WHERE "receivedDate" IS NOT NULL)::int AS dated FROM "petitions" WHERE "deletedAt" IS NULL')).rows[0];
    t.ok('list total = database', total === q.all, `${total}/${q.all} (with a received date ${q.dated})`);
    for (const x of [p, empty]) {
      const put = await s.edit(x, 'ql', { notes: `ADMIN ${s.run}`, ...(x === empty && { senderName: x.senderName }) });
      t.ok(`ql edits ${x === p ? 'D-T7' : 'D-TRONG'}`, put.status === 200 && (await s.detail(x))?.notes === `ADMIN ${s.run}`, brief(put));
    }
  });

  await scenario('DVX-08-03', async (t) => {
    for (const [kind, field, mine, theirs] of [['incidents', 'description', `uatdv-${s.run}-i7`, `uatdv-${s.run}-i8x`], ['cases', 'name', `uatdv-${s.run}-c7`, `uatdv-${s.run}-c8x`]]) {
      for (const [id, team] of [[mine, UNIT.t7], [theirs, UNIT.t8]]) {
        if (kind === 'incidents') await pg.query(`INSERT INTO "incidents" ("id","code","name","assignedTeamId","ngayDeXuat","updatedAt") VALUES ($1,$2,$3,$4,now(),now())`, [id, `VV-${id}`, `Hồ sơ UATDV ${s.run} ${id}`, team]);
        else await pg.query(`INSERT INTO "cases" ("id","name","caseProvenance","assignedTeamId","ngayDeXuat","updatedAt") VALUES ($1,$2,'DIRECT_DISCOVERY',$3,now(),now())`, [id, `Hồ sơ UATDV ${s.run} ${id}`, team]);
      }
      const period = kind === 'incidents' ? WIDE.replace('fromDate', 'fromDateRange').replace('toDate', 'toDateRange') : WIDE;
      const list = rowsOf((await api.call('t7a', 'GET', `/${kind}?${period}&limit=100&search=${s.run}`)).body).map((x) => x.id);
      t.ok(`${kind}: sees Tổ 7 only`, list.includes(mine) && !list.includes(theirs), `${list.includes(mine)}/${list.includes(theirs)}`);
      const value = `Đã sửa UATDV ${s.run}`;
      const before = d(await api.call('t7a', 'GET', `/${kind}/${mine}`));
      const put = await api.call('t7a', 'PUT', `/${kind}/${mine}`, { [field]: value, expectedUpdatedAt: before?.updatedAt });
      t.ok(`${kind}: edits own`, put.status === 200 && d(await api.call('t7a', 'GET', `/${kind}/${mine}`))?.[field] === value, brief(put));
      const no = await api.call('t7a', 'PUT', `/${kind}/${theirs}`, { [field]: value });
      t.ok(`${kind}: Tổ 8 refused`, no.status === 403, no.status);
    }
  });

  await scenario('DVX-08-05', async (t) => {
    const id = `uatdv-${s.run}-i2`;
    await pg.query(`INSERT INTO "incidents" ("id","code","name","assignedTeamId","ngayDeXuat","updatedAt") VALUES ($1,$2,$3,$4,now(),now())`, [id, `VV-${id}`, `Vụ việc ${id}`, UNIT.to2]);
    const read = async () => d(await api.call('d1b', 'GET', `/incidents/${id}`));
    const save = async (ketQuaXuLy) => api.call('d1b', 'PATCH', `/incidents/${id}/result`, { ketQuaXuLy, expectedUpdatedAt: (await read())?.updatedAt });
    const a = await save('Lần 1');
    const b = await save('Lần 2');
    t.ok('second replaces first', a.status === 200 && b.status === 200 && (await read())?.ketQuaXuLy === 'Lần 2', `${brief(a)} ${brief(b)}`);
    const c = await save('');
    t.ok('clearing works', c.status === 200 && !(await read())?.ketQuaXuLy, brief(c));
  });

  await scenario('DVX-08-06', async (t) => {
    t.note('slip compared with a twin request that has the four contacts (no slip of the old build holds the same data)');
    const kit = await wardKit(api, pg, s.run);
    const text = async (w) => {
      const file = await api.bytes('ph', 'GET', `/ward-assignments/${w.id}/decisions/${w.decisionId}/slip`);
      return file.status === 200 ? L.docxText(file.buf) : '';
    };
    const plain = await kit.make('W-R06', 'APPROVED');
    t.ok('draft, submit, approve, slip without the four fields', !!plain.decisionId);
    const contacts = { wardChiefName: 'Trưởng KHONGIN', wardChiefPhone: '0955555555', wardOfficerName: 'Phó KHONGIN', wardOfficerPhone: '0966666666' };
    const twin = await kit.make('W-R06', 'APPROVED', contacts);
    const a = await text(plain);
    const b = await text(twin);
    const norm = (x) => x.replace(/\d+/g, '<n>');
    t.ok('slip has content', a.includes('Báo kết quả trước hạn') && a.includes(s.run), a.length);
    t.ok('same text apart from numbers; no contact printed', norm(a) === norm(b) && !/KHONGIN|0955555555|0966666666/.test(b), norm(a) === norm(b) ? 'equal' : 'differs');
  });

  await scenario('DVX-08-07', async (t) => {
    const p = await s.reported('D-T7-3', 3);
    const fill = await s.edit(p, 'd1b', { petitionType: 'TO_CAO', nguonDon: 'Công an' });
    t.ok('set-up: the fields the proposal slip asks for', fill.status === 200, brief(fill));
    const code = 'UATDV_KET_QUA';
    const templates = async () => rowsOf((await api.call('d1b', 'GET', '/petitions/export-templates')).body);
    let list = await templates();
    if (!list.some((x) => x.code === code)) {
      const D = L.fromBackend('docx');
      const file = await D.Packer.toBuffer(new D.Document({ sections: [{ children: [new D.Paragraph('Đơn vị: {don_vi_giai_quyet}'), new D.Paragraph('Kết quả: {ket_qua_xu_ly_giai_quyet_khac}')] }] }));
      const up = await api.upload('ql', '/document-templates', { code, name: 'UATDV kết quả', entityType: 'DON_THU', category: 'Khác' }, 'uat.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', file);
      const on = await api.call('ql', 'PATCH', `/document-templates/${d(up)?.id}/trang-thai`, { status: 'active' });
      t.ok('set-up template with the result field', on.status === 200, `${brief(up)} ${brief(on)}`);
      list = await templates();
    }
    const print = async (templateCode) => {
      const id = list.find((x) => x.code === templateCode)?.id;
      if (!id) return { text: '', why: 'no template' };
      const r = await api.bytes('d1b', 'POST', `/petitions/${p.id}/export-documents`, { templateIds: [id], mode: 'merged' });
      return r.status < 300 ? { text: L.docxText(r.buf), why: `${r.status}` } : { text: '', why: `${r.status} ${r.buf.toString().slice(0, 120)}` };
    };
    const own = await print(code);
    t.ok('unit text and latest result printed', own.text.includes('Tổ công tác Số 7') && own.text.includes(`Báo cáo 3 UATDV ${s.run}`) && !own.text.includes(`Báo cáo 2 UATDV ${s.run}`), own.why);
    const proposal = list.find((x) => /DE_XUAT/.test(x.code));
    if (!proposal) t.note('no "Phiếu đề xuất" template in this database');
    else {
      const x = await print(proposal.code);
      t.ok(`${proposal.code} prints the unit`, x.text.includes('Tổ công tác Số 7'), x.why);
    }
  });

  await scenario('DVX-08-08', async (t) => {
    const p = await s.given('D-R08', 'Đội 4');
    const before = await s.sees('cp', p);
    const made = await api.call('ql', 'POST', '/admin/data-grants', { granteeId: 'uatdv-u-cp', teamId: UNIT.d4, accessLevel: 'READ' });
    const id = d(made)?.id;
    t.ok('grant', made.status === 201 && !!id, brief(made));
    const listed = rowsOf((await api.call('ql', 'GET', '/admin/data-grants')).body).some((g) => g.id === id);
    t.ok('listed', listed);
    await L.sleep(5500);
    t.ok('cp sees it now, not before', !before && (await s.sees('cp', p)), `before ${before}`);
    const gone = await api.call('ql', 'DELETE', `/admin/data-grants/${id}`);
    await L.sleep(5500);
    t.ok('revoked: gone again', gone.status === 200 && !(await s.sees('cp', p)), gone.status);
  });

  await scenario('DVX-08-09', async (t) => {
    const p = await s.given('D-T7', 'Tổ công tác Số 7');
    const f = `uatdv-${s.run}-f`;
    const at = new Date();
    const ql = 'uatdv-u-ql';
    const insert = (table, row) => pg.query(`INSERT INTO "${table}" (${Object.keys(row).map((k) => `"${k}"`).join(',')}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`).join(',')})`, Object.values(row));
    await insert('proc_flows', { id: f, recordKind: 'PETITION', name: `Quy trình UATDV ${s.run}`, createdById: ql, updatedById: ql, updatedAt: at });
    await insert('proc_flow_versions', { id: `${f}-v`, flowId: f, versionNo: 1, status: 'PUBLISHED', createdById: ql, updatedAt: at });
    await insert('proc_flow_steps', { id: `${f}-s`, versionId: `${f}-v`, stepKey: 's1', order: 1, name: 'Xác minh', durationValue: 5, durationUnit: 'DAY', anchor: 'RECEIVED', redDays: 1, yellowDays: 2, greenDays: 3 });
    await insert('proc_record_flows', { id: `${f}-r`, recordKind: 'PETITION', recordId: p.id, petitionId: p.id, flowId: f, versionId: `${f}-v`, match: 'MANUAL', updatedAt: at });
    await insert('proc_record_steps', { id: `${f}-rs`, recordFlowId: `${f}-r`, recordKind: 'PETITION', recordId: p.id, stepId: `${f}-s`, stepKey: 's1', order: 1, status: 'OPEN', startAt: at, updatedAt: at });
    await insert('proc_record_step_parties', { id: `${f}-p`, recordStepId: `${f}-rs`, partyKind: 'TEAM', teamId: UNIT.t8, role: 'MAIN', order: 1 });
    try {
      const got = await api.call('t8a', 'GET', `/petitions/${p.id}`);
      t.ok('t8a opens', got.status === 200, got.status);
      const put = await s.edit(p, 't8a', { notes: 'x' });
      const rep = await s.report(p, 't8a', 'x');
      t.ok('edit and report 403', put.status === 403 && rep.status === 403, `${put.status}/${rep.status}`);
    } finally {
      // A published flow must not stay: it would be offered to other petitions.
      await pg.query(`UPDATE "proc_record_steps" SET "status" = 'DONE' WHERE "id" = $1`, [`${f}-rs`]).catch(() => {});
    }
  });

  await scenario('DVX-08-10', async (t) => {
    const p = await s.given('D-R10', 'Tổ công tác Số 7');
    const up = async (who) => api.upload(who, '/documents', { title: `UATDV ${s.run}`, petitionId: p.id }, 'Biên bản.pdf', 'application/pdf', L.PDF);
    const own = await up('d1b');
    const other = await up('d1a');
    t.ok('d1b and d1a upload', own.status === 201 && other.status === 201, `${brief(own)} ${brief(other)}`);
    for (const [name, x] of [['own', own], ['the other person’s', other]]) {
      const down = await api.bytes('d1b', 'GET', `/documents/${d(x)?.id}/download`);
      const del = await api.call('d1b', 'DELETE', `/documents/${d(x)?.id}`);
      t.ok(`d1b downloads (identical) and deletes ${name}`, down.status === 200 && down.buf.equals(L.PDF) && del.status === 200, `${down.status}/${del.status}`);
    }
  });
};
