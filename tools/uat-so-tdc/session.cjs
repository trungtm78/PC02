/**
 * What workflow.cjs and browser.cjs share: the accounts signed in, the permissions set to ENFORCE, the sample data
 * put back before each scenario, and the check that the server's clock is the standard date of the sample set
 * (11/12/2026 09:00 Viet Nam). Without that clock a scenario that depends on the day is NOT RUN, never passed.
 */
const L = require('./lib.cjs');
const S = require('./sample.cjs');

const STANDARD_DAY = '2026-12-11';
/** How long the server may keep the memberships it read before (permission snapshot, feature switches). */
const SETTLE_MS = Number(process.env.UAT_SETTLE_MS || 2500);

async function open(base) {
  const db = L.database();
  const accounts = L.readAccounts(db.name);
  const pg = await L.connect(db.url);
  const client = L.api(base);
  await S.loadSample(pg);
  const who = {};
  for (const label of Object.keys(L.PEOPLE)) {
    who[label] = await client.login(L.username(label), accounts.password);
    if (!who[label].token) throw new Error(`${label} cannot sign in (HTTP ${who[label].status}); is the backend on ${db.name}?`);
  }
  const tk = Object.fromEntries(Object.entries(who).map(([k, v]) => [k, v.token]));
  const now = L.serverNow(tk.qt);
  const clockOk = !!now && L.vnDay(now) === STANDARD_DAY;
  console.log(`server clock ${now ? new Date(now).toISOString() : 'unknown'} (standard date ${STANDARD_DAY}: ${clockOk ? 'yes' : 'NO'})`);
  const authz = await L.ensureAuthz(client, tk.qt, tk.qt2);
  console.log(authz ? `permissions: ${authz}` : 'permissions: ENFORCE with the register starter templates');
  const only = (process.env.UAT_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);

  const call = (label, method, url, body) => client.call(tk[label], method, url, body);
  /** Runs one scenario on fresh sample data. `clock: true` marks a scenario that needs the standard date. */
  async function scenario(id, title, options, body) {
    const [opts, fn] = typeof options === 'function' ? [{}, options] : [options, body];
    if (only.length && !only.includes(id)) return;
    await L.scenario(id, title, async (s) => {
      if (authz) return s.notRun('permissions by team', authz);
      if (opts.clock && !clockOk) return s.notRun('server clock', `the scenario needs the server on ${STANDARD_DAY}; start it with run.cjs`);
      await S.loadSample(pg);
      await L.sleep(SETTLE_MS);
      return fn(s);
    });
  }

  // ── reads of what was stored ────────────────────────────────────────────────────────────────────────────────
  const one = async (sql, params) => (await pg.query(sql, params)).rows[0] ?? null;
  const many = async (sql, params) => (await pg.query(sql, params)).rows;
  const db$ = {
    one,
    many,
    incident: (code) => one(`SELECT *, "status"::text AS status FROM "incidents" WHERE "code" = $1`, [code]),
    /** Status history of an incident, oldest first, with the instant in milliseconds. */
    history: (code) =>
      many(
        `SELECT h."fromStatus"::text AS "from", h."toStatus"::text AS "to", round(extract(epoch FROM h."createdAt") * 1000)::bigint::text AS ms
         FROM "incident_status_history" h JOIN "incidents" i ON i."id" = h."incidentId" WHERE i."code" = $1 ORDER BY h."createdAt", h."id"`,
        [code],
      ),
    entriesOf: (code) =>
      many(
        `SELECT e.*, e."status"::text AS status, e."source"::text AS source, to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d,
                to_char(e."decisionDate", 'YYYY-MM-DD') AS decided, to_char(e."restoreDecisionDate", 'YYYY-MM-DD') AS restored
         FROM "stay_entries" e JOIN "incidents" i ON i."id" = e."incidentId" WHERE i."code" = $1 ORDER BY e."createdAt", e."code"`,
        [code],
      ),
    entry: (label) => S.entryOf(pg, label),
    count: async (sql, params) => Number((await one(sql, params)).n),
    /** A day column as YYYY-MM-DD, whatever the time zone of this process. */
    day: async (table, column, id) => (await one(`SELECT to_char("${column}", 'YYYY-MM-DD') AS d FROM "${table}" WHERE "id" = $1`, [id]))?.d ?? null,
    directory: async (type, code) => (await one(`SELECT "id" FROM "directories" WHERE "type" = $1 AND "code" = $2`, [type, code]))?.id ?? null,
  };

  return { db, pg, client, who, tk, call, scenario, q: db$, sample: S, accounts, clockOk, settle: () => L.sleep(SETTLE_MS), STANDARD_DAY };
}

module.exports = { open, STANDARD_DAY };
