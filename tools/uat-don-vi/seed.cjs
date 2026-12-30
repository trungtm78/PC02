/**
 * Prepares pc02_uat_dvx_run (a migrated copy of production): the accounts of uat/approved/_bo-du-lieu-mau.md, the
 * permissions an administrator would set up for them, and one set of D-* petitions and W-* ward requests.
 * Idempotent; what it creates is tagged UATDV.
 *
 *   node tools/uat-don-vi/seed.cjs            seed-quyen, accounts, account tool, passwords, overrides, fixtures
 *   node tools/uat-don-vi/seed.cjs --link     also the tool that links the old petitions to their units (perf set-up)
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const { wardKit } = require('./ward.cjs');

const bcrypt = L.fromBackend('bcrypt');
const outside = path.join(L.TMP, 'accounts-run');

async function ownAccounts(pg, hash) {
  const role = async (n) => (await pg.query('SELECT "id" FROM "roles" WHERE "name" = $1', [n])).rows[0].id;
  const roles = { ADMIN: await role('ADMIN'), OFFICER: await role('OFFICER') };
  // The two wards, always the same: the first two active ward units.
  const wards = (await pg.query('SELECT "id" FROM "teams" WHERE "wardId" IS NOT NULL AND "isActive" ORDER BY "id" LIMIT 2')).rows.map((r) => r.id);
  const teams = {};
  for (const [label, [roleName, teamRef, dispatch]] of Object.entries(L.OWN_ACCOUNTS)) {
    const id = `uatdv-u-${label}`;
    const teamId = teamRef?.startsWith('ward:') ? wards[Number(teamRef.slice(5))] : teamRef;
    await pg.query(
      `INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","mustChangePassword","twoFaSetupRequired","canDispatch","firstName","lastName","updatedAt")
       VALUES ($1,$2,$3,$4,$5,true,false,false,$6,$7,'UATDV',now())
       ON CONFLICT ("id") DO UPDATE SET "passwordHash"=EXCLUDED."passwordHash","isActive"=true,"mustChangePassword"=false,"canDispatch"=EXCLUDED."canDispatch"`,
      [id, L.username(label), `${L.username(label)}@uat.local`, hash, roles[roleName], !!dispatch, label],
    );
    if (teamId) await pg.query('INSERT INTO "user_teams" ("userId","teamId") VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, teamId]);
    teams[label] = teamId ?? null;
  }
  return { teams, wards };
}

(async () => {
  const db = L.database(L.RUN_DB);
  const t0 = Date.now();
  const say = (text) => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(3)} s] ${text}`);
  const q = L.tool('prisma/seed-quyen.ts', [], L.RUN_DB);
  if (q.code !== 0) throw new Error(`seed-quyen: ${q.out.slice(-600)}`);
  say(q.out.trim().split('\n').pop());

  const password = fs.existsSync(L.STATE) ? (L.readState().password ?? L.newPassword()) : L.newPassword();
  const hash = await bcrypt.hash(password, 10);
  const pg = await L.connect(db.url);
  let server = null;
  try {
    const { teams } = await ownAccounts(pg, hash);
    say(`${Object.keys(L.OWN_ACCOUNTS).length} accounts of this UAT ready`);

    const done = (await pg.query(`SELECT count(*)::int AS n FROM "unit_tool_batches" WHERE "kind" = 'UNIT_ACCOUNTS' AND "revertedAt" IS NULL`)).rows[0].n;
    if (!done) {
      fs.rmSync(outside, { recursive: true, force: true });
      fs.mkdirSync(outside, { recursive: true });
      const run = L.tool('src/authz/cli/cap-tai-khoan-don-vi.ts', ['--that', '--nguoi-thuc-hien', L.username('ql'), '--ra', outside, '--dia-chi', 'http://127.0.0.1'], L.RUN_DB);
      // The workbooks hold passwords nobody needs here: the passwords below replace them.
      fs.rmSync(outside, { recursive: true, force: true });
      if (run.code !== 0) throw new Error(`account tool: ${run.out.split('\n').filter((l) => /DỪNG|Error|ĐÃ/.test(l)).join(' ').slice(0, 600)}`);
      say(run.out.split('\n').find((l) => l.startsWith('ĐÃ GHI'))?.replace(/Mã lô.*/, '') ?? 'account tool ran');
    } else say('account tool already ran');

    const names = Object.keys(L.UNIT_ACCOUNTS).map(L.username);
    const set = await pg.query(
      `UPDATE "users" SET "passwordHash" = $1, "mustChangePassword" = false, "twoFaSetupRequired" = false, "isActive" = true WHERE "username" = ANY($2)`,
      [hash, names],
    );
    if (set.rowCount !== names.length) throw new Error(`only ${set.rowCount}/${names.length} unit accounts exist`);
    const crimeId = (await pg.query('SELECT "id" FROM "crimes" ORDER BY "code" LIMIT 1')).rows[0].id;
    L.writeState({ password, crimeId, teams });
    say(`passwords set for ${set.rowCount} unit accounts`);

    server = await L.server();
    say('backend up');
    const api = L.client(server.base);
    const mode = L.d(await api.call('ql', 'GET', '/authz/mode'));
    if (mode?.mode !== 'ENFORCE') throw new Error(`the run database is not in ENFORCE: ${mode?.mode}`);
    let okCount = 0;
    for (const label of Object.keys(L.OVERRIDES)) okCount += (await L.overrides(api, label)) ? 1 : 0;
    say(`mode ENFORCE; personal overrides ${okCount}/${Object.keys(L.OVERRIDES).length}`);
    await L.sleep(2000);

    const fixtures = L.readState().fixtures;
    const alive = fixtures && (await pg.query('SELECT count(*)::int AS n FROM "petitions" WHERE "id" = $1', [fixtures['D-T7']?.id])).rows[0].n === 1;
    if (!alive) {
      const s = L.sample(api, pg);
      const out = {};
      out['D-T7'] = await s.given('D-T7', 'Tổ công tác Số 7');
      out['D-T7-3'] = await s.reported('D-T7-3', 3);
      out['D-T7-200'] = await s.reported('D-T7-200', 200);
      out['D-T8'] = await s.given('D-T8', 'Tổ công tác Số 8');
      out['D-7TAO'] = await s.make('D-7TAO', 't7a');
      out['D-4TAO'] = await s.given('D-4TAO', 'Đội 4', 'd4t');
      out['D-G4'] = await s.given('D-G4', 'Đội 4');
      say(`D-* petitions of run ${s.run} created (D-T7-200 with 200 reports)`);
      L.writeState({ fixtures: out, fixtureRun: s.run });
    } else say('D-* petitions already there');

    if (!L.readState().wards) {
      try {
        const kit = await wardKit(api, pg, L.readState().fixtureRun);
        const wards = {};
        for (const [label, state] of [['W-NHAP', 'DRAFT'], ['W-TRINH', 'SUBMITTED'], ['W-TRA', 'RETURNED'], ['W-DUYET', 'APPROVED']]) wards[label] = await kit.make(label, state);
        L.writeState({ wards });
        say('W-* ward requests created (4 states)');
      } catch (err) {
        say(`ward fixtures not created: ${err.message}`);
        process.exitCode = 1;
      }
    }

    if (process.argv.includes('--link')) {
      const dry = L.tool('src/petitions/cli/nap-don-vi-xu-ly-don-thu.ts', [], L.RUN_DB);
      const total = /SẼ NỐI: (\d+)/.exec(dry.out)?.[1];
      const real = L.tool('src/petitions/cli/nap-don-vi-xu-ly-don-thu.ts', ['--that', '--xac-nhan', total, '--nguoi-thuc-hien', L.username('ql')], L.RUN_DB);
      say(`link tool: exit ${real.code}, to link ${total}: ${real.out.split('\n').find((l) => /^(ĐÃ NỐI|DỪNG|Không có)/.test(l))?.replace(/Mã lô.*/, '') ?? '?'}`);
      if (real.code !== 0) process.exitCode = 1;
    }
  } finally {
    server?.stop();
    await pg.end();
  }
})().catch((err) => {
  console.error(`SEED STOPPED: ${String(err?.message ?? err)}`);
  process.exit(1);
});
