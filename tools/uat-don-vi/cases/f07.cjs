/** DVX-07-01, audit: one row per operation, no result text, phone or password. Oracle: SPEC BR-23, AC-52. */
const { wardKit } = require('../ward.cjs');

module.exports = async ({ L, api, pg, s }) => {
  const { scenario, brief } = L;

  await scenario('DVX-07-01', async (t) => {
    const kit = await wardKit(api, pg, s.run);
    const p = await s.given('D-T7', 'Tổ công tác Số 7');
    const q = await s.reported('D-T7-3', 3);
    const ward = await kit.make('W-07', 'APPROVED');
    const users = (await pg.query(`SELECT "username", "id" FROM "users" WHERE "username" IN ('tct7.canbo', 'uatdv.d1b', 'uatdv.ql', 'uatdv.ph')`)).rows;
    const uid = Object.fromEntries(users.map((u) => [u.username, u.id]));
    // The database stamps these rows in its own time zone, so "new" is judged by id, not by time.
    const rowsOf = async (subjectId) => (await pg.query('SELECT "id", "action", "userId", "createdAt", "metadata" FROM "audit_logs" WHERE "subjectId" = $1', [subjectId])).rows;
    const marker = `KQBIMAT${s.run}`;
    const phone = `0987${String(parseInt(s.run.slice(0, 6), 16)).padStart(8, '0').slice(-6)}`;
    const step = async (name, subjectId, actor, call, want) => {
      const seen = new Set((await rowsOf(subjectId)).map((r) => r.id));
      const res = await call();
      await L.sleep(400);
      const rows = (await rowsOf(subjectId)).filter((r) => !seen.has(r.id));
      const count = rows.reduce((n, r) => ({ ...n, [r.action]: (n[r.action] ?? 0) + 1 }), {});
      const right = Object.entries(want).every(([action, n]) => (count[action] ?? 0) === n);
      const mine = rows.every((r) => r.userId === uid[actor] && r.createdAt);
      t.ok(name, res.status < 300 && right && mine, `${brief(res)} ${JSON.stringify(count)}${mine ? '' : ' wrong actor'}`);
      return rows;
    };
    await step('report result', p.id, 'tct7.canbo', () => s.report(p, 't7a', marker), { PETITION_RESULT_ADDED: 1 });
    await step('result changed in form: 1 edit + 1 result', q.id, 'uatdv.d1b', () => s.edit(q, 'd1b', { ketQuaXuLyKhac: `${marker} form` }), { PETITION_UPDATED: 1, PETITION_RESULT_ADDED: 1 });
    await step('note only: 1 edit, 0 result', q.id, 'uatdv.d1b', () => s.edit(q, 'd1b', { notes: 'ghi chú UATDV' }), { PETITION_UPDATED: 1, PETITION_RESULT_ADDED: 0 });
    const moved = await step('unit change', p.id, 'uatdv.d1b', () => s.edit(p, 'd1b', { donViGiaiQuyet: 'Tổ công tác Số 8' }), { PETITION_PROCESSING_UNIT_CHANGED: 1 });
    const meta = moved.find((r) => r.action === 'PETITION_PROCESSING_UNIT_CHANGED')?.metadata ?? {};
    t.ok('unit change names old and new', meta.fromTeamId === L.UNIT.t7 && meta.toTeamId === L.UNIT.t8, `${meta.fromTeamId} -> ${meta.toTeamId}`);

    const cp = 'uatdv-u-cp';
    const current = L.d(await api.call('ql', 'GET', `/admin/users/${cp}/data-access`));
    if (current?.version === undefined) t.ok('data access API answers', false, 'no version');
    else {
      const rows = await step('save data access', cp, 'uatdv.ql', () => api.call('ql', 'PUT', `/admin/users/${cp}/data-access`, { version: current.version, view: [L.UNIT.d4], update: [] }), {});
      t.ok('data access: exactly 1 audit row', rows.length === 1, rows.map((r) => r.action).join() || 'none');
      const after = L.d(await api.call('ql', 'GET', `/admin/users/${cp}/data-access`));
      await api.call('ql', 'PUT', `/admin/users/${cp}/data-access`, { version: after.version, view: [], update: [] });
    }
    await step('ward contacts', ward.id, 'uatdv.ph', () => kit.stamped('ph', 'PATCH', ward.id, '/contacts', { wardOfficerPhone: phone }), { WARD_CONTACTS_UPDATED: 1 });

    const batches = (await pg.query(`SELECT b."kind", b."id", (SELECT count(*)::int FROM "audit_logs" a WHERE a."subjectId" = b."id") AS n FROM "unit_tool_batches" b`)).rows;
    t.ok('each tool batch of this database has 1 audit row', batches.length > 0 && batches.every((b) => b.n === 1), batches.map((b) => `${b.kind}:${b.n}`).join() || 'no batch');

    const password = L.readState().password;
    const leaks = (await pg.query(
      `SELECT count(*) FILTER (WHERE strpos("metadata"::text, $2) > 0)::int AS result, count(*) FILTER (WHERE strpos("metadata"::text, $3) > 0)::int AS phone, count(*) FILTER (WHERE strpos("metadata"::text, $4) > 0)::int AS password
       FROM "audit_logs" WHERE $1::text IS NOT NULL`, [s.run, marker, phone, password],
    )).rows[0];
    t.ok('audit holds no result text, phone or password', leaks.result === 0 && leaks.phone === 0 && leaks.password === 0, JSON.stringify(leaks));
  });
};
