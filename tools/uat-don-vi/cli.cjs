/**
 * Command-line UAT on scratch copies of the untouched production copy (production schema): the two tools, the
 * migration, going back, and the list compared with the product before the change.
 *
 *   node tools/uat-don-vi/cli.cjs [migration] [tools] [lists]      default: all three, one copy at a time
 *
 *   migration  DVX-05-04, DVX-02-07, DVX-02-15, DVX-07-03
 *   tools      folder 05
 *   lists      DVX-08-04
 *
 * Stop server.cjs first: every backend here listens on the same port, so two can never run.
 * Tool output is never printed: it names real units' free text and record numbers.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const L = require('./lib.cjs');

const { scenario, UNIT, WIDE, brief, d, rowsOf } = L;
const bcrypt = L.fromBackend('bcrypt');
const ACCOUNT_TOOL = 'src/authz/cli/cap-tai-khoan-don-vi.ts';
const LINK_TOOL = 'src/petitions/cli/nap-don-vi-xu-ly-don-thu.ts';
const SEVENTEEN = [2, 3, 4, 5, 6].map((n) => `doi${n}`).concat(['cs1', 'cs2'], Array.from({ length: 10 }, (_, i) => `tct${i + 1}`));
const teamOf = (slug) => slug.replace(/^doi(\d)$/, 'team_doi$1_pc02').replace(/^cs(\d)$/, 'team_cs$1_pc02').replace(/^tct(\d+)$/, (_, n) => `team_ct${n.padStart(2, '0')}_pc02`);
const PASSWORD = L.newPassword();
const RUN = randomBytes(4).toString('hex');
const PGBIN = 'C:/Program Files/PostgreSQL/18/bin';

async function copy(name) {
  const db = L.database(name);
  const admin = await L.connect(db.adminUrl);
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${L.ORIGIN_DB}"`);
  await admin.end();
  return L.connect(db.url);
}
async function drop(name, pg) {
  await pg?.end();
  const admin = await L.connect(L.database(name).adminUrl);
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.end();
}
function migrate(name) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(L.BACKEND, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd: L.BACKEND, encoding: 'utf8', env: { ...process.env, DATABASE_URL: L.database(name).url } });
  return { code: r.status, seconds: Math.round((Date.now() - t0) / 1000), out: `${r.stdout}${r.stderr}` };
}
async function addUser(pg, label, teams = [], role = 'OFFICER', username = `uatdv.${label}`) {
  const id = `uatdv-u-${label}`;
  await pg.query(
    `INSERT INTO "users" ("id","username","passwordHash","roleId","isActive","mustChangePassword","twoFaSetupRequired","firstName","lastName","updatedAt")
     VALUES ($1,$2,$3,(SELECT "id" FROM "roles" WHERE "name"=$4),true,false,false,$5,'UATDV',now())
     ON CONFLICT ("id") DO UPDATE SET "passwordHash"=EXCLUDED."passwordHash"`,
    [id, username, await bcrypt.hash(PASSWORD, 10), role, label],
  );
  for (const t of teams) await pg.query('INSERT INTO "user_teams" ("userId","teamId") VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, t]);
  return id;
}
let petitionNo = 0;
async function addPetition(pg, row) {
  petitionNo += 1;
  const id = `uatdv-${RUN}-p${petitionNo}`;
  const full = { id, stt: `1996-${parseInt(RUN.slice(0, 6), 16)}${petitionNo}`, senderName: `UATDV ${RUN} ${petitionNo}`, receivedDate: new Date(), ngayDeXuat: new Date(), detailContent: `UATDV ${RUN}`, updatedAt: new Date(), ...row };
  await pg.query(`INSERT INTO "petitions" (${Object.keys(full).map((k) => `"${k}"`).join(',')}) VALUES (${Object.keys(full).map((_, i) => `$${i + 1}`).join(',')})`, Object.values(full));
  return { id, stt: full.stt };
}
const one = async (pg, sql, params) => (await pg.query(sql, params)).rows[0];
const hashOf = async (pg, sql, params) => createHash('sha256').update(JSON.stringify((await pg.query(sql, params)).rows)).digest('hex');
const petitionsHash = (pg) => hashOf(pg, `SELECT count(*)::text AS n, sum(hashtext(p::text)::bigint)::text AS h FROM "petitions" p`);
const lines = (out, re) => out.split('\n').filter((l) => re.test(l));
/** The verdict line of a tool, without record numbers or free text. */
const verdict = (r) => `exit ${r.code} ${(lines(r.out, /^(DỪNG|ĐÃ|CHẠY THỬ|Mọi thứ|Không có)/)[0] ?? lines(r.out, /Error/)[0] ?? '').replace(/Mã lô.*/, '').slice(0, 140)}`;
const seedQuyen = (name) => {
  const r = L.tool('prisma/seed-quyen.ts', [], name);
  if (r.code !== 0) throw new Error(`seed-quyen: ${r.out.slice(-400)}`);
};
const scratch = () => fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pc02-uat-dvx-xlsx-'));
const accountTool = (name, folder) => L.tool(ACCOUNT_TOOL, ['--that', '--nguoi-thuc-hien', 'uatdv.ql', '--ra', folder, '--dia-chi', 'http://127.0.0.1'], name);
const linkDry = (name) => L.tool(LINK_TOOL, [], name);
const toLink = (out) => Number(/SẼ NỐI: (\d+)/.exec(out)?.[1]);
const linkReal = (name, n) => L.tool(LINK_TOOL, ['--that', '--xac-nhan', String(n), '--nguoi-thuc-hien', 'uatdv.ql'], name);
const batch = async (pg, kind) => (await one(pg, 'SELECT "id" FROM "unit_tool_batches" WHERE "kind" = $1 AND "revertedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1', [kind]))?.id;
const undo = (tool, name, id) => L.tool(tool, ['--hoan-tac', id, '--nguoi-thuc-hien', 'uatdv.ql'], name);

