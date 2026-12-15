/**
 * The people of the sample data of SPEC 7.3: 4 teams and 8 accounts, written by SQL (the way every UAT harness of this
 * repository sets up accounts, as in `seed.cjs` and `tools/uat-phan-cong`: the product has no unauthenticated way to
 * make the first accounts). Stable ids, so that a second run finds them and adds nothing.
 *
 * SPEC 7.3 "Tổ và người": 4 tổ, 8 tài khoản: 2 cán bộ, 2 tổ trưởng, 1 lãnh đạo, 1 quản trị, 1 người không có quyền,
 * 1 người hai tổ. And "Trống": one register without a record (a new team): team t4 holds none.
 */
const L = require('./lib.cjs');

/** A long team name on purpose (SPEC 7.3 "tên tổ dài"). */
const LONG_TEAM_NAME = 'Tổ công tác chuyên trách điều tra các vụ án kinh tế, chức vụ, tham nhũng và buôn lậu trên địa bàn thành phố';

const TEAMS = {
  t1: { id: 'm73-t1', name: 'Tổ công tác Số 1' },
  t2: { id: 'm73-t2', name: 'Tổ công tác Số 2' },
  t3: { id: 'm73-t3', name: LONG_TEAM_NAME },
  // The new team: no entry of any register.
  t4: { id: 'm73-t4', name: 'Tổ công tác mới thành lập' },
};

/** [role, lastName, firstName, [[team, isLeader]]]. */
const PEOPLE = {
  cb1: ['officer', 'Nguyễn Văn', 'Bình', [['t1', false]]],
  cb2: ['officer', 'Trần Thị', 'Hoa', [['t2', false]]],
  tt1: ['leader', 'Phạm Quốc', 'Tuấn', [['t1', true]]],
  tt2: ['leader', 'Võ Minh', 'Khang', [['t2', true]]],
  ld: ['leader', 'Đặng Hữu', 'Lâm', [['t3', true]]],
  qt: ['ADMIN', 'Lý Quản', 'Trị', []],
  // The person who may do nothing in the registers (no permission of them), in the empty team.
  kq: ['none', 'Hồ Thị', 'Mai', [['t4', false]]],
  // The person of two teams.
  ht: ['officer', 'Bùi Văn', 'Tài', [['t1', false], ['t2', false]]],
};
const userId = (label) => `m73-u-${label}`;
const username = (label) => `m73_${label}`;

/** The register's rights an officer holds by the role (the legacy mode); a leader also reviews and restores. */
const REGISTER_ACTIONS = {
  officer: ['read', 'write', 'edit', 'recordReview', 'import'],
  leader: ['read', 'write', 'edit', 'delete', 'restore', 'recordReview', 'import', 'adjustLimitation', 'exportFull'],
};
const REGISTERS = ['SuspensionEntry', 'DiscontinuationEntry'];

/** Roles, teams and accounts. Idempotent. `password` is the one of every account of the sample data. */
async function createPeople(pg, password) {
  const bcrypt = L.fromBackend('bcrypt');
  const hash = await bcrypt.hash(password, 10);
  const admin = (await pg.query(`SELECT "id" FROM "roles" WHERE "name" = 'ADMIN'`)).rows[0]?.id;
  if (!admin) throw new Error('No ADMIN role: the repository seed did not run');
  await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" ON CONFLICT DO NOTHING`, [admin]);
  const roleIds = { ADMIN: admin };
  const officerBase = (await pg.query(`SELECT "id" FROM "roles" WHERE "name" = 'OFFICER'`)).rows[0]?.id;
  for (const key of ['officer', 'leader', 'none']) {
    roleIds[key] = `m73-role-${key}`;
    await pg.query(`INSERT INTO "roles" ("id","name","updatedAt") VALUES ($1,$1,now()) ON CONFLICT ("id") DO NOTHING`, [roleIds[key]]);
    // The ordinary officer's rights, then the register's. "none" keeps only what a signed-in person has to read.
    if (key !== 'none' && officerBase)
      await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "permissionId" FROM "role_permissions" WHERE "roleId" = $2 ON CONFLICT DO NOTHING`, [roleIds[key], officerBase]);
    if (key !== 'none') {
      const keys = REGISTERS.flatMap((subject) => REGISTER_ACTIONS[key].map((action) => `${action}:${subject}`));
      await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" WHERE "action" || ':' || "subject" = ANY($2) ON CONFLICT DO NOTHING`, [roleIds[key], keys]);
    }
  }
  for (const t of Object.values(TEAMS))
    await pg.query(`INSERT INTO "teams" ("id","name","code","level","updatedAt") VALUES ($1,$2,$1,0,now()) ON CONFLICT ("id") DO NOTHING`, [t.id, t.name]);
  for (const [label, [role, lastName, firstName, teams]] of Object.entries(PEOPLE)) {
    await pg.query(
      `INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","twoFaSetupRequired","firstName","lastName","phone","updatedAt")
       VALUES ($1,$2,$3,$4,$5,true,false,$6,$7,'0900000000',now())
       ON CONFLICT ("id") DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash"`,
      [userId(label), username(label), `${label}@m73.local`, hash, roleIds[role], firstName, lastName],
    );
    for (const [team, isLeader] of teams)
      await pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [userId(label), TEAMS[team].id, isLeader]);
  }
}

module.exports = { TEAMS, PEOPLE, userId, username, createPeople, LONG_TEAM_NAME };
