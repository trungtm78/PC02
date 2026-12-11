/**
 * Set-up of the baseline run: the eight accounts and four teams of uat/approved/_bo-du-lieu-mau.md (throw-away,
 * one generated password per run that is never printed), a second administrator and a rule publisher for the legal
 * action chain, and the feature switches production has on (docs/spec/as-is.md, "Số đo production").
 */
const L = require('./lib.cjs');
const { TAG, RUN } = L;

const T = { T1: `${TAG}-t1`, T1N: `${TAG}-t1n`, T2: `${TAG}-t2`, T10: `${TAG}-t10`, TL: `${TAG}-tl` };
const U = { qt: `${TAG}-qt`, qt2: `${TAG}-qt2`, cb1: `${TAG}-cb1`, cb2: `${TAG}-cb2`, tt1: `${TAG}-tt1`, tt2: `${TAG}-tt2`, ld: `${TAG}-ld`, kq: `${TAG}-kq`, ht: `${TAG}-ht`, pub: `${TAG}-pub` };
const OFFICER_KEYS = ['read:Petition', 'write:Petition', 'edit:Petition', 'read:Incident', 'write:Incident', 'edit:Incident', 'read:Case', 'write:Case', 'edit:Case', 'read:Document', 'write:Document', 'read:WardAssignment', 'read:Report', 'read:Team', 'read:Directory', 'operate:CaseGovernance', 'read:CaseGovernance', 'read:ProcessingStep'];
const LEADER_KEYS = [...OFFICER_KEYS, 'review:CaseGovernance'];
const PUBLISHER_KEYS = ['read:Case', 'publish:CaseGovernance', 'read:CaseGovernance'];
const SWITCHES_ON = ['processing_flow', 'processing_flow_records', 'processing_flow_reminders', 'ward-assignments'];

async function seed(pg) {
  const hash = await L.bcrypt.hash(L.PASSWORD, 10);
  const admin = (await pg.query(`SELECT "id" FROM "roles" WHERE "name" = 'ADMIN'`)).rows[0]?.id;
  if (!admin) throw new Error('No ADMIN role: run the seeds first');
  await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" ON CONFLICT DO NOTHING`, [admin]);
  const role = async (key, keys) => {
    const id = `${TAG}-role-${key}`;
    await pg.query(`INSERT INTO "roles" ("id","name","updatedAt") VALUES ($1,$1,now())`, [id]);
    await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" WHERE "action" || ':' || "subject" = ANY($2)`, [id, keys]);
    return id;
  };
  const officer = await role('officer', OFFICER_KEYS);
  const leader = await role('leader', LEADER_KEYS);
  const publisher = await role('publisher', PUBLISHER_KEYS);
  await pg.query(`INSERT INTO "teams" ("id","name","code","updatedAt") VALUES ($1,$2,$1,now())`, [T.T1, `Tổ công tác Số 1 (${RUN})`]);
  await pg.query(`INSERT INTO "teams" ("id","name","code","parentId","level","updatedAt") VALUES ($1,$2,$1,$3,1,now())`, [T.T1N, `Nhóm 1 thuộc Tổ công tác Số 1 (${RUN})`, T.T1]);
  await pg.query(`INSERT INTO "teams" ("id","name","code","updatedAt") VALUES ($1,$2,$1,now())`, [T.T2, `Tổ công tác Số 2 (${RUN})`]);
  await pg.query(`INSERT INTO "teams" ("id","name","code","updatedAt") VALUES ($1,$2,$1,now())`, [T.T10, `Tổ công tác Số 10 (${RUN})`]);
  await pg.query(`INSERT INTO "teams" ("id","name","code","updatedAt") VALUES ($1,$2,$1,now())`, [T.TL, `Ban chỉ huy (${RUN})`]);
  const people = [
    [U.qt, admin, []], [U.qt2, admin, []], [U.pub, publisher, [[T.T1, false]]],
    [U.cb1, officer, [[T.T1, false]]], [U.cb2, officer, [[T.T2, false]]], [U.tt1, leader, [[T.T1, true]]], [U.tt2, leader, [[T.T2, true]]],
    [U.ld, leader, [[T.TL, false]]], [U.kq, officer, [[T.T10, false]]], [U.ht, officer, [[T.T1, false], [T.T2, false]]],
  ];
  for (const [id, roleId, teams] of people) {
    await pg.query(`INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","twoFaSetupRequired","phone","updatedAt") VALUES ($1,$1,$2,$3,$4,true,false,'0900000000',now())`, [id, `${id}@local.test`, hash, roleId]);
    for (const [team, lead] of teams) await pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,$2,$3)`, [id, team, lead]);
  }
  // Switches as on production (as-is.md): case governance on, the processing flow switches on; plus the ward assignment lists (AC-R11 names them).
  await pg.query(`INSERT INTO "feature_flags" ("key","label","enabled","updatedAt") VALUES ('CASE_GOVERNANCE_V1','Case governance',true,now()) ON CONFLICT ("key") DO UPDATE SET "enabled" = true`);
  await pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = ANY($1)`, [SWITCHES_ON]);
  await L.sleep(3000); // the server re-reads its switches on a short interval (FEATURE_FLAG_CACHE_TTL_MS=1000)
  const tk = {};
  for (const [k, u] of Object.entries(U)) tk[k] = await L.login(u);
  return tk;
}
async function switchOffAccounts(pg) {
  await pg.query(`UPDATE "users" SET "isActive" = false WHERE "id" LIKE $1`, [`${TAG}-%`]);
}
module.exports = { T, U, seed, switchOffAccounts };