/** The workbooks under `folder` (the tool makes a dated folder of its own in it). */
const filesOf = (folder) => fs.readdirSync(folder, { recursive: true }).map(String).filter((f) => f.endsWith('.xlsx')).sort();
async function sheetsOf(folder) {
  return Promise.all(filesOf(folder).map(async (f) => ({ name: path.basename(f), rows: await L.sheet(fs.readFileSync(path.join(folder, f))) })));
}
const newPasswords = (sheets) => sheets.find((s) => s.name.startsWith('tai-khoan-17')).rows.slice(1).filter((r) => r[3]).map((r) => ({ unit: r[0], username: r[2], password: r[3], note: r[5] }));

/** True when none of the words appears in the data of the database (pg_dump read as a stream, nothing written). */
function inDatabase(name, words) {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(PGBIN, 'pg_dump.exe'), ['--data-only', '-h', '127.0.0.1', '-p', '5433', '-U', 'postgres', '-d', name], { env: { ...process.env, PGPASSWORD: 'postgres' } });
    const found = new Set();
    let tail = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const text = tail + chunk;
      for (const w of words) if (text.includes(w)) found.add(w);
      tail = text.slice(-64);
    });
    child.on('close', (code) => (code === 0 ? resolve(found.size) : reject(new Error(`pg_dump exit ${code}`))));
  });
}

// ── migration, creating unit, reconciliation, going back ───────────────────────────────────────────────────────
async function migrationPart() {
  const name = 'pc02_uat_dvx_cli_mig';
  const pg = await copy(name);
  let server = null;
  try {
    const crimeChinhId = (await one(pg, 'SELECT "id" FROM "crimes" ORDER BY "code" LIMIT 1')).id;
    await addUser(pg, 'ql', [], 'ADMIN');
    const people = { to2: await addUser(pg, 'm2', [UNIT.to2]), root: await addUser(pg, 'mr', [UNIT.root]), two: await addUser(pg, 'mt', [UNIT.to2, UNIT.d4]) };
    const made = {};
    for (const [k, enteredById] of Object.entries(people)) made[k] = await addPetition(pg, { enteredById, crimeChinhId, donViGiaiQuyet: 'Trả đơn' });
    const stampBefore = await hashOf(pg, 'SELECT max("updatedAt")::text AS m, count(*)::text AS n FROM "petitions"');
    const first = migrate(name);
    seedQuyen(name);

    await scenario('DVX-05-04', async (t) => {
      t.ok('migration succeeds', first.code === 0, `exit ${first.code}`);
      const unit = async (p) => (await one(pg, 'SELECT "createdTeamId" AS c FROM "petitions" WHERE "id" = $1', [p.id])).c;
      t.ok('entered by Tổ 2 – Đội 1 → that unit', (await unit(made.to2)) === UNIT.to2, await unit(made.to2));
      t.ok('root team / two units → empty', (await unit(made.root)) === null && (await unit(made.two)) === null);
    });

    await scenario('DVX-02-07', async (t) => {
      const q = await one(pg, `SELECT (SELECT count(*) FROM "petition_result_entries" WHERE "source" = 'LEGACY' AND "reportedAt" IS NULL)::int AS legacy,
        (SELECT count(*) FROM "petitions" WHERE btrim(coalesce("ketQuaXuLyKhac", ''), E' \\t\\r\\n') <> '')::int AS with_result,
        (SELECT count(*) FROM "petitions" p JOIN "petition_result_entries" e ON e."petitionId" = p."id" WHERE e."content" IS DISTINCT FROM p."ketQuaXuLyKhac")::int AS cut`);
      t.ok('LEGACY entries without time = petitions with a result, nothing cut', q.legacy === q.with_result && q.cut === 0, `${q.legacy}/${q.with_result}, different ${q.cut}`);
    });

    await scenario('DVX-02-15', async (t) => {
      const desk = await addUser(pg, 'desk', [UNIT.to2], 'ADMIN');
      const A = await addPetition(pg, { enteredById: desk, crimeChinhId });
      const B = await addPetition(pg, { enteredById: desk, crimeChinhId });
      const state = { password: PASSWORD };
      const migratedAt = new Date();
      const run = async (starter, work) => {
        server = await starter(name);
        try {
          return await work(L.client(server.base, state));
        } finally {
          server.stop();
          server = null;
        }
      };
      let C = null;
      const old = await run(L.baseServer, async (api) => {
        const save = async (p, text) => {
          const now = d(await api.call('ql', 'GET', `/petitions/${p.id}`));
          return api.call('ql', 'PUT', `/petitions/${p.id}`, { ketQuaXuLyKhac: text, expectedUpdatedAt: now?.updatedAt });
        };
        const a = await save(A, 'Bản cũ ghi A');
        const b = await save(B, 'Bản cũ ghi B');
        const c = await api.call('desk', 'POST', '/petitions', { receivedDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10), senderName: `C UATDV ${RUN}`, crimeChinhId });
        C = d(c)?.id;
        return [a, b, c];
      });
      t.ok('old code edits A, B and creates C', old[0].status === 200 && old[1].status === 200 && old[2].status === 201, old.map(brief).join(' '));
      const rep = await run(L.server, async (api) => api.call('ql', 'POST', `/petitions/${A.id}/results`, { content: 'Bản mới ghi A' }));
      t.ok('new code reports on A before reconciling', rep.status === 201, brief(rep));
      const reconcile = () => one(pg, `SELECT * FROM pc02_reconcile_petition_results($1)`, [migratedAt]);
      const r1 = await reconcile();
      const r2 = await reconcile();
      const hist = async (id) => (await pg.query('SELECT "content" FROM "petition_result_entries" WHERE "petitionId" = $1 ORDER BY "seq"', [id])).rows.map((r) => r.content);
      t.ok('A keeps old then new', (await hist(A.id)).join('|') === 'Bản cũ ghi A|Bản mới ghi A', (await hist(A.id)).join('|'));
      t.ok('B gets its entry, C its creating unit', (await hist(B.id)).join() === 'Bản cũ ghi B' && r1.entries_added === 1 && r1.creators_set >= 1 && (await one(pg, 'SELECT "createdTeamId" AS c FROM "petitions" WHERE "id" = $1', [C])).c === UNIT.to2, JSON.stringify(r1));
      t.ok('second run adds nothing', r2.entries_added === 0 && r2.creators_set === 0, JSON.stringify(r2));
      const diff = await one(pg, `SELECT count(*)::int AS n FROM "petitions" p LEFT JOIN LATERAL (SELECT "content" FROM "petition_result_entries" e WHERE e."petitionId" = p."id" ORDER BY "seq" DESC LIMIT 1) l ON true WHERE nullif(trim(l."content"), '') IS DISTINCT FROM nullif(trim(p."ketQuaXuLyKhac"), '')`);
      t.ok('column differs from the latest entry nowhere', diff.n === 0, diff.n);
    });

    await scenario('DVX-07-03', async (t) => {
      t.ok('migration <= 180 s', first.code === 0 && first.seconds <= 180, `${first.seconds} s (with prisma start)`);
      void stampBefore;
      const folder = scratch();
      try {
        const acc = accountTool(name, folder);
        t.ok('account tool', acc.code === 0, verdict(acc));
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
      const link = linkReal(name, toLink(linkDry(name).out));
      t.ok('link tool', link.code === 0, verdict(link));
      const latest = () => hashOf(pg, 'SELECT "id", "ketQuaXuLyKhac" FROM "petitions" WHERE "ketQuaXuLyKhac" IS NOT NULL ORDER BY "id"');
      const before = await latest();
      const u1 = undo(LINK_TOOL, name, await batch(pg, 'PROCESSING_UNIT_LINK'));
      const u2 = undo(ACCOUNT_TOOL, name, await batch(pg, 'UNIT_ACCOUNTS'));
      t.ok('steps 1, 2: undo link, undo accounts', u1.code === 0 && u2.code === 0, `${verdict(u1)} / ${verdict(u2)}`);
      const sql = (file) => pg.query(fs.readFileSync(path.join(L.BACKEND, 'scripts/rollback', file), 'utf8'));
      await sql('unit-processing-reach-down.sql');
      const reader = (await one(pg, `SELECT "id" FROM "users" WHERE "username" = 'uatdv.ql'`)).id;
      await pg.query(`INSERT INTO "notifications" ("id", "userId", "type", "title", "message") VALUES ('uatdv-new-notice', $1, 'PETITION_RESULT_REPORTED', 'UATDV', 'UATDV')`, [reader]);
      await sql('petition-unit-notices-down.sql');
      t.ok('step 3: new reach cleared', (await one(pg, `SELECT count(*)::int AS n FROM "permission_template_entries" WHERE "reach" = 'TEAM_CREATED'`)).n === 0);
      await addUser(pg, 'm7', [UNIT.t7]);
      server = await L.baseServer(name);
      try {
        const api = L.client(server.base, { password: PASSWORD });
        const list = await api.call('ql', 'GET', `/petitions?${WIDE}&limit=20`);
        const mode = d(await api.call('ql', 'GET', '/authz/mode'));
        t.ok('step 4: the old code serves the list in ENFORCE', list.status === 200 && rowsOf(list.body).length === 20 && mode?.mode === 'ENFORCE', `${list.status} ${mode?.mode}`);
        const bell = await api.call('ql', 'GET', '/notifications');
        t.ok('the old code still reads a bell that holds a notice of the new type', bell.status === 200 && JSON.stringify(bell.body).includes('uatdv-new-notice'), brief(bell));
        const unit = await api.call('m7', 'GET', `/petitions?${WIDE}&limit=5`);
        t.ok('a unit account is served too (GET /petitions)', unit.status === 200, brief(unit));
      } finally {
        server.stop();
        server = null;
      }
      t.ok('latest results intact', before === (await latest()));
      await sql('ward-contacts-search-down.sql');
      await sql('unit-processing-down.sql');
      const again = migrate(name);
      t.ok('optional down script, then migrate again', again.code === 0, `exit ${again.code} in ${again.seconds} s`);
      t.note('the old code ran from source with the installed (new) database client, not from its own build');
    });
  } finally {
    server?.stop();
    await drop(name, pg);
  }
}

