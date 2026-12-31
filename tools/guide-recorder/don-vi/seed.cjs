/**
 * INVENTED data of the clips for the 17 units, on the LOCAL database pc02_guide_dvx only. Names of people are plainly
 * made up ("Nguyễn Văn Mẫu"), wards do not exist, identity numbers are zeros. Safe to run once on a fresh database.
 *
 *   DATABASE_URL=... GUIDE_BACKEND=<backend folder> GUIDE_DEMO_PASS=... SEED_ADMIN_PASSWORD=... node seed.cjs
 */
const path = require('node:path');
const BACKEND = process.env.GUIDE_BACKEND || path.join(__dirname, '../../../backend');
const { Client } = require(path.join(BACKEND, 'node_modules/pg'));
const bcrypt = require(path.join(BACKEND, 'node_modules/bcrypt'));
const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== '127.0.0.1' || url.pathname !== '/pc02_guide_dvx') { console.error('REFUSED: only the local database pc02_guide_dvx'); process.exit(2); }
const API = `http://127.0.0.1:${process.env.PORT || 3990}/api/v1`;
const PASS = process.env.GUIDE_DEMO_PASS;

const n10 = (n) => String(n).padStart(2, '0');
const UNITS = [
  ...[2, 3, 4, 5, 6].map((n) => ({ slug: `doi${n}`, id: `team_doi${n}_pc02`, name: `Đội ${n}` })),
  ...[1, 2].map((n) => ({ slug: `cs${n}`, id: `team_cs${n}_pc02`, name: `Cơ sở ${n}` })),
  ...Array.from({ length: 10 }, (_, i) => ({ slug: `tct${i + 1}`, id: `team_ct${n10(i + 1)}_pc02`, name: `Tổ công tác Số ${i + 1}` })),
];
const WARDS = ['Công an phường Hoa Mai', 'Công an phường Hoa Lan', 'Công an phường Hoa Hồng', 'Công an xã Hoa Sen', 'Công an xã Hoa Cúc'];
const KINDS = [['truong', '(Trưởng)', true], ['canbo', '(1)', false], ['canbo2', '(2)', false], ['canbo3', '(3)', false]];

