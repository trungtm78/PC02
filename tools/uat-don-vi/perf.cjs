/**
 * DVX-07-02 and DVX-02-11: p95 with 10 unit accounts at once on the 51,000-petition copy.
 *
 *   node tools/uat-don-vi/seed.cjs --link      once (both tools run)
 *   node tools/uat-don-vi/perf.cjs
 */
const L = require('./lib.cjs');

const bcrypt = L.fromBackend('bcrypt');
const CALLS = 100;

/** `CALLS` calls, 10 at a time (one per account); returns { p95, errors }. */
async function load(users, call) {
  const times = [];
  let errors = 0;
  let next = 0;
  await Promise.all(users.map(async (u) => {
    while (next < CALLS) {
      const i = next++;
      const t0 = performance.now();
      const res = await call(u, i);
      times.push(performance.now() - t0);
      if (res.status >= 300) errors += 1;
    }
  }));
  times.sort((a, b) => a - b);
  return { p95: Math.round(times[Math.ceil(times.length * 0.95) - 1]), median: Math.round(times[times.length >> 1]), errors };
}

(async () => {
  const state = L.readState();
  const db = L.database(L.RUN_DB);
  const pg = await L.connect(db.url);
  const server = await L.server();
  let code = 1;
  try {
    const linked = (await pg.query(`SELECT count(*)::int AS n FROM "unit_tool_batches" WHERE "kind" = 'PROCESSING_UNIT_LINK' AND "revertedAt" IS NULL`)).rows[0].n;
    const names = Array.from({ length: 10 }, (_, i) => `tct${i + 1}.canbo`);
    await pg.query(`UPDATE "users" SET "passwordHash" = $1, "mustChangePassword" = false, "twoFaSetupRequired" = false, "isActive" = true WHERE "username" = ANY($2)`, [await bcrypt.hash(state.password, 10), names]);
    const api = L.client(server.base);
    const users = [];
    for (const [i, username] of names.entries()) {
      const res = await api.login(username, state.password);
      if (!res.token) throw new Error(`no login for ${username} (${res.status})`);
      users.push({ token: res.token, unit: `Tổ công tác Số ${i + 1}` });
    }
    const s = L.sample(api, pg);
    for (const u of users) u.petition = await s.given('D-PERF', u.unit);
    const http = (u, method, url, body) => api.raw(u.token, method, url, body);
    for (const u of users) await http(u, 'GET', '/petitions?limit=50');

    await L.scenario('DVX-07-02', async (t) => {
      t.ok('after both tools (seed --link)', linked > 0, linked);
      for (const [name, budget, call] of [
        ['list', 1500, (u) => http(u, 'GET', '/petitions?limit=50')],
        ['stats', 2000, (u) => http(u, 'GET', '/petitions/stats')],
        ['save result', 500, (u, i) => http(u, 'POST', `/petitions/${u.petition.id}/results`, { content: `Đo tốc độ ${i} UATDV ${s.run}` })],
      ]) {
        const r = await load(users, call);
        t.ok(`${name} p95 <= ${budget} ms, no error`, r.p95 <= budget && r.errors === 0, `p95 ${r.p95} ms, median ${r.median}, errors ${r.errors}`);
      }
    });

    await L.scenario('DVX-02-11', async (t) => {
      const pw = await api.login(L.username('t7a'), state.password);
      const p = state.fixtures['D-T7-200'];
      const r = await load(Array(10).fill({ token: pw.token }), (u) => http(u, 'GET', `/petitions/${p.id}/results?limit=20`));
      t.ok('first page of 200 entries p95 <= 1000 ms (10 at once)', r.p95 <= 1000 && r.errors === 0, `p95 ${r.p95} ms, errors ${r.errors}`);
    });
    await L.scenario('PERF-BULK-DELETE-100', async (t) => {
      const ids = [];
      for (let i = 0; i < 10; i += 1) ids.push(...(await Promise.all(Array.from({ length: 10 }, () => s.make('D-BULK', 'ql')))).map((p) => p.id));
      const t0 = performance.now();
      const res = await api.call('ql', 'POST', '/petitions/bulk-delete', { ids, reason: `UATDV đo xoá 100 đơn ${s.run}` });
      const ms = Math.round(performance.now() - t0);
      t.ok('one call, within the 60 s limit of the server', res.status === 200 && ms < 60000, `${L.brief(res)} in ${ms} ms`);
      const gone = (await pg.query('SELECT count(*)::int AS n FROM "petitions" WHERE "id" = ANY($1) AND "deletedAt" IS NOT NULL', [ids])).rows[0].n;
      t.ok('all 100 soft deleted', gone === 100, gone);
      const lines = (await pg.query(`SELECT "bulkOperationId" AS op, "action", count(*)::int AS n, count(DISTINCT "subjectId")::int AS subjects FROM "audit_logs" WHERE "subjectId" = ANY($1) AND "action" = 'PETITION_DELETED' GROUP BY 1, 2`, [ids])).rows;
      t.ok('100 audit lines, 100 petitions, one bulk operation', lines.length === 1 && !!lines[0].op && lines[0].n === 100 && lines[0].subjects === 100, lines.map((l) => `${l.action} x${l.n} op=${l.op ? 'one' : 'none'}`).join());
      const op = (await pg.query('SELECT "status"::text AS status, "action" FROM "bulk_operations" WHERE "id" = $1', [lines[0]?.op])).rows[0];
      t.ok('operation completed', op?.status === 'COMPLETED', `${op?.action} ${op?.status}`);
    });
    code = L.finish('perf');
  } finally {
    await pg.end();
    server.stop();
  }
  process.exit(code);
})().catch((err) => {
  console.error(`STOPPED: ${String(err?.message ?? err)}`);
  process.exit(1);
});