// ── folder 05 ──────────────────────────────────────────────────────────────────────────────────────────────────
async function toolsPart() {
  const name = 'pc02_uat_dvx_cli_tools';
  const pg = await copy(name);
  const folders = [];
  const folder = () => {
    folders.push(scratch());
    return folders.at(-1);
  };
  let server = null;
  try {
    const m = migrate(name);
    if (m.code !== 0) throw new Error(`migrate: ${m.out.slice(-400)}`);
    seedQuyen(name);
    const ql = await addUser(pg, 'ql', [], 'ADMIN');
    const crimeChinhId = (await one(pg, 'SELECT "id" FROM "crimes" ORDER BY "code" LIMIT 1')).id;
    const users = () => hashOf(pg, `SELECT "username", "firstName", "lastName", "canDispatch", "isActive", "passwordHash" FROM "users" WHERE "username" NOT LIKE 'uatdv.%' ORDER BY "username"`);
    const configs = () => hashOf(pg, 'SELECT "teamId", "mode", "memberTemplateId", "leaderTemplateId" FROM "team_permission_configs" ORDER BY "teamId"');
    const names = async () => (await pg.query(`SELECT "username", "firstName", "lastName", "canDispatch", "isActive" FROM "users" WHERE "username" NOT LIKE 'uatdv.%' ORDER BY "username"`)).rows;
    const rights = async () => {
      const out = {};
      for (const slug of SEVENTEEN) {
        const team = teamOf(slug);
        const template = (await pg.query(
          `SELECT p."action" || ':' || p."subject" || '@' || e."reach" AS k, p."subject" FROM "team_permission_configs" c JOIN "permission_template_entries" e ON e."templateId" = c."memberTemplateId" JOIN "permissions" p ON p."id" = e."permissionId" WHERE c."teamId" = $1 ORDER BY 1`, [team])).rows;
        const own = (await pg.query(
          `SELECT o."effect" || ' ' || p."action" || ':' || p."subject" AS k FROM "team_permission_overrides" o JOIN "permissions" p ON p."id" = o."permissionId" WHERE o."teamId" = $1 ORDER BY 1`, [team])).rows;
        out[slug] = { other: template.filter((r) => !['Petition', 'WardAssignment'].includes(r.subject)).map((r) => r.k).join(), petition: template.filter((r) => r.subject === 'Petition').map((r) => r.k).join(' '), ward: template.filter((r) => r.subject === 'WardAssignment').map((r) => r.k).join(' '), own: own.map((r) => r.k).join() };
      }
      return out;
    };
    const s0 = { names: await names(), users: await users(), configs: await configs(), rights: await rights() };

    let first = null;
    let firstPasswords = [];
    let cs1Locked = false;
    let insideRepo = null;

    await scenario('DVX-05-11', async (t) => {
      const n = toLink(linkDry(name).out);
      const before = await petitionsHash(pg);
      const r = linkReal(name, n);
      t.ok('step 1: link tool refused before the account tool, naming the missing template', r.code !== 0 && /mẫu/.test(lines(r.out, /^DỪNG/)[0] ?? '') && before === (await petitionsHash(pg)), verdict(r));
    });

    await scenario('DVX-05-13', async (t) => {
      await addUser(pg, 'stranger', [UNIT.d7], 'OFFICER', 'doi2.canbo2');
      const before = [await users(), await configs()];
      const out = folder();
      const r = accountTool(name, out);
      t.ok('foreign doi2.canbo2: stops naming it, nothing changed', r.code !== 0 && /doi2\.canbo2/.test(r.out) && before.join() === [await users(), await configs()].join() && fs.readdirSync(out).length === 0, verdict(r));
      await pg.query(`DELETE FROM "user_teams" WHERE "userId" = 'uatdv-u-stranger'`);
      await pg.query(`DELETE FROM "users" WHERE "id" = 'uatdv-u-stranger'`);
      await pg.query(`UPDATE "users" SET "isActive" = false WHERE "username" = 'cs1.canbo'`);
      cs1Locked = true;
      s0.names = await names();
      s0.configs = await configs();
      t.note('locked-account half is judged after the real run below');
    });

    await scenario('DVX-05-05', async (t) => {
      const dry = L.tool(ACCOUNT_TOOL, [], name);
      t.ok('dry run: reuse 34, create 34', /dùng lại 34, tạo mới 34, tổng 68/.test(dry.out), lines(dry.out, /^Tài khoản/)[0]);
      const inside = path.join(L.ROOT, 'tools/uat-don-vi');
      const state = [await users(), await configs()];
      const had = new Set(fs.readdirSync(inside));
      const r = accountTool(name, inside);
      // Only what the tool itself names: other files may appear in this folder meanwhile.
      const written = fs.readdirSync(inside).filter((f) => !had.has(f) && f.startsWith('tai-khoan'));
      for (const f of written) fs.rmSync(path.join(inside, f), { recursive: true, force: true });
      insideRepo = { code: r.code, written: written.length, unchanged: state.join() === [await users(), await configs()].join(), verdict: verdict(r) };
      const out = folder();
      first = { ...accountTool(name, out), folder: out };
      if (!t.ok('real run', first.code === 0, verdict(first))) return;
      firstPasswords = newPasswords(await sheetsOf(out));
      const q = await one(pg, `SELECT count(*)::int AS n FROM "users" WHERE "username" ~ '^(doi[2-6]|cs[12]|tct([1-9]|10))\\.(truong|canbo|canbo2|canbo3)$'`);
      t.ok('68 standard accounts', q.n === 68, q.n);
      const bad = [];
      for (const slug of SEVENTEEN) {
        const unit = slug.startsWith('doi') ? `Đội ${slug.slice(3)}` : slug.startsWith('cs') ? `Cơ sở ${slug.slice(2)}` : `Tổ công tác Số ${slug.slice(3)}`;
        const rows = (await pg.query(
          `SELECT u."username", trim(coalesce(u."lastName",'') || ' ' || coalesce(u."firstName",'')) AS full, ut."isLeader" FROM "users" u JOIN "user_teams" ut ON ut."userId" = u."id" AND ut."teamId" = $2 WHERE u."username" LIKE $1`, [`${slug}.%`, teamOf(slug)])).rows;
        const want = { truong: 'Trưởng', canbo: '1', canbo2: '2', canbo3: '3' };
        const ok = rows.length === 4 && rows.filter((r) => r.isLeader).length === 1 && rows.every((r) => r.username === 'cs1.canbo' || r.full === `Tổng hợp ${unit} (${want[r.username.split('.')[1]]})`);
        if (!ok) bad.push(slug);
      }
      t.note('cs1.canbo is locked by the set-up of DVX-05-13: listed, not renamed; its name is checked after unlocking, in DVX-05-10');
      t.ok('each unit: 4 accounts, 1 leader, names as BR-18 (no "(TT)")', bad.length === 0, bad.join() || 'all 17');
      const hashes = await hashOf(pg, 'SELECT "username", "passwordHash" FROM "users" ORDER BY "username"');
      const files = filesOf(out).join();
      const out2 = folder();
      const second = accountTool(name, out2);
      t.ok('second run: creates none, changes no password, keeps first files', second.code === 0 && !/tạo [1-9]/.test(second.out.match(/ĐÃ GHI.*/)?.[0] ?? '') && hashes === (await hashOf(pg, 'SELECT "username", "passwordHash" FROM "users" ORDER BY "username"')) && filesOf(out).join() === files, verdict(second));
    });

    await scenario('DVX-05-07', async (t) => {
      const sheets = await sheetsOf(first.folder);
      const overview = sheets.find((x) => x.name.startsWith('tai-khoan-17'));
      const units = sheets.filter((x) => x !== overview);
      const head = ['Đơn vị', 'Họ tên', 'Tên đăng nhập', 'Mật khẩu ban đầu', 'Địa chỉ truy cập', 'Ghi chú'].join('|');
      t.ok('18 files; 6 columns each', sheets.length === 18 && sheets.every((x) => x.rows[0].join('|') === head), sheets.length);
      t.ok('overview 68 rows', overview.rows.length === 69, overview.rows.length - 1);
      t.ok('17 unit files, 4 rows of their unit only', units.length === 17 && units.every((x) => x.rows.length === 5 && new Set(x.rows.slice(1).map((r) => r[0])).size === 1) && new Set(units.map((x) => x.rows[1][0])).size === 17);
      t.ok('folder inside the repository refused while there is work to do, database unchanged', insideRepo?.code !== 0 && insideRepo?.written === 0 && insideRepo?.unchanged, insideRepo ? `${insideRepo.verdict}, ${insideRepo.written} written` : 'not asked');
    });

    await scenario('DVX-05-08', async (t) => {
      const words = firstPasswords.map((x) => x.password);
      if (!t.ok('passwords issued', words.length > 0, words.length)) return;
      t.ok('none on the command screen', words.every((w) => !first.out.includes(w)));
      t.ok('none in any table', (await inDatabase(name, words)) === 0);
      const grep = spawnSync('git', ['grep', '--untracked', '-l', '-F', '-f', '-'], { cwd: L.ROOT, input: `${words.join('\n')}\n`, encoding: 'utf8' });
      t.ok('none in the repository tree', grep.status === 1, grep.status === 0 ? grep.stdout.slice(0, 200) : `git grep exit ${grep.status}`);
    });

    await scenario('DVX-05-12', async (t) => {
      const after = await rights();
      const carried = (await one(pg, `SELECT count(*)::int AS n FROM "team_permission_configs" c JOIN "permission_templates" p ON p."id" = c."memberTemplateId" WHERE p."code" = 'STARTER_PROCESSING_UNIT' AND c."teamId" = ANY($1)`, [SEVENTEEN.map(teamOf)])).n;
      t.ok('17/17 carry the new template', carried === 17, carried);
      const changed = SEVENTEEN.filter((u) => after[u].other !== s0.rights[u].other || after[u].own !== s0.rights[u].own);
      t.ok('nothing outside petitions and ward requests changed, overrides kept', changed.length === 0, changed.join() || 'identical');
      // The owner's request of 31/12/2026: the units enter ward requests too, their own only.
      const ward = SEVENTEEN.filter((u) => after[u].ward !== 'delete:WardAssignment@OWN edit:WardAssignment@OWN intake:WardAssignment@OWN read:WardAssignment@OWN write:WardAssignment@OWN');
      t.ok('ward requests: enter, own only', ward.length === 0, ward.length ? after[ward[0]].ward : '17/17');
      const want = 'delete:Petition@TEAM_CREATED edit:Petition@TEAM_CREATED read:Petition@TEAM_OWN reportResult:Petition@TEAM_OWN write:Petition@TEAM_CREATED';
      t.ok('petition part as BR-06/BR-27', after.tct7.petition === want, after.tct7.petition);
      const entry = await one(pg, `SELECT e."templateId" AS t, e."permissionId" AS p, e."reach"::text AS r FROM "permission_template_entries" e JOIN "permission_templates" x ON x."id" = e."templateId" JOIN "permissions" q ON q."id" = e."permissionId" WHERE x."code" = 'STARTER_PROCESSING_UNIT' AND q."subject" = 'Petition' AND q."action" = 'edit'`);
      const set = (r) => pg.query(`UPDATE "permission_template_entries" SET "reach" = $3 WHERE "templateId" = $1 AND "permissionId" = $2`, [entry.t, entry.p, r]);
      await set('TEAM_OWN');
      const before = await configs();
      const r = accountTool(name, folder());
      await set(entry.r);
      t.ok('template edited by hand: run stops, nothing assigned', r.code !== 0 && /mẫu/.test(r.out) && before === (await configs()), verdict(r));
    });

    await scenario('DVX-05-13', async (t) => {
      if (!cs1Locked) return t.notRun('set-up failed');
      t.ok('cs1.canbo still locked', (await one(pg, `SELECT "isActive" AS a FROM "users" WHERE "username" = 'cs1.canbo'`)).a === false);
      t.ok('listed by the tool', lines(first.out, /cs1\.canbo /).some((l) => /khoá/.test(l)));
      const row = (await sheetsOf(first.folder)).find((x) => x.name.startsWith('tai-khoan-17')).rows.find((r) => r[2] === 'cs1.canbo');
      t.ok('noted in the workbook, no password', !!row && !row[3] && /khoá/.test(row[5]), row?.[5]);
      return undefined;
    });

    await scenario('DVX-05-06', async (t) => {
      t.note('server side: login and forced change through the API (the browser screen is not judged)');
      server = await L.server(name);
      try {
        const http = L.client(server.base, { password: PASSWORD });
        const login = (username, password) => http.raw(null, 'POST', '/auth/login', { username, password });
        const body = (r) => r.body?.data ?? r.body ?? {};
        const wrong = [];
        for (const a of firstPasswords) {
          const r = await login(a.username, a.password);
          if (r.status >= 300 || !body(r).changePasswordToken) wrong.push(`${a.username}:${r.status}`);
        }
        t.ok(`all ${firstPasswords.length} rows with a password log in and must change it`, firstPasswords.length > 0 && wrong.length === 0, wrong.slice(0, 5).join() || 'all');
        t.ok('rows that keep their password carry none', (await sheetsOf(first.folder)).every((x) => x.rows.slice(1).every((r) => !/Giữ mật khẩu/.test(r[5]) || !r[3])));
        for (const prefix of ['doi', 'cs', 'tct']) {
          const a = firstPasswords.find((x) => x.username.startsWith(prefix));
          const token = body(await login(a.username, a.password)).changePasswordToken;
          const next = L.newPassword();
          const change = await http.raw(token, 'POST', '/auth/first-login-change-password', { newPassword: next });
          const fresh = await login(a.username, next);
          const old = await login(a.username, a.password);
          t.ok(`${a.username} changes, gets in, old password dead`, change.status < 300 && !!body(fresh).accessToken && old.status === 401, `${change.status}/${fresh.status}/${old.status}`);
        }
      } finally {
        server.stop();
        server = null;
      }
    });

    await scenario('DVX-05-10', async (t) => {
      const id = await batch(pg, 'UNIT_ACCOUNTS');
      const all = (await pg.query('SELECT "id" FROM "unit_tool_batches" WHERE "kind" = \'UNIT_ACCOUNTS\' AND "revertedAt" IS NULL ORDER BY "createdAt" DESC')).rows;
      let r = null;
      for (const b of all) r = undo(ACCOUNT_TOOL, name, b.id);
      t.ok('undo runs and warns about passwords', !!id && r.code === 0 && /mật khẩu/.test(r.out), verdict(r));
      const now = await names();
      const was = new Map(s0.names.map((u) => [u.username, JSON.stringify(u)]));
      const created = now.filter((u) => !was.has(u.username));
      t.ok('34 new accounts locked', created.length === 34 && created.every((u) => !u.isActive), `${created.length}, active ${created.filter((u) => u.isActive).length}`);
      const differ = now.filter((u) => was.has(u.username) && was.get(u.username) !== JSON.stringify(u));
      t.ok('names, flags as before', differ.length === 0, differ.slice(0, 5).map((u) => u.username).join() || 'identical');
      t.ok('permission templates as before', (await configs()) === s0.configs);
      await pg.query(`UPDATE "users" SET "isActive" = true WHERE "username" = 'cs1.canbo'`);
      const again = accountTool(name, folder());
      t.ok('set-up: account tool runs again for what follows', again.code === 0, verdict(again));
      const cs1 = (await one(pg, `SELECT trim(coalesce("lastName",'') || ' ' || coalesce("firstName",'')) AS n FROM "users" WHERE "username" = 'cs1.canbo'`)).n;
      t.ok('BR-18 name of cs1.canbo once unlocked', cs1 === 'Tổng hợp Cơ sở 1 (1)', cs1);
    });

    const unitSizes = () => hashOf(pg, 'SELECT "id", "processingTeamId" FROM "petitions" ORDER BY "id"');
    const variants = [['BCH Đội 4', UNIT.d4], ['Tổ Công tác số 5', UNIT.t5], ['Cơ sở 1 - PC02 Công an TP. HCM', UNIT.cs1], ['PC02 Cơ sở 2 (Vũng Tàu)', UNIT.cs2]];
    const vague = ['Đội 3, Thanh Tra PC02 (UATDV)', 'Lưu đơn (tổ 2 Đội 1)', 'Tổ hình sự khu vực 3'];
    const made = [];
    for (const [text] of [...variants, ...vague.map((v) => [v])]) made.push(await addPetition(pg, { enteredById: ql, crimeChinhId, donViGiaiQuyet: text }));
    // For DVX-05-09: already linked, so the link tool leaves it alone and the undo comparison is not disturbed.
    const mine = await addPetition(pg, { enteredById: ql, crimeChinhId, processingTeamId: UNIT.t10, assignedTeamId: UNIT.t10, donViGiaiQuyet: 'Tổ công tác Số 10' });

    await scenario('DVX-05-01', async (t) => {
      const before = await petitionsHash(pg);
      const r = linkDry(name);
      t.ok('dry run', r.code === 0 && toLink(r.out) > 0, `exit ${r.code}, to link ${toLink(r.out)}`);
      t.ok('per-unit counts with seen before → after', lines(r.out, /đơn vị thấy: \d+ → \d+/).length > 0, lines(r.out, /đơn vị thấy:/).length);
      const sample = r.out.split('── Mẫu')[1]?.split('──')[0].split('\n').filter((l) => /→/.test(l)).length;
      t.ok('20 sample rows', sample === 20, sample);
      t.ok('list of names not recognised', /KHÔNG xác định được/.test(r.out));
      const people = lines(r.out, /\d+\s*(người|tài khoản)/i);
      t.ok('number of people affected printed (AC-36 "ảnh hưởng theo nhóm người")', people.length > 0, `${people.length} lines with a count of people`);
      t.ok('nothing changed', before === (await petitionsHash(pg)));
    });

    let linked = 0;
    let beforeLink = null;
    await scenario('DVX-05-02', async (t) => {
      linked = toLink(linkDry(name).out);
      beforeLink = await unitSizes();
      const wrong = linkReal(name, linked + 1);
      t.ok('wrong confirm number refused, nothing written', wrong.code !== 0 && beforeLink === (await unitSizes()), verdict(wrong));
      const real = linkReal(name, linked);
      t.ok('real run: batch id, as many rows as the dry run', real.code === 0 && new RegExp(`ĐÃ NỐI ${linked} đơn`).test(real.out) && !!(await batch(pg, 'PROCESSING_UNIT_LINK')), verdict(real));
      const unit = async (p) => (await one(pg, 'SELECT "processingTeamId" AS t FROM "petitions" WHERE "id" = $1', [p.id])).t;
      for (const [i, [text, team]] of variants.entries()) t.ok(`"${text}" linked`, (await unit(made[i])) === team, await unit(made[i]));
      const dry = linkDry(name);
      for (const [i, text] of vague.entries()) t.ok(`"${text}" not linked, listed`, (await unit(made[4 + i])) === null && real.out.includes(text), await unit(made[4 + i]));
      t.ok('run again: 0 rows', toLink(dry.out) === 0, toLink(dry.out));
      const audit = (await one(pg, 'SELECT count(*)::int AS n FROM "audit_logs" WHERE "subjectId" = $1', [await batch(pg, 'PROCESSING_UNIT_LINK')])).n;
      t.ok('one audit row for the batch (AC-52)', audit === 1, audit);
    });

    await scenario('DVX-05-09', async (t) => {
      t.note('server side; run after both tools');
      await pg.query(`UPDATE "users" SET "passwordHash" = $1, "mustChangePassword" = false, "twoFaSetupRequired" = false, "isActive" = true WHERE "username" IN ('doi4', 'doi5', 'tct10.canbo')`, [await bcrypt.hash(PASSWORD, 10)]);
      const flags = (await one(pg, `SELECT count(*)::int AS n FROM "users" u JOIN "user_teams" ut ON ut."userId" = u."id" JOIN "roles" r ON r."id" = u."roleId" WHERE u."canDispatch" AND r."name" <> 'ADMIN' AND ut."teamId" = ANY($1)`, [SEVENTEEN.map(teamOf)])).n;
      t.ok('no dispatcher flag left in the 17 units', flags === 0, flags);
      const mutes = (await one(pg, `SELECT count(*)::int AS n FROM "team_permission_overrides" WHERE "teamId" = $1 AND "effect" = 'MUTE'`, [UNIT.t10])).n;
      t.ok('Tổ 10 keeps its own locks', mutes === 3, mutes);
      server = await L.server(name);
      try {
        const api = L.client(server.base, { password: PASSWORD });
        const login = async (username) => (await api.raw(null, 'POST', '/auth/login', { username, password: PASSWORD })).body;
        for (const account of ['doi4', 'doi5']) {
          const body = await login(account);
          const token = body?.data?.accessToken ?? body?.accessToken;
          const res = await api.raw(token, 'GET', `/petitions?${WIDE}&limit=1`);
          const team = account === 'doi4' ? UNIT.d4 : UNIT.d5;
          const q = await one(pg, `SELECT count(*)::int AS n FROM "petitions" WHERE "deletedAt" IS NULL AND ($1 IN (coalesce("assignedTeamId",''), coalesce("processingTeamId",''), coalesce("createdTeamId",'')) OR "enteredById" = (SELECT "id" FROM "users" WHERE "username" = $2))`, [team, account]);
          const total = res.body?.total ?? res.body?.data?.total ?? res.body?.meta?.total;
          t.ok(`${account} sees only its unit's petitions`, total === q.n, `${total}/${q.n}`);
        }
        const token = (await login('tct10.canbo'));
        const tk = token?.data?.accessToken ?? token?.accessToken;
        const open = await api.raw(tk, 'GET', `/petitions/${mine.id}`);
        const rep = await api.raw(tk, 'POST', `/petitions/${mine.id}/results`, { content: 'Tổ 10 báo cáo' });
        t.ok('t10a opens and reports', open.status === 200 && rep.status === 201, `${open.status}/${brief(rep)}`);
        const add = await api.raw(tk, 'POST', '/petitions', { receivedDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10), senderName: `T10 UATDV ${RUN}`, crimeChinhId });
        t.ok('t10a create 403', add.status === 403, brief(add));
      } finally {
        server.stop();
        server = null;
      }
    });

    await scenario('DVX-05-03', async (t) => {
      const hand = made[0];
      await pg.query('UPDATE "petitions" SET "processingTeamId" = $2 WHERE "id" = $1', [hand.id, UNIT.t8]);
      const id = await batch(pg, 'PROCESSING_UNIT_LINK');
      const r = undo(LINK_TOOL, name, id);
      const now = (await one(pg, 'SELECT "processingTeamId" AS t FROM "petitions" WHERE "id" = $1', [hand.id])).t;
      t.ok('undo: the hand-changed petition skipped and named', r.code === 0 && now === UNIT.t8 && r.out.includes(hand.stt), verdict(r).replace(/\d{4}-\d+/g, '<stt>'));
      await pg.query('UPDATE "petitions" SET "processingTeamId" = NULL WHERE "id" = $1', [hand.id]);
      t.ok('every other petition back to its value', beforeLink === (await unitSizes()));
      const after = await unitSizes();
      const twice = undo(LINK_TOOL, name, id);
      t.ok('second undo says it was undone, changes nothing', /đã hoàn tác/.test(twice.out) && after === (await unitSizes()), verdict(twice));
    });

    await scenario('DVX-05-11', async (t) => {
      const link = linkReal(name, toLink(linkDry(name).out));
      t.ok('after the account tool the link tool runs', link.code === 0, verdict(link));
      const before = await users();
      const r = undo(ACCOUNT_TOOL, name, await batch(pg, 'UNIT_ACCOUNTS'));
      t.ok('account undo refused while the link batch is in effect', r.code !== 0 && /nạp đơn vị/.test(r.out) && before === (await users()), verdict(r));
    });
  } finally {
    server?.stop();
    for (const f of folders) fs.rmSync(f, { recursive: true, force: true });
    await drop(name, pg);
  }
}

