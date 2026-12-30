/** Folder 06, contacts on a ward request (server side). Oracle: uat/approved/06 and SPEC BR-21, BR-22, AC-46..AC-51. */
const { wardKit } = require('../ward.cjs');

const FIELDS = ['wardChiefName', 'wardChiefPhone', 'wardOfficerName', 'wardOfficerPhone'];
const CONTACTS = { wardChiefName: 'Lê Văn Trưởng', wardChiefPhone: '0903123456', wardOfficerName: 'Ngô Thị Phó', wardOfficerPhone: '028 3838 1234' };
const contactsOf = (w) => FIELDS.map((f) => w?.[f] ?? null).join('|');

module.exports = async ({ L, api, pg, s }) => {
  const { scenario, brief, access } = L;
  const kit = await wardKit(api, pg, s.run);
  const patch = (who, w, body) => kit.stamped(who, 'PATCH', w.id, '/contacts', body);
  const put = async (w, name, extra) => kit.stamped('ph', 'PATCH', w.id, '', { ...kit.content(name), ...extra });
  const code = (res) => `${brief(res)} ${L.short(res.body?.details ?? res.body?.error?.details ?? '')}`;

  await scenario('DVX-06-01', async (t) => {
    t.note('server side');
    const w = await kit.make('W-06-01');
    t.ok('draft without the four fields saved', !!w.id && contactsOf(await kit.read(w.id, 'ph')) === '|||');
    const up = await put(w, 'W-06-01', { wardChiefName: CONTACTS.wardChiefName, wardChiefPhone: CONTACTS.wardChiefPhone });
    const again = await kit.read(w.id, 'ph');
    t.ok('chief values kept', up.status === 200 && again.wardChiefName === CONTACTS.wardChiefName && again.wardChiefPhone === CONTACTS.wardChiefPhone, code(up));
    const sub = await kit.stamped('ph', 'POST', w.id, '/submit');
    t.ok('submits', sub.status < 300, code(sub));
  });

  await scenario('DVX-06-02', async (t) => {
    t.note('server side');
    const w = await kit.make('W-06-02');
    for (const phone of ['0903.123.456', '028 3838 1234', '+84903123456', '12345678', '123456789012345']) {
      const res = await put(w, 'W-06-02', { wardChiefPhone: phone });
      t.ok(`accept ${phone}`, res.status === 200 && (await kit.read(w.id, 'ph')).wardChiefPhone === phone, code(res));
    }
    const before = (await kit.read(w.id, 'ph')).wardChiefPhone;
    for (const phone of ['abc', '1234567', '1234567890123456']) {
      const res = await put(w, 'W-06-02', { wardChiefPhone: phone });
      t.ok(`refuse ${phone} 400 naming the field`, res.status === 400 && /wardChiefPhone/.test(res.text), code(res));
    }
    t.ok('stored value unchanged', (await kit.read(w.id, 'ph')).wardChiefPhone === before);
  });

  await scenario('DVX-06-03', async (t) => {
    t.note('server side');
    const w = await kit.make('W-06-03', 'APPROVED', CONTACTS);
    const frozen = async () => {
      const x = await kit.read(w.id);
      return JSON.stringify([x.status, x.dueOn ?? x.deadlineOn, x.submissionNo, x.code, x.rounds?.map((r) => (r.decisions ?? []).map((q) => [q.id, q.kind, q.slipNumber ?? q.slip?.number]))]);
    };
    const before = await frozen();
    const a = await patch('ph', w, { wardOfficerName: 'Điều tra viên do phường phân công' });
    const x = await kit.read(w.id, 'ph');
    t.ok('ph updates; detail says who, when, which field', a.status === 200 && x.wardOfficerName === 'Điều tra viên do phường phân công' && !!x.contactsUpdatedBy && !!x.contactsUpdatedAt && x.contactsChangedFields?.join() === 'wardOfficerName', `${code(a)} ${x.contactsChangedFields}`);
    t.ok('other values kept', x.wardChiefName === CONTACTS.wardChiefName && x.wardChiefPhone === CONTACTS.wardChiefPhone);
    const b = await patch('td', w, { wardChiefPhone: '0911222333' });
    const c = await patch('ph', w, { wardOfficerPhone: '' });
    const y = await kit.read(w.id);
    t.ok('td edits a phone, ph clears a field', b.status === 200 && c.status === 200 && y.wardChiefPhone === '0911222333' && y.wardOfficerPhone === null, `${b.status}/${c.status}`);
    const other = await patch('ph2', w, { wardOfficerName: 'x' });
    t.ok('ph2 refused', other.status === 403 || other.status === 404, other.status);
    t.ok('decision, slip, deadline, state unchanged', before === (await frozen()));
    await access(t, api, {
      method: 'PATCH', url: `/ward-assignments/${w.id}/contacts`, allow: ['ph', 'td', 'ql', 'ql2'], deny: [403, 404],
      body: async () => ({ wardOfficerName: 'Nguyễn Văn A', expectedUpdatedAt: (await kit.read(w.id)).updatedAt }),
    });
  });

  await scenario('DVX-06-04', async (t) => {
    t.note('server side (locked button with reason is a screen check; the flag behind it is checked)');
    const w = await kit.make('W-TRINH', 'SUBMITTED', CONTACTS);
    const x = await kit.read(w.id, 'ph');
    const flags = x.can ?? {};
    t.ok('detail flags: blocked, not editable', flags.contactsBlocked === true && !flags.editContacts, `blocked=${flags.contactsBlocked} edit=${flags.editContacts}`);
    const res = await patch('ph', w, { wardChiefName: 'đổi' });
    t.ok('refused', res.status >= 400 && res.status < 500, code(res));
    t.ok('value unchanged', (await kit.read(w.id)).wardChiefName === CONTACTS.wardChiefName);
  });

  await scenario('DVX-06-05', async (t) => {
    t.note('server side (labels and the call link are screen checks)');
    const name = 'Nguyễn Thị Họ Tên Thật Dài '.padEnd(60, 'a');
    const done = await kit.make('W-06-05', 'APPROVED', { ...CONTACTS, wardChiefName: name });
    const x = await kit.read(done.id);
    t.ok('detail shows the four values', contactsOf(x) === [name, CONTACTS.wardChiefPhone, CONTACTS.wardOfficerName, CONTACTS.wardOfficerPhone].join('|'));
    const tra = await kit.make('W-TRA', 'RETURNED', CONTACTS);
    await put(tra, 'W-TRA', { ...CONTACTS, wardChiefPhone: '0999888777' });
    const sub = await kit.stamped('ph', 'POST', tra.id, '/submit');
    const rounds = (await kit.read(tra.id)).rounds ?? [];
    const snaps = rounds.map((r) => (r.snapshot ?? r.content ?? {}).wardChiefPhone).filter(Boolean);
    t.ok('the two submissions keep the old and the new contact', sub.status < 300 && snaps.includes('0903123456') && snaps.includes('0999888777'), `${rounds.length} rounds, values ${snaps.join(',') || 'none'}`);
    const res = await api.bytes('td', 'GET', '/ward-assignments/export/danh-sach');
    const cells = res.status === 200 ? await L.sheet(res.buf) : [];
    const row = cells.find((r) => r.includes(name));
    t.ok('export: 4 values as on screen, leading 0 kept', !!row && [CONTACTS.wardChiefPhone, CONTACTS.wardOfficerName, CONTACTS.wardOfficerPhone].every((v) => row.includes(v)), `${res.status}, row ${row ? 'found' : 'missing'}`);
  });

  await scenario('DVX-06-06', async (t) => {
    t.note('server side');
    const w = await kit.make('W-06-06', 'APPROVED', CONTACTS);
    const stamp = (await kit.read(w.id)).updatedAt;
    const a = await api.call('ph', 'PATCH', `/ward-assignments/${w.id}/contacts`, { wardOfficerName: 'ph lưu trước', expectedUpdatedAt: stamp });
    const b = await api.call('td', 'PATCH', `/ward-assignments/${w.id}/contacts`, { wardOfficerName: 'td lưu sau', expectedUpdatedAt: stamp });
    t.ok('first saves, second 409', a.status === 200 && b.status === 409, `${a.status} ${code(b)}`);
    t.ok('first value stays', (await kit.read(w.id)).wardOfficerName === 'ph lưu trước');

  });
};