const tokens = {};
async function call(who, method, route, body) {
  if (!tokens[who]) {
    const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: who, password: PASS }) });
    const b = await r.json();
    if (!b.accessToken) throw new Error(`sign-in ${who}: ${r.status} ${JSON.stringify(b).slice(0, 200)}`);
    tokens[who] = b.accessToken;
  }
  const r = await fetch(`${API}${route}`, { method, headers: { Authorization: `Bearer ${tokens[who]}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${route} by ${who}: ${r.status} ${t.slice(0, 700)}`);
  const b = t ? JSON.parse(t) : null;
  return b?.data ?? b;
}
const day = (back) => new Date(Date.now() - back * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

(async () => {
  const pg = new Client({ connectionString: url.toString() });
  await pg.connect();
  const q = (sql, a) => pg.query(sql, a).then((r) => r.rows);
  await q('DELETE FROM lawyers'); await q('DELETE FROM subjects'); await q('DELETE FROM cases');
  await q(`UPDATE feature_flags SET enabled = true WHERE key LIKE 'processing_flow%' OR key = 'ward-assignments'`);
  // units
  const team = (id, name, code, parent, level, ward) => q(`INSERT INTO teams (id,name,code,level,"parentId","wardId","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,now()) ON CONFLICT (id) DO NOTHING`, [id, name, code, level, parent, ward]);
  await team('team_pc02_goc', 'PC02', 'PC02', null, 0, null);
  await team('team_doi1_pc02', 'Đội 1', 'DOI1', 'team_pc02_goc', 1, null);
  for (const u of UNITS) await team(u.id, u.name, u.slug.toUpperCase(), 'team_pc02_goc', 1, null);
  const wardIds = (await q(`SELECT id FROM directories WHERE type='WARD' ORDER BY id LIMIT 5`)).map((r) => r.id);
  for (const [i, name] of WARDS.entries()) await team(`team_guide_ward_${i}`, name, `VD-CAP-${i + 1}`, null, 2, wardIds[i]);
  // the catalogue offers the units by name in "Đơn vị xử lý"
  for (const [i, u] of UNITS.entries()) await q(`INSERT INTO directories (id,type,code,name,"order","isActive","updatedAt") VALUES ($1,'DON_VI',$2,$3,$4,true,now()) ON CONFLICT DO NOTHING`, [`guide-dv-${u.slug}`, `GUIDE-${u.slug}`, u.name, i]);
  // lists show every period (the default is the current month)
  await q(`INSERT INTO system_settings (id,key,value,label,"updatedAt") VALUES ('guide-ky','THONG_KE_KY','TAT_CA','Kỳ thống kê',now()) ON CONFLICT (key) DO UPDATE SET value='TAT_CA'`);
  // people
  const hash = await bcrypt.hash(PASS, 10);
  const role = Object.fromEntries((await q('SELECT id,name FROM roles')).map((r) => [r.name, r.id]));
  const user = async (username, last, first, roleName, teamId, leader = false) => {
    await q(`INSERT INTO users (id,username,email,"firstName","lastName","passwordHash","roleId","isActive","twoFaSetupRequired","mustChangePassword","updatedAt") VALUES ($1,$1,$2,$3,$4,$5,$6,true,false,false,now())
      ON CONFLICT (id) DO UPDATE SET "passwordHash"=EXCLUDED."passwordHash","mustChangePassword"=false`, [username, `${username}@vidu.local`, first, last, hash, role[roleName]]);
    if (teamId) await q(`INSERT INTO user_teams ("userId","teamId","isLeader") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [username, teamId, leader]);
  };
  await user('qt1', 'Quản trị', 'Một', 'ADMIN'); await user('qt2', 'Quản trị', 'Hai', 'ADMIN');
  await user('doi1.nhap', 'Cán bộ', 'Đội 1', 'OFFICER', 'team_doi1_pc02');
  for (const u of UNITS) for (const [s, t, l] of KINDS) await user(`${u.slug}.${s}`, 'Tổng hợp', `${u.name} ${t}`, 'OFFICER', u.id, l);

  // rights: what production gives the 17 units
  const officer = (await q(`SELECT p.action||':'||p.subject k FROM role_permissions rp JOIN permissions p ON p.id=rp."permissionId" WHERE rp."roleId"=$1`, [role.OFFICER])).map((r) => r.k);
  const catalogue = await call('qt1', 'GET', '/authz/catalogue');
  const scoped = new Map();
  for (const r of catalogue.resources) for (const k of [...Object.values(r.basic), ...Object.values(r.extras)]) scoped.set(k, r.recordScoped);
  const at = (keys, reach) => Object.fromEntries(keys.filter((k) => scoped.has(k)).map((k) => [k, scoped.get(k) ? reach : 'ALL']));
  const not = new Set(['read:User', 'delete:Case', 'delete:Incident']);
  const unitEntries = {
    ...at(officer.filter((k) => !not.has(k) && !k.endsWith(':Petition')), 'TEAM_OWN'),
    'read:Petition': 'TEAM_OWN', 'reportResult:Petition': 'TEAM_OWN', 'write:Petition': 'TEAM_CREATED', 'edit:Petition': 'TEAM_CREATED', 'delete:Petition': 'TEAM_CREATED',
    'read:WardAssignment': 'OWN', 'write:WardAssignment': 'OWN', 'edit:WardAssignment': 'OWN', 'delete:WardAssignment': 'OWN', 'intake:WardAssignment': 'OWN',
  };
  const reason = 'Dữ liệu ví dụ cho clip hướng dẫn';
  const made = await call('qt1', 'POST', '/authz/templates', { name: 'Đơn vị xử lý: chỉ nhập kết quả', entries: unitEntries, reason });
  const one = await call('qt1', 'POST', '/authz/templates', { name: 'Đội 1', entries: at(officer, 'TEAM_TREE'), reason });
  const configs = await call('qt1', 'GET', '/authz/teams');
  for (const c of configs) {
    const t = c.teamId === 'team_doi1_pc02' ? one : UNITS.some((u) => u.id === c.teamId) ? made : null;
    if (t) await call('qt1', 'PUT', `/authz/teams/${c.teamId}`, { mode: 'EXPLICIT', memberTemplateId: t.id, leaderTemplateId: t.id, overrides: [], expectedRevision: c.revision, reason });
  }
  if ((await call('qt1', 'GET', '/authz/catalogue')).mode !== 'ENFORCE') {
    const c = await call('qt1', 'GET', '/authz/mode/comparison');
    const r = await call('qt1', 'POST', '/authz/mode/requests', { reason, acknowledge: c.fingerprint });
    const again = await call('qt2', 'GET', '/authz/mode/comparison');
    await call('qt2', 'POST', `/authz/mode/requests/${r.id ?? r.request?.id}/approve`, { acknowledge: again.fingerprint });
  }
  console.log('mode', (await call('qt1', 'GET', '/authz/catalogue')).mode);

  // petitions given to units by Đội 1
  const crime = async (like) => (await q('SELECT id FROM crimes WHERE name ILIKE $1 ORDER BY code LIMIT 1', [`%${like}%`]))[0]?.id;
  const lua = await crime('lừa đảo chiếm đoạt'), trom = await crime('trộm cắp'), lam = await crime('lạm dụng tín nhiệm');
  const P = (who, back, name, address, crimeId, text, more = {}) => call(who, 'POST', '/petitions', { receivedDate: day(back), senderName: name, senderAddress: address, senderPhone: '0900000001', crimeChinhId: crimeId, detailContent: text, summary: text.split('.')[0], ...more });
  const given = (unit) => ({ huongXuLy: 'GIAO_DON', donViGiaiQuyet: unit });
  const T1 = 'Tổ công tác Số 1';
  await P('doi1.nhap', 12, 'Trần Thị Thí Dụ', 'Số 1 đường Ví Dụ', lua, 'Bị một người quen qua mạng xã hội lừa chuyển 20 triệu đồng để đặt cọc mua xe. Đã nhiều lần liên hệ nhưng người này không trả lời.', given(T1));
  await P('doi1.nhap', 9, 'Lê Văn Minh Hoạ', 'Số 5 đường Ví Dụ', trom, 'Mất một xe máy để trước cửa nhà vào buổi tối. Có camera của nhà bên cạnh ghi hình.', given(T1));
  await P('doi1.nhap', 6, 'Phạm Thị Mẫu', 'Số 9 đường Ví Dụ', lam, 'Cho người quen mượn xe máy nhưng người này đem xe đi cầm và không trả lại.', given(T1));
  await P('doi1.nhap', 4, 'Hoàng Văn Thử', 'Số 12 đường Ví Dụ', lua, 'Bị mạo danh nhân viên giao hàng, yêu cầu chuyển khoản tiền cọc 3 triệu đồng.', given(T1));
  await P('doi1.nhap', 2, 'Nguyễn Văn Mẫu', 'Số 20 đường Ví Dụ', lua, 'Tố giác một người nhận 15 triệu đồng tiền đặt cọc thuê nhà rồi cắt liên lạc. Người gửi đơn đã nộp kèm ảnh chụp tin nhắn và biên lai chuyển tiền.', given(T1));
  await P('doi1.nhap', 3, 'Đỗ Thị Đơn Vị Khác', 'Số 30 đường Ví Dụ', trom, 'Đơn giao cho đơn vị khác, dùng để kiểm phạm vi.', given('Tổ công tác Số 2'));
  const list = (r) => (Array.isArray(r) ? r : r.data ?? r.items);
  const rows = list(await call('tct1.canbo', 'GET', '/petitions?limit=50'));
  const find = (name) => rows.find((r) => r.senderName === name);
  const early = find('Trần Thị Thí Dụ');
  await call('tct1.canbo2', 'POST', `/petitions/${early.id}/results`, { content: 'Đã mời người gửi đơn đến làm việc, ghi lời trình bày ban đầu.' });
  await call('tct1.canbo3', 'POST', `/petitions/${find('Lê Văn Minh Hoạ').id}/results`, { content: 'Đã trích xuất camera nhà bên cạnh, đang xác minh người trong hình.' });
  // reported a few days ago, so that "today" and "before" differ on screen
  console.log('tct1 sees', rows.map((r) => `${r.stt} ${r.senderName}`).join(' | '));

  // records of the unit itself
  await P('tct1.canbo2', 5, 'Vũ Thị Làm Mẫu', 'Số 40 đường Ví Dụ', trom, 'Mất điện thoại tại quán nước. Đơn do Tổ công tác Số 1 tiếp nhận trực tiếp.');
  await call('tct1.canbo2', 'POST', '/incidents', { name: 'Vụ trộm xe máy trước cửa nhà số 5 đường Ví Dụ', description: 'Người dân trình báo mất xe máy vào buổi tối.', benVu: 'Lê Văn Minh Hoạ', ngayDeXuat: day(8), assignedTeamId: 'team_ct01_pc02' });
  await call('tct1.canbo2', 'POST', '/cases', { name: 'Vụ lừa đảo nhận tiền cọc thuê nhà (ví dụ)', caseProvenance: 'DIRECT_DISCOVERY', crime: 'Lừa đảo chiếm đoạt tài sản', ngayDeXuat: day(5), assignedTeamId: 'team_ct01_pc02' });
  // investigators of the invented wards
  for (const [i, name] of ['Nguyễn Văn Điều Tra', 'Trần Văn Ví Dụ', 'Lê Thị Thí Dụ', 'Phạm Văn Mẫu', 'Hồ Văn Minh Hoạ'].entries())
    await call('qt1', 'POST', '/ward-investigators', { teamId: `team_guide_ward_${i}`, fullName: name, rank: 'Đại uý', allowSameName: true });
  await pg.end();
  console.log('SEEDED');
})().catch((e) => { console.error(e.message); process.exit(1); });
