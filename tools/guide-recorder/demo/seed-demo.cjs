/**
 * DEMO data of the two tutorial clips, on the LOCAL demo database only (see README of docs/user-manual/video).
 * Everything a clip CREATES ON SCREEN is left out; this only prepares what must exist before the recording:
 * the switches, the fictional people and units, the catalogue "Loại thông tin", the permission templates of the
 * investigation units and of the leadership, and the mode "áp dụng" of permissions by unit.
 *
 * Direct SQL only where the product has no route for it: the feature switches, accounts without the enrolment and
 * second-factor steps, and marking the head of a unit. The rest goes through the HTTP API.
 *
 *   node tools/guide-recorder/demo/seed-demo.cjs
 */
const path = require('node:path');
const { connect, BACKEND } = require('./db.cjs');
const { must, call, demoPassword } = require('./http.cjs');
const cast = require('./cast.json');

const bcrypt = require(path.join(BACKEND, 'node_modules/bcrypt'));

const FLAGS = ['processing_flow', 'processing_flow_records', 'processing_flow_reminders', 'dynamic_reports', 'dynamic_reports_grid', 'teams', 'admin'];
const STEP_ACTIONS_OFFICER = ['read', 'complete', 'report', 'opine', 'extend', 'adjustDue'];

const fullName = (p) => `${p.lastName} ${p.firstName}`;

async function accounts(pg) {
  const hash = await bcrypt.hash(demoPassword(), 10);
  const roleId = async (name) => (await pg.query(`SELECT "id" FROM "roles" WHERE "name" = $1`, [name])).rows[0].id;
  for (const person of Object.values(cast.people)) {
    const found = (await pg.query(`SELECT "id" FROM "users" WHERE "username" = $1`, [person.username])).rows[0];
    if (found) {
      await pg.query(
        `UPDATE "users" SET "firstName"=$2, "lastName"=$3, "email"=$6, "passwordHash"=$4, "workId"=$5, "twoFaSetupRequired"=false, "mustChangePassword"=false, "updatedAt"=now() WHERE "id"=$1`,
        [found.id, person.firstName, person.lastName, hash, person.workId, person.email],
      );
    } else {
      await pg.query(
        `INSERT INTO "users" ("id","username","firstName","lastName","workId","passwordHash","roleId","email","isActive","twoFaSetupRequired","updatedAt")
         VALUES ($1,$1,$2,$3,$4,$5,$6,$7,true,false,now())`,
        [person.username, person.firstName, person.lastName, person.workId, hash, await roleId(person.role), person.email],
      );
    }
  }
}