// ── DVX-08-04: the same queries, before and after the change ──────────────────────────────────────────────────
async function listsPart() {
  const name = 'pc02_uat_dvx_cli_lists';
  const pg = await copy(name);
  let server = null;
  try {
    const m = migrate(name);
    if (m.code !== 0) throw new Error(`migrate: ${m.out.slice(-400)}`);
    await addUser(pg, 'ql', [], 'ADMIN');
    const tag = (k, v) => `tk=${encodeURIComponent(`${k}~${v}`)}`;
    const queries = [
      '', 'page=5', ...['stt', 'receivedDate', 'senderName', 'status', 'deadline', 'createdAt', 'ngayDeXuat'].flatMap((c) => [`sortBy=${c}&sortOrder=asc`]), 'sortBy=updatedAt&sortOrder=desc',
      tag('nguoiGui', 'nguyen'), tag('tomTat', 'danh bac'), tag('donViGiaiQuyet', 'doi 4'), tag('ketQuaXuLyKhac', 'chuyen'), tag('nguonDon', 'cong an'), tag('trangThai', 'DANG_XU_LY'), tag('ngayTiepNhan', '2026'), tag('*', 'phuong'), tag('diaChi', 'quan 1'), tag('doiTuong', 'van'),
    ].slice(0, 20).map((q) => `${q}${q.includes('page=') ? '' : '&page=1'}`);
    const take = async (starter) => {
      server = await starter(name);
      try {
        const api = L.client(server.base, { password: PASSWORD });
        const out = [];
        for (const q of queries) {
          const res = await api.call('ql', 'GET', `/petitions?${WIDE}&limit=50&${q.replace('page=5', 'offset=200').replace('&page=1', '')}`);
          out.push({ status: res.status, total: res.body?.total ?? res.body?.data?.total ?? res.body?.meta?.total, ids: createHash('sha256').update(rowsOf(res.body).map((r) => r.id).join()).digest('hex') });
        }
        const stats = d(await api.call('ql', 'GET', `/petitions/stats?${WIDE}`));
        const file = await api.bytes('ql', 'GET', `/petitions/export/danh-sach?${WIDE}&${tag('nguoiGui', 'nguyen')}&sortBy=stt&sortOrder=asc`);
        const cells = file.status === 200 ? await L.sheet(file.buf) : [];
        return { out, stats, file: file.status, cells };
      } finally {
        server.stop();
        server = null;
      }
    };
    await scenario('DVX-08-04', async (t) => {
      const a = await take(L.baseServer);
      const b = await take(L.server);
      const failed = a.out.map((x, i) => (x.status === 200 && b.out[i].status === 200 ? null : `q${i + 1}:${x.status}/${b.out[i].status}`)).filter(Boolean);
      t.ok(`${queries.length} queries answer 200 in both`, failed.length === 0, failed.join() || 'all');
      const differ = a.out.map((x, i) => (x.total === b.out[i].total && x.ids === b.out[i].ids ? null : `${decodeURIComponent(queries[i])}(${x.total}/${b.out[i].total})`)).filter(Boolean);
      t.ok('same ids, order and total', differ.length === 0, differ.join(' ') || 'identical');
      t.ok('same cards', JSON.stringify(a.stats) === JSON.stringify(b.stats), 'compared whole');
      // Old columns of the workbook: every column of the old file, by its title, cell by cell.
      const table = (x) => {
        const h = x.cells.findIndex((r) => r.includes('Kết quả xử lý, giải quyết khác'));
        const rows = x.cells.slice(h + 1);
        const footer = rows.findIndex((r) => String(r[0]).startsWith('Hồ Chí Minh, ngày'));
        return { head: x.cells[h] ?? [], rows: footer < 0 ? rows : rows.slice(0, footer) };
      };
      const [x, y] = [table(a), table(b)];
      // Since the trial findings a date is written 02/08/2026 where the base wrote 2/8/2026: the same day, so equal.
      const padded = (v) => String(v ?? '').replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{1,4})\b/g, (_, dd, mm, yy) => `${dd.padStart(2, '0')}/${mm.padStart(2, '0')}/${yy}`);
      const same = (p, q) => String(p ?? '') === String(q ?? '') || padded(p) === String(q ?? '');
      const bad = x.head.filter((title, i) => {
        const j = y.head.indexOf(title);
        return j < 0 || x.rows.length !== y.rows.length || x.rows.some((r, k) => !same(r[i], y.rows[k]?.[j]));
      });
      // A difference is described without its content: how many rows, and what kind.
      const shape = bad.map((title) => {
        const i = x.head.indexOf(title);
        const j = y.head.indexOf(title);
        const rows = x.rows.map((r, k) => [String(r[i] ?? ''), String(y.rows[k]?.[j] ?? '')]).filter(([p, q]) => !same(p, q));
        const trimmed = rows.filter(([p, q]) => p.replace(/\s+/g, '') === q.replace(/\s+/g, '')).length;
        const objects = rows.filter(([p, q]) => p === '[object Object]' || q === '[object Object]').length;
        // Codes of the first differing character on each side, never the text.
        const codes = [...new Set(rows.map(([p, q]) => {
          const at = [...padded(p)].findIndex((c, n) => c !== q[n]);
          return `${padded(p).charCodeAt(at)}>${q.charCodeAt(at)}`;
        }))].slice(0, 6).join(',');
        return `${title}: codes ${codes}; ${rows.length} rows, ${trimmed} by white space only, ${objects} rich-text cells, lengths ${rows.slice(0, 5).map(([p, q]) => `${p.length}/${q.length}`).join(' ')}`;
      });
      if (shape.length) t.note(shape.join('; '));
      t.ok('workbook: old columns identical', a.file === 200 && b.file === 200 && x.head.length > 0 && bad.length === 0, `${x.rows.length}/${y.rows.length} rows, ${x.head.length} columns${bad.length ? `, differ: ${bad.join(';').slice(0, 120)}` : ''}`);
      t.note(`base commit from source, ADMIN, on one database copy`);
    });
  } finally {
    server?.stop();
    await drop(name, pg);
  }
}

(async () => {
  const parts = { migration: migrationPart, tools: toolsPart, lists: listsPart };
  const asked = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(parts);
  const t0 = Date.now();
  for (const part of asked) {
    if (!parts[part]) L.refuse(`no part ${part}`);
    try {
      await parts[part]();
    } catch (err) {
      L.results.push({ id: `DVX-cli-${part}`, status: 'FAIL', seen: err.message, checks: [] });
      console.log(`DVX-cli-${part} FAIL  ${String(err.stack ?? err).split('\n').slice(0, 3).join(' | ')}`);
    }
    console.log(`part ${part} done at ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  process.exit(L.finish('cli'));
})();