async function main() {
  const pg = await connect();
  try {
    await pg.query(`UPDATE "feature_flags" SET "enabled" = true, "updatedAt" = now() WHERE "key" = ANY($1)`, [FLAGS]);
    await accounts(pg);
    const userId = Object.fromEntries((await pg.query(`SELECT "id","username" FROM "users"`)).rows.map((r) => [r.username, r.id]));
    const idOf = (key) => userId[cast.people[key].username];

    // ── units ─────────────────────────────────────────────────────────────────────────────────────────────────
    const teamId = Object.fromEntries((await pg.query(`SELECT "id","code" FROM "teams"`)).rows.map((r) => [r.code, r.id]));
    for (const team of Object.values(cast.teams)) {
      if (teamId[team.code]) continue;
      const created = await must('admin', 'POST', '/teams', {
        name: team.name, code: team.code, level: team.level, ...(team.parent ? { parentId: teamId[cast.teams[team.parent].code] } : {}),
      });
      teamId[team.code] = created.id ?? created.data?.id;
      for (const member of [team.leader, ...team.members].filter(Boolean)) {
        await must('admin', 'POST', `/teams/${teamId[team.code]}/members`, { userId: idOf(member) });
      }
      if (team.leader) {
        await pg.query(`UPDATE "user_teams" SET "isLeader" = true WHERE "userId" = $1 AND "teamId" = $2`, [idOf(team.leader), teamId[team.code]]);
      }
    }

    // ── the catalogue "Loại thông tin" ────────────────────────────────────────────────────────────────────────
    const haveTypes = (await pg.query(`SELECT "code" FROM "directories" WHERE "type" = 'LOAI_THONG_TIN'`)).rows.map((r) => r.code);
    for (const [i, type] of cast.informationTypes.entries()) {
      if (haveTypes.includes(type.code)) continue;
      await must('admin', 'POST', '/directories', { type: 'LOAI_THONG_TIN', code: type.code, name: type.name, order: i + 1, metadata: { nhomHan: type.nhomHan } });
    }

    // ── permission templates of the units that work the records ───────────────────────────────────────────────
    // Built from what the officer ROLE holds in this database (the way the starter templates are), plus the steps
    // of the processing flow, which no role but the administrator holds.
    const officer = (
      await pg.query(
        `SELECT p."action" || ':' || p."subject" AS key FROM "role_permissions" rp JOIN "permissions" p ON p."id" = rp."permissionId"
         JOIN "roles" r ON r."id" = rp."roleId" WHERE r."name" = 'OFFICER'`,
      )
    ).rows.map((r) => r.key);
    const catalogue = await must('admin', 'GET', '/authz/catalogue');
    const reach = new Map();
    for (const resource of catalogue.resources) {
      for (const key of [...Object.values(resource.basic), ...Object.values(resource.extras)]) reach.set(key, resource.recordScoped ? 'TEAM_TREE' : 'ALL');
    }
    const entriesOf = (keys) => Object.fromEntries([...new Set(keys)].filter((k) => reach.has(k)).sort().map((k) => [k, reach.get(k)]));
    const step = (actions) => actions.map((a) => `${a}:ProcessingStep`);
    const wanted = [
      { name: 'Cán bộ điều tra', description: 'Quyền của cán bộ trong tổ điều tra: hồ sơ của tổ, báo cáo kết quả các bước xử lý, nhập báo cáo động.',
        entries: entriesOf([...officer, 'read:DynamicReport', ...step(STEP_ACTIONS_OFFICER)]) },
      { name: 'Tổ trưởng điều tra', description: 'Như cán bộ điều tra, thêm phân công, đôn đốc và mở lại bước xử lý.',
        entries: entriesOf([...officer, 'read:DynamicReport', ...step([...STEP_ACTIONS_OFFICER, 'assign', 'reopen', 'skip', 'nudge'])]) },
    ];
    const templates = await must('admin', 'GET', '/authz/templates');
    const templateId = Object.fromEntries(templates.map((t) => [t.name, t.id]));
    for (const template of wanted) {
      if (templateId[template.name]) continue;
      const created = await must('admin', 'POST', '/authz/templates', { ...template, reason: 'Dữ liệu minh hoạ cho video hướng dẫn' });
      templateId[template.name] = created.id ?? created.template?.id;
    }
    const configs = await must('admin', 'GET', '/authz/teams');
    for (const code of ['DT1', 'DT2']) {
      const row = configs.find((t) => t.code === code);
      if (row.config) continue;
      await must('admin', 'PUT', `/authz/teams/${row.teamId}`, {
        mode: 'EXPLICIT', memberTemplateId: templateId['Cán bộ điều tra'], leaderTemplateId: templateId['Tổ trưởng điều tra'],
        overrides: [], expectedRevision: row.revision, reason: 'Dữ liệu minh hoạ cho video hướng dẫn',
      });
    }

    // ── permissions by unit are APPLIED: one administrator asks, another approves (the product's own two-step) ──
    const mode = (await must('admin', 'GET', '/authz/catalogue')).mode;
    if (mode !== 'ENFORCE') {
      const comparison = await must('admin', 'GET', '/authz/mode/comparison');
      const request = await must('admin', 'POST', '/authz/mode/requests', { reason: 'Áp dụng quyền theo tổ cho dữ liệu minh hoạ', acknowledge: comparison.fingerprint });
      const requestId = request.id ?? request.request?.id;
      const again = await must(cast.people.cuong.username, 'GET', '/authz/mode/comparison');
      await must(cast.people.cuong.username, 'POST', `/authz/mode/requests/${requestId}/approve`, { acknowledge: again.fingerprint });
    }
    // ── the default flow of petitions (clip 2 creates its own flow on screen; a petition whose type is not in the
    //    catalogue is PROPOSED this one, which is the "chưa xác định quy trình" line of the tracking screen) ──────
    const rows = (body) => (Array.isArray(body) ? body : body?.items ?? body?.data ?? body?.flows ?? []);
    const petitionFlows = rows(await must('admin', 'GET', '/processing-flows?recordKind=PETITION'));
    if (!petitionFlows.some((flow) => flow.isDefault)) {
      const created = await must('admin', 'POST', '/processing-flows', {
        name: 'Xử lý đơn thư chung', recordKind: 'PETITION', isDefault: true,
        description: 'Quy trình mặc định cho đơn thư chưa có quy trình riêng (dữ liệu minh hoạ).',
      });
      const flowId = created.id ?? created.flow?.id;
      const draftOf = async () => (await must('admin', 'GET', `/processing-flows/${flowId}`)).draft;
      let draft = await draftOf();
      await must('admin', 'PUT', `/processing-flows/${flowId}/versions/${draft.id}/steps`, {
        expectedRevision: draft.revision,
        steps: [{
          name: 'Xử lý đơn', durationValue: 30, durationUnit: 'DAY', anchor: 'RECEIVED', rollToWorkingDay: false,
          redDays: 3, yellowDays: 7, greenDays: 15, setsRecordDeadline: true, legalBasis: 'Quy định nội bộ của đơn vị (minh hoạ)',
          parties: [{ partyKind: 'RECORD_TEAM', role: 'MAIN' }],
        }],
      });
      draft = await draftOf();
      await must('admin', 'POST', `/processing-flows/${flowId}/versions/${draft.id}/publish`, { expectedRevision: draft.revision });
    }

    console.log('mode:', (await must('admin', 'GET', '/authz/catalogue')).mode, '| people:', Object.values(cast.people).map(fullName).length, '| units:', Object.keys(teamId).join(' '));
  } finally {
    await pg.end();
  }
}

main()
  .then(() => console.log('DEMO-SEEDED'))
  .catch((e) => { console.error(e.message); process.exit(1); });
