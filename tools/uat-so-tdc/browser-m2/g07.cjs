/**
 * Group 07 — attach, merge, un-merge, archive, delete, locked cells, two-way values, soft delete, reconciliation, teams
 * (uat/approved/07-gan-gop-luu-tru-xoa). Expected values are copied from the scenario texts and the SPEC. The records a
 * scenario names are made anew for it (same values, new codes), so the named set of the sample file is read, not spent.
 */
const B = require('./lane-b3-lib.cjs');
const J = require('../m2-jobs.cjs');

const data = (res) => res.body?.data ?? res.body;
const said = (res) => `${res.status} ${JSON.stringify(res.body?.error ?? res.body ?? res.text).slice(0, 400)}`;
const refused = (res) => res.status >= 400 && res.status < 500;
/** The words the screens show for a refusal code of the register, read from the product's own wording. */
const wordsOfCode = (code) => {
  const file = require('node:path').join(__dirname, '../../../frontend/src/locales/stayRegister.vi.ts');
  return new RegExp(`\\b${code}:\\s*'([^']*)'`).exec(require('node:fs').readFileSync(file, 'utf8'))?.[1] ?? '';
};
const dmy = (v) => (v ? String(new Date(v).toLocaleDateString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })) : '');

// ── records of the scenarios ────────────────────────────────────────────────────────────────────────────────────────
const crime = (ctx) => ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`).then((r) => r.id);
const directory = (ctx, type, name) => ctx.q.one(`SELECT "id" FROM "directories" WHERE "type" = $1 AND "name" = $2 LIMIT 1`, [type, name]).then((r) => r?.id);

const entryOf = (ctx, id) =>
  ctx.q.one(
    `SELECT e.*, e."status"::text AS status, e."register"::text AS register, e."severity"::text AS severity, e."source"::text AS source,
            e."previousStatus"::text AS "previousStatus", to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d,
            to_char(e."occurredOn", 'YYYY-MM-DD') AS occurred, to_char(e."decisionDate", 'YYYY-MM-DD') AS decided
       FROM "stay_entries" e WHERE e."id" = $1`,
    [id],
  );

/** An entry with no record behind it (hand typed unless said otherwise). */
async function unlinked(ctx, label, over = {}) {
  const crimeId = await crime(ctx);
  const id = await ctx.ui.fixture(ctx, (S) => S.entry(ctx.pg, `${label}-${ctx.ui.uniq()}`, { crimeId, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', ...over }));
  return entryOf(ctx, id);
}

/** A suspended (or `record.status`) incident with no entry. Returns { id, code }. */
async function incident(ctx, label, o = {}) {
  const code = `VV-${label}-${ctx.ui.uniq()}`;
  const id = await ctx.ui.fixture(ctx, (S) =>
    S.incident(ctx.pg, code, { status: 'TAM_DINH_CHI', decisionNumber: `${code}/QĐ`, decisionDate: '2026-03-03', ...o }),
  );
  return { id, code };
}

/** An incident plus its entry. Returns the entry, with `.record`. */
async function linked(ctx, label, o = {}, record = {}) {
  const code = record.code ?? `VV-${label}-${ctx.ui.uniq()}`;
  const crimeId = await crime(ctx);
  const id = await ctx.ui.fixture(ctx, (S) => S.linked(ctx.pg, `${label}-${ctx.ui.uniq()}`, { crimeId, ...o }, { ...record, code }));
  const entry = await entryOf(ctx, id);
  return { ...entry, record: { id: entry.incidentId, code } };
}

/** A suspended case with the named accused (as subjects) and, when asked, its entry with the same people. */
async function caseWith(ctx, label, people, over = {}) {
  const code = `VA-${label}-${ctx.ui.uniq()}`;
  const caseId = await ctx.ui.fixture(ctx, (S) => S.legalCase(ctx.pg, code, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', subjects: people.map((p) => p[0]), ...over }));
  return { id: caseId, code };
}

const accusedOf = (ctx, id) =>
  ctx.q.many(`SELECT "fullName", "birthYear" FROM "stay_entry_accused" WHERE "entryId" = $1 ORDER BY "position", "id"`, [id]);

const CELLS = ['status', 'incidentId', 'caseId', 'decisionNumber', 'decided', 'fileStatusId', 'resolutionResultId', 'note', 'content', 'severity', 'occurred', 'd', 'custodyOfficerId', 'custodyOfficerName', 'assignedTeamId', 'mergedIntoId', 'crimeId', 'legalBasisClause', 'legalBasisContent', 'source', 'previousStatus'];
/** Every cell of an entry that a merge could touch, with its accused: the "copy of all cells" of the scenarios. */
async function copyOf(ctx, id) {
  const e = await entryOf(ctx, id);
  return { ...Object.fromEntries(CELLS.map((k) => [k, e?.[k] ?? null])), accused: await accusedOf(ctx, id) };
}
const differences = (a, b) => Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => ({ cell: k, before: a[k], after: b[k] }));

const stampOf = async (ctx, who, id) => data(await ctx.call(who, 'GET', `/stay-register/entries/${id}`)).updatedAt;
const direct = async (ctx, who, method, id, tail, body) =>
  ctx.call(who, method, `/stay-register/entries/${id}${tail}`, body === undefined ? undefined : { expectedUpdatedAt: await stampOf(ctx, who, id), ...body });

// ── screen ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const open = (ctx, page, id, opts) => ctx.ui.goEntry(page, id, opts);
const tab = async (page, id) => {
  await page.getByTestId(`tab-${id}`).click();
  await page.settle();
};
async function historyText(ctx, page) {
  await tab(page, 'history');
  await page.locator('[data-testid="stay-history-list"], [data-testid="stay-history-empty"], [data-testid="stay-history-load-error"]').first().waitFor();
  return ctx.ui.textOf(page.getByTestId('stay-panel-history'));
}
const has = async (page, testId) => (await page.getByTestId(testId).count()) > 0;

async function openAttach(page) {
  await page.getByTestId('stay-attach').click();
  await page.getByTestId('attach-search').waitFor();
}
/** Types in the box of the dialog and returns what it then lists (or says). */
async function searchAttach(ctx, page, text) {
  const answer = page.waitForResponse((r) => r.url().includes('/attachable-records') && r.url().includes(encodeURIComponent(text).slice(0, 8)), { timeout: 15000 }).catch(() => null);
  await page.getByTestId('attach-search').fill(text);
  await answer;
  await page.settle(500);
  return { list: await ctx.ui.textOf(page.getByTestId('attach-list')), empty: await ctx.ui.textOf(page.getByTestId('attach-empty')) };
}
/** Opens the dialog, picks the record, and returns once the attach sentence or the comparison is on screen. */
async function pickRecord(ctx, page, record) {
  await openAttach(page);
  await searchAttach(ctx, page, record.code);
  await page.getByTestId(`attach-pick-${record.id}`).click();
  await page.locator('[data-testid="attach-sentence"], [data-testid="merge-compare"], [data-testid="attach-compare-failed"]').first().waitFor();
}
async function confirmAttach(page, merging = false) {
  await page.getByTestId(merging ? 'attach-confirm-merge' : 'attach-confirm').click();
  await page.locator('[data-testid="attach-done"], [data-testid="attach-error"]').first().waitFor();
  await page.settle();
}
const closeDialog = async (page) => {
  if (await has(page, 'attach-close')) await page.getByTestId('attach-close').click();
  await page.settle();
};

/** A lifecycle operation of the form: the button, the reason when it asks for one, the confirmation. */
async function lifecycle(ctx, page, action, reason) {
  await page.getByTestId(`stay-${action}`).click();
  await page.getByTestId(`stay-lifecycle-${action}`).waitFor();
  // A box that asks for a reason is filled, unless the step is about leaving it blank (`reason` = '').
  if (await page.getByTestId('stay-lifecycle-reason').count()) await page.getByTestId('stay-lifecycle-reason').fill(reason ?? 'theo yêu cầu của kịch bản');
  await page.getByTestId('stay-lifecycle-confirm').click();
  await page.settle(800);
  // A refusal is drawn in the strip above the buttons of the modal, outside the box that carries the test id of the
  // action: the words of the dialog are those of the whole modal that holds that box.
  const box = page.getByTestId(`stay-lifecycle-${action}`);
  const modal = box.locator('xpath=ancestor::*[@data-testid="modal-container"]');
  return {
    dialog: await ctx.ui.textOf((await modal.count()) ? modal : box),
    notice: await ctx.ui.textOf(page.getByTestId('stay-lifecycle-notice')),
  };
}

/** The action `testid` of a list row, its menu opened when the action is in it. Returns the locator. */
async function rowAction(page, id, testid) {
  const direct = page.getByTestId(`${testid}-${id}`);
  // The row may still be on its way (a card or a filter has just been clicked): wait for it before looking.
  await page.locator(`[data-testid="${testid}-${id}"], [data-testid="btn-action-menu-${id}"]`).first().waitFor({ timeout: 15000 }).catch(() => {});
  if (!(await direct.count())) {
    const menu = page.getByTestId(`btn-action-menu-${id}`);
    if (await menu.count()) await menu.first().click();
    await page.waitForTimeout(200);
  }
  return page.getByTestId(`${testid}-${id}`);
}

const cardNumber = async (ctx, page, key) => Number((await ctx.ui.textOf(page.getByTestId(`stay-card-${key}`))).replace(/\D+/g, ''));
// A multi-value list filter is one address key per value (useListFilters); a comma list is not a value.
const ALL_STATUSES = 'ACTIVE,RESTORED,EXPIRED,MOVED_TO_DISCONTINUATION,MERGED,RECONCILED'.replaceAll(',', '&stdc_status=');
const searchQuery = (text, extra = '') => `?stdc_tk=${encodeURIComponent(`*~${text}`)}${extra}`;

/** Opens the incident or case list on one record and returns its delete button (with the menu opened if needed). */
async function goRecordList(ctx, page, kind, record) {
  const [path, prefix] = kind === 'incident' ? ['/vu-viec', 'incidents'] : ['/cases', 'cases'];
  // Both record lists show the current month by default, by "ngayDeXuat": the record of the scenario is put in it.
  await ctx.pg.query(`UPDATE "${kind === 'incident' ? 'incidents' : 'cases'}" SET "ngayDeXuat" = '2026-12-01 00:00:00' WHERE "id" = $1`, [record.id]);
  await page.goto(`${ctx.ui.WEB}${path}?${prefix}_tk=${encodeURIComponent(`*~${record.code}`)}`);
  await page.getByTestId(`btn-view-${record.id}`).first().waitFor({ timeout: 90000 }).catch(() => {});
  await page.settle();
}

// ── scenarios ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** 07-01: the unlinked record and the suspended incident whose history says "Đang xác minh". */
async function firstAttach(s, ctx) {
  const { ui } = ctx;
  const entry = await unlinked(ctx, '0701', { decisionNumber: `0701-${ui.uniq()}/QĐ`, decisionDate: '2026-03-03', reviews: ['2026-12-01'] });
  const record = await incident(ctx, '0701', { history: 'DANG_XAC_MINH' });
  const page = await ctx.page('cb1');
  await ui.goList(page, 'tdc');
  const before = await cardNumber(ctx, page, 'unlinked');
  await open(ctx, page, entry.id);
  await pickRecord(ctx, page, record);
  s.check('the record has no entry in force: attached directly, with no comparison screen', (await has(page, 'attach-sentence')) && !(await has(page, 'merge-compare')), await ui.bodyText(page).then((t) => t.slice(0, 300)));
  await confirmAttach(page);
  const done = await ui.textOf(page.getByTestId('attach-done'));
  s.check('the dialog says the entry was attached to the record', done.includes(record.code) && done.includes(entry.code), [done, await ui.textOf(page.getByTestId('attach-error'))]);
  await closeDialog(page);
  return { entry, record, page, before };
}

/** The delete rights the precondition of SDC-07-17 names ("tt1 có quyền xoá hai hồ sơ này", "kq có quyền xoá Vụ việc của T10"). Returns the undo. */
async function allowDeletes(ctx) {
  const t1 = ctx.ui.L.TEAMS.t1.id;
  const teamRow = async () => (data(await ctx.call('qt', 'GET', '/authz/teams'))).find((t) => t.teamId === t1);
  const before = await teamRow();
  const save = async (overrides) => {
    const res = await ctx.call('qt', 'PUT', `/authz/teams/${t1}`, { ...before.config, overrides, expectedRevision: (await teamRow()).revision, reason: 'UAT SDC-07-17: quyền xoá hồ sơ' });
    if (res.status !== 200) throw new Error(`the delete rights of T1 were not saved: ${said(res)}`);
  };
  const grant = (permission) => ({ permission, effect: 'GRANT', reach: 'TEAM_TREE', audience: 'LEADER', reason: 'UAT SDC-07-17' });
  await save([...before.config.overrides.filter((o) => !/^delete:(Incident|Case)$/.test(o.permission)), grant('delete:Incident'), grant('delete:Case')]);
  // The run database does not enforce permissions by team, and T10 has no configuration of its own: a person holds what
  // the role holds, so the roles of tt1 and kq are given the same rights for the length of the scenario.
  const added = [];
  for (const [roleId, subject] of [['uat-role-leader', 'Incident'], ['uat-role-leader', 'Case'], ['uat-role-officer', 'Incident']]) {
    const res = await ctx.pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" WHERE "action" = 'delete' AND "subject" = $2 ON CONFLICT DO NOTHING RETURNING "permissionId"`, [roleId, subject]);
    for (const row of res.rows) added.push([roleId, row.permissionId]);
  }
  return async () => {
    await save(before.config.overrides);
    for (const [roleId, permissionId] of added) await ctx.pg.query(`DELETE FROM "role_permissions" WHERE "roleId" = $1 AND "permissionId" = $2`, [roleId, permissionId]);
  };
}

/** "Has the right to delete it": the server lets only the creator of a record (or an administrator) delete it. */
const createdBy = (ctx, table, id, who) =>
  ctx.pg.query(`UPDATE "${table}" SET "createdById" = (SELECT "id" FROM "users" WHERE "email" = $2) WHERE "id" = $1`, [id, `${who}@uat.local`]);

async function deleteRefusals(s, ctx) {
  const { ui } = ctx;
  const vv = await linked(ctx, '0717', {});
  const record = await caseWith(ctx, '0717', [['Phạm Văn Cảnh', 1985]]);
  const va = await unlinked(ctx, '0717A', { case: record.id, kind: 'CASE', source: 'FROM_CASE', previous: 'DANG_DIEU_TRA', accused: [['Phạm Văn Cảnh', 1985, `${record.id}-s1`]] });
  const t10 = await linked(ctx, '0717T10', { team: 't10', officer: 'kq' });
  await createdBy(ctx, 'incidents', vv.record.id, 'tt1');
  await createdBy(ctx, 'cases', record.id, 'tt1');
  await createdBy(ctx, 'incidents', t10.record.id, 'kq');
  for (const [who, kind, source, entry, mayRead] of [['tt1', 'incident', vv.record, vv, true], ['tt1', 'case', record, va, true], ['kq', 'incident', t10.record, t10, false]]) {
    const name = `${who} deletes the suspended ${kind === 'incident' ? 'Vụ việc' : 'Vụ án'}`;
    const page = await ctx.page(who);
    await goRecordList(ctx, page, kind, source);
    const button = (await rowAction(page, source.id, 'btn-delete')).first();
    if (!(await button.count())) {
      s.check(`${name}: the list offers or explains "Xoá"`, false, await ui.bodyText(page).then((t) => t.slice(0, 300)));
      continue;
    }
    let words = '';
    if (await button.isDisabled()) words = (await button.getAttribute('title')) ?? '';
    else {
      await button.click();
      await page.getByTestId('delete-confirm-modal').waitFor();
      await page.getByTestId('input-ly-do-xoa').fill('Thử xoá hồ sơ đang tạm đình chỉ');
      await page.getByTestId('btn-confirm-delete').click();
      await page.settle(800);
      words = await ui.textOf(page.getByTestId('delete-confirm-modal'));
    }
    const link = page.locator(`a[href$="/so-tam-dinh-chi/${entry.id}"]`);
    s.check(`${name}: refused, saying only "Tiếp nhận" can be deleted`, /Tiếp nhận/.test(words), words);
    s.check(`${name}: the refusal says it has an entry in force in the register`, /Đang hiệu lực|bản ghi sổ|trong sổ/i.test(words), words);
    if (mayRead) {
      if (s.check(`${name}: the refusal carries a link to that very entry`, (await link.count()) > 0, words)) {
        await link.first().click();
        await page.getByTestId('stay-form').waitFor();
        s.check(`${name}: the link opens the entry`, new URL(page.url()).pathname.endsWith(entry.id), page.url());
      }
    } else s.check(`${name}: no link to the register for a person who may not read it`, (await link.count()) === 0);
    await page.close();
  }
  for (const [name, table, id] of [['the Vụ việc', 'incidents', vv.record.id], ['the Vụ án', 'cases', record.id], ['the Vụ việc of T10', 'incidents', t10.record.id]]) {
    const row = await ctx.q.one(`SELECT "deletedAt", "status"::text AS status FROM "${table}" WHERE "id" = $1`, [id]);
    s.check(`${name} is still there, "Tạm đình chỉ"`, !row.deletedAt && row.status === 'TAM_DINH_CHI', row);
  }
  for (const entry of [vv, va, t10]) s.check(`${entry.code} is still "Đang hiệu lực"`, (await entryOf(ctx, entry.id)).status === 'ACTIVE');
}

const SCENARIOS = {
  'SDC-07-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const { entry, record, page, before } = await firstAttach(s, ctx);
      ctx.f0701 = { entry, record };
      await open(ctx, page, entry.id);
      const source = await ui.textOf(page.getByTestId('stay-source-record'));
      s.check('the form shows the link to the record', source.includes(record.code), source);
      const history = await ui.textOf(page.getByTestId('stay-record-history'));
      s.check('the form shows "Trạng thái trước: Đang xác minh"', /Trạng thái trước: Đang xác minh/.test(history), history);
      await page.getByTestId('stay-source-record').getByRole('link').click();
      await page.getByTestId('register-link-banner').waitFor({ timeout: 90000 }).catch(() => {});
      s.check('the link opens that very Vụ việc', new URL(page.url()).pathname === `/vu-viec/${record.id}`, page.url());
      const banner = await ui.textOf(page.getByTestId('register-link-banner'));
      s.check('the Vụ việc has the band "Đang tạm đình chỉ, bản ghi sổ TDC-…"', banner.includes('Đang tạm đình chỉ, bản ghi sổ') && banner.includes(entry.code), banner);
      await page.getByTestId('register-link-banner').click();
      await page.getByTestId('stay-form').waitFor({ timeout: 90000 });
      await page.settle();
      s.check('the band leads back to the entry', new URL(page.url()).pathname.endsWith(`/so-tam-dinh-chi/${entry.id}`), page.url());
      s.check('the attached entry has no "Xoá" button any more', !(await has(page, 'stay-delete')));
      await ui.goList(page, 'tdc');
      const after = await cardNumber(ctx, page, 'unlinked');
      s.check('the card "Chưa gắn hồ sơ gốc" goes down by 1', after === before - 1, [before, after]);
    },
  },

  'SDC-07-02': {
    // Last: step 6 runs the register load, which also loads every other suspended record of the run database.
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      let { entry, record } = ctx.f0701 ?? {};
      if (!entry) {
        const made = await firstAttach(s, ctx);
        ({ entry, record } = made);
        await made.page.close();
      }
      const loader = ['--that', '--nguoi-thuc-hien', ui.L.username('qt')];
      const loadAll = async () => {
        const dry = await J.napSo(ctx.db, loader);
        const n = /--xac-nhan (\d+)/.exec(dry.out)?.[1];
        if (!n) return { code: dry.code, out: dry.out, wrote: 0 };
        const real = await J.napSo(ctx.db, [...loader, '--xac-nhan', n]);
        return { code: real.code, out: real.out, wrote: Number(n) };
      };
      // The precondition of "rose by exactly 1": every other suspended record is already in the register.
      const prepared = await loadAll();
      s.note(`precondition: the register load added ${prepared.wrote} entries for the other suspended records of the run database`);
      const total = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "register"::text = 'SUSPENSION'`);
      const before = await total();

      const cb = await ctx.page('cb1');
      await open(ctx, cb, entry.id);
      const offers = async () => cb.evaluate(() => [...document.querySelectorAll('button, a[role="button"]')].map((b) => b.innerText.trim()).filter((t) => /gỡ|bỏ liên kết|đổi hồ sơ|bỏ gắn|gắn hồ sơ|tách/i.test(t)));
      s.check('detail: no button to remove or change the source record', (await offers()).length === 0 && !(await has(cb, 'stay-attach')), await offers());
      await open(ctx, cb, entry.id, { edit: true });
      const cells = await cb.evaluate(() => [...document.querySelectorAll('[data-testid^="stay-field-"]')].map((e) => e.getAttribute('data-testid')).filter((id) => /incidentId|caseId|sourceRecord/i.test(id)));
      s.check('edit: no button or box to remove or change the source record', (await offers()).length === 0 && cells.length === 0, [await offers(), cells]);
      const other = await incident(ctx, '0702', { history: 'DANG_XAC_MINH' });
      for (const [name, body] of [['an empty source record', { incidentId: null }], ['another source record', { incidentId: other.id }]]) {
        const res = await direct(ctx, 'cb1', 'PATCH', entry.id, '', body);
        const now = await entryOf(ctx, entry.id);
        s.check(`direct edit with ${name}: the link is unchanged (answered ${res.status})`, now.incidentId === record.id, [now.incidentId, record.id, said(res)]);
      }
      // The other incident was made for the direct edit only: it leaves, so the load has one record to take.
      await ctx.pg.query(`UPDATE "incidents" SET "deletedAt" = now() WHERE "id" = $1`, [other.id]);

      const tt = await ctx.page('tt1');
      await open(ctx, tt, entry.id);
      s.check('tt1 does not see "Đóng do đối soát"', !(await has(tt, 'stay-reconcile')));

      const qt = await ctx.page('qt');
      await open(ctx, qt, entry.id);
      const blank = await lifecycle(ctx, qt, 'reconcile', '');
      s.check('qt: without a reason it is stopped with a message by the box', /lý do/i.test(blank.dialog) && (await entryOf(ctx, entry.id)).status === 'ACTIVE', blank.dialog);
      const reason = 'gắn nhầm hồ sơ, bản ghi giấy này thuộc vụ khác';
      await qt.getByTestId('stay-lifecycle-reason').fill(reason);
      await qt.getByTestId('stay-lifecycle-confirm').click();
      await qt.settle(800);
      s.check('qt: with a reason the entry is "Đóng do đối soát"', (await entryOf(ctx, entry.id)).status === 'RECONCILED' && /Đóng do đối soát/.test(await ui.textOf(qt.getByTestId('stay-record-history'))), await ui.textOf(qt.getByTestId('stay-record-history')));
      const history = await historyText(ctx, qt);
      s.check('the reason is in the tab "Lịch sử"', history.includes(reason), history.slice(0, 500));
      s.check('the Vụ việc is still "Tạm đình chỉ"', (await ctx.q.incident(record.code)).status === 'TAM_DINH_CHI');

      const first = await loadAll();
      const born = await ctx.q.many(`SELECT "id", "status"::text AS status, "source"::text AS source, "previousStatus"::text AS previous FROM "stay_entries" WHERE "incidentId" = $1 AND "status"::text = 'ACTIVE'`, [record.id]);
      s.check('after the load the Vụ việc has exactly one new entry "Đang hiệu lực", source "Dữ liệu cũ", previous status "Đang xác minh"', born.length === 1 && born[0].id !== entry.id && born[0].source === 'LEGACY' && born[0].previous === 'DANG_XAC_MINH', [born, first.out.slice(-400)]);
      const shownIn = async (text, id) => {
        await ui.goList(qt, 'tdc', searchQuery(text, `&stdc_status=${ALL_STATUSES}`));
        const row = (await ui.table(qt)).rows.find((r) => r.id === id);
        return row ? Object.values(row.cells).join(' | ') : '';
      };
      s.adapter('the register has no filter by source record (AC-06 lists none): the new entry is found by the record code in its content, the old one by its own code');
      const newRow = await shownIn(record.code, born[0]?.id);
      const oldRow = await shownIn(entry.code, entry.id);
      s.check('the list shows the new entry in force and the old one still "Đóng do đối soát"', /Đang hiệu lực/.test(newRow) && /Đóng do đối soát/.test(oldRow), [newRow.slice(0, 200), oldRow.slice(0, 200)]);
      const second = await loadAll();
      const after = await total();
      s.check('the second run creates 0 entries', second.wrote === 0, [second.wrote, second.out.slice(-300)]);
      s.check('the total of the register rose by exactly 1', after === before + 1, [before, after]);
    },
  },

  'SDC-07-03': {
    run: async (s, ctx) => {
      // The precondition names the right to delete both incidents; the role of the fixtures does not hold it.
      const undo = await allowDeletes(ctx);
      try {
      const { ui } = ctx;
      const tn = await incident(ctx, 'TN-0703', { status: 'TIEP_NHAN', decisionNumber: undefined });
      const closed = await unlinked(ctx, '0703', { incident: tn.id, status: 'RECONCILED', decisionNumber: `0703-${ui.uniq()}/QĐ`, content: 'Bản ghi đóng do đối soát của kịch bản 07-03', note: 'còn đủ dữ liệu' });
      const restored = await linked(ctx, '0703PH', { status: 'RESTORED', restore: ['04/QĐ-PH-MAU', '2026-11-01'] });
      await createdBy(ctx, 'incidents', tn.id, 'tt1');
      await createdBy(ctx, 'incidents', restored.record.id, 'tt1');
      const page = await ctx.page('tt1');

      await goRecordList(ctx, page, 'incident', restored.record);
      const locked = await rowAction(page, restored.record.id, 'btn-delete');
      const why = (await locked.count()) ? await locked.first().getAttribute('title') : '';
      s.check('the Vụ việc of R-PH-CU cannot be deleted, and it says only "Tiếp nhận" can', (await locked.count()) > 0 && (await locked.first().isDisabled()) && /Tiếp nhận/.test(why ?? ''), why);
      await open(ctx, page, restored.id);
      s.check('the link from R-PH-CU to its Vụ việc still opens', (await page.getByTestId('stay-source-record').getByRole('link').count()) === 1);

      await goRecordList(ctx, page, 'incident', tn);
      await (await rowAction(page, tn.id, 'btn-delete')).first().click();
      await page.getByTestId('delete-confirm-modal').waitFor();
      await page.getByTestId('input-ly-do-xoa').fill('Xoá hồ sơ tiếp nhận của kịch bản 07-03');
      await page.getByTestId('btn-confirm-delete').click();
      await page.settle(800);
      const gone = await ctx.q.one(`SELECT "deletedAt" FROM "incidents" WHERE "id" = $1`, [tn.id]);
      s.check('the Vụ việc in "Tiếp nhận" with no entry in force is deleted', !!gone?.deletedAt, await ui.textOf(page.getByTestId('delete-confirm-modal')));

      await ui.goList(page, 'tdc', searchQuery(closed.code, `&stdc_status=${ALL_STATUSES}`));
      s.check('R-DS is still in the register', (await ui.rowOf(page, closed.id).count()) === 1);
      await open(ctx, page, closed.id);
      const values = await B.formValues(page);
      s.check('R-DS keeps its data', values.decisionNumber === closed.decisionNumber && values.note === 'còn đủ dữ liệu', [values.decisionNumber, values.note]);
      const source = await ui.textOf(page.getByTestId('stay-source-record'));
      s.check('the source line says "Hồ sơ gốc đã bị xoá"', source.includes('Hồ sơ gốc đã bị xoá'), source);
      const links = await page.getByTestId('stay-source-record').getByRole('link').count();
      s.check('it is not a link to a missing page', links === 0, links);
      } finally {
        await undo();
      }
    },
  },

  'SDC-07-04': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const target = await linked(ctx, '0704T', { decisionNumber: `145-${tag}/QĐ`, severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14', content: 'Trộm xe máy' });
      const source = await unlinked(ctx, '0704E', { source: 'EXCEL', decisionNumber: `145-${tag}/QĐ-TĐC`, severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14', content: 'Trộm xe máy', note: 'sổ giấy trang 14' });
      const present = await directory(ctx, 'STAY_FILE_STATUS', 'Kiểm diện');
      await ctx.pg.query(`UPDATE "stay_entries" SET "fileStatusId" = $2 WHERE "id" = $1`, [source.id, present]);
      const copies = { target: await copyOf(ctx, target.id), source: await copyOf(ctx, source.id) };
      const page = await ctx.page('tt1');
      await ui.goList(page, 'tdc');
      const unlinkedBefore = await cardNumber(ctx, page, 'unlinked');
      await open(ctx, page, source.id);
      await pickRecord(ctx, page, target.record);
      const table = await ui.textOf(page.getByTestId('merge-compare'));
      const outcome = (field) => page.getByTestId(`merge-cell-${field}`).getAttribute('data-outcome').catch(() => null);
      s.check('the comparison marks "Tình trạng hồ sơ" and "Ghi chú" as cells to be filled', (await outcome('fileStatusId')) === 'FILL' && (await outcome('note')) === 'FILL', [await outcome('fileStatusId'), await outcome('note')]);
      s.check('the comparison marks the decision number as kept', (await outcome('decisionNumber')) === 'KEEP', await outcome('decisionNumber'));
      const statusCell = await ui.textOf(page.getByTestId('merge-source-fileStatusId'));
      s.check('the comparison shows the values cell by cell ("Tình trạng hồ sơ" of R-E reads "Kiểm diện")', statusCell === 'Kiểm diện', [statusCell, table.slice(0, 300)]);
      await confirmAttach(page, true);
      s.check('the merge is done', await has(page, 'attach-done'), await ui.textOf(page.getByTestId('attach-error')));
      await closeDialog(page);

      const after = await copyOf(ctx, target.id);
      const merged = await entryOf(ctx, source.id);
      await open(ctx, page, target.id);
      const values = await B.formValues(page);
      s.check('R-DO-1 shows file status "Kiểm diện" and note "sổ giấy trang 14"', /Kiểm diện/.test(values.fileStatusId ?? '') && values.note === 'sổ giấy trang 14', [values.fileStatusId, values.note]);
      s.check('the decision number of R-DO-1 is unchanged', values.decisionNumber === `145-${tag}/QĐ` && after.decisionNumber === copies.target.decisionNumber, values.decisionNumber);
      s.check('R-E is "Đã gộp" and points to R-DO-1', merged.status === 'MERGED' && merged.mergedIntoId === target.id, [merged.status, merged.mergedIntoId]);
      const inForce = await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "incidentId" = $1 AND "status"::text = 'ACTIVE'`, [target.record.id]);
      s.check('the Vụ việc still has one entry in force', inForce === 1, inForce);
      await ui.goList(page, 'tdc', searchQuery(tag));
      const shown = (await ui.table(page)).rows.map((r) => r.id);
      s.check('R-E is not in the default list', shown.includes(target.id) && !shown.includes(source.id), shown);
      await ui.goList(page, 'tdc');
      const unlinkedAfter = await cardNumber(ctx, page, 'unlinked');
      s.check('R-E is not counted in "Chưa gắn hồ sơ gốc" any more', unlinkedAfter === unlinkedBefore - 1, [unlinkedBefore, unlinkedAfter]);

      await open(ctx, page, target.id);
      await historyText(ctx, page);
      const link = page.getByTestId('stay-panel-history').locator(`a[href$="/${source.id}"]`);
      if (s.check('the tab "Lịch sử" of R-DO-1 has a link to the merged entry', (await link.count()) > 0, await ui.textOf(page.getByTestId('stay-panel-history')).then((t) => t.slice(0, 400)))) {
        await link.first().click();
        await page.getByTestId('stay-form').waitFor();
        await page.settle();
        s.check('the link opens R-E', new URL(page.url()).pathname.endsWith(source.id), page.url());
      }
      ctx.f0704 = { target, source, copies };
    },
  },

  'SDC-07-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const people = [['Lê Văn Cường', 1985], ['Phạm Thị Dung', 1990]];
      const record = await caseWith(ctx, '0705', people);
      const target = await unlinked(ctx, '0705T', { case: record.id, kind: 'CASE', source: 'FROM_CASE', previous: 'DANG_DIEU_TRA', accused: people.map(([n, y], i) => [n, y, `${record.id}-s${i + 1}`]) });
      const source = await unlinked(ctx, '0705X', { kind: 'CASE', source: 'EXCEL', accused: [['le van cuong', 1985], ['Phạm Thị Dung', 1991], ['Hoàng Văn Em', 1988]] });
      const copies = { target: await copyOf(ctx, target.id), source: await copyOf(ctx, source.id) };
      const page = await ctx.page('tt1');
      await open(ctx, page, source.id);
      await pickRecord(ctx, page, record);
      const rows = await page.getByTestId('merge-accused').locator('li').allInnerTexts();
      const added = rows.filter((t) => /thêm/i.test(t) && !/không thêm|đã có/i.test(t));
      s.check('the comparison announces exactly the two people that will be added', added.length === 2 && added.some((t) => /Phạm Thị Dung \(1991\)/.test(t)) && added.some((t) => /Hoàng Văn Em \(1988\)/.test(t)), rows);
      await confirmAttach(page, true);
      await closeDialog(page);
      await open(ctx, page, target.id);
      await tab(page, 'accused');
      const names = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="stay-accused-row-"]')].map((r) => `${r.querySelector('input')?.value ?? r.innerText}`.trim()));
      const stored = await accusedOf(ctx, target.id);
      s.check('R-VA-2BC has 4 accused: the two old ones, Phạm Thị Dung 1991 and Hoàng Văn Em 1988', stored.length === 4 && ['Lê Văn Cường|1985', 'Phạm Thị Dung|1990', 'Phạm Thị Dung|1991', 'Hoàng Văn Em|1988'].every((w) => stored.some((p) => `${p.fullName}|${p.birthYear}` === w)), [stored, names]);
      s.check('the tab "Bị can" shows 4 rows', names.length === 4, names);
      s.check('"le van cuong" 1985 was not added a second time', !stored.some((p) => p.fullName === 'le van cuong'), stored);
      ctx.f0705 = { target, source, copies };
    },
  },

  'SDC-07-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      for (const [name, made] of [['R-E / R-DO-1', ctx.f0704], ['R-XL-VA / R-VA-2BC', ctx.f0705]]) {
        if (!made) {
          s.notRun(`${name}: un-merge restores both entries`, 'the merge of SDC-07-04 / SDC-07-05 was not made in this run');
          continue;
        }
        const page = await ctx.page('tt1');
        await open(ctx, page, made.source.id);
        if (!s.check(`${name}: the merged entry offers "Bỏ gộp"`, await has(page, 'stay-unmerge'), await ui.textOf(page.getByTestId('stay-record-history')))) continue;
        const done = await lifecycle(ctx, page, 'unmerge');
        const source = await copyOf(ctx, made.source.id);
        const target = await copyOf(ctx, made.target.id);
        s.check(`${name}: the source is "Đang hiệu lực" again with no source record, every cell as before`, source.status === 'ACTIVE' && !source.incidentId && !source.caseId && differences(made.copies.source, source).length === 0, [done, differences(made.copies.source, source)]);
        s.check(`${name}: the target has every cell and accused as before the merge`, differences(made.copies.target, target).length === 0, differences(made.copies.target, target));
        for (const [who, id] of [['source', made.source.id], ['target', made.target.id]]) {
          await open(ctx, page, id);
          const history = await historyText(ctx, page);
          const kinds = await page.getByTestId('stay-history-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
          s.check(`${name}: the history of the ${who} has the merge and the un-merge`, kinds.includes('MERGE') && kinds.includes('UNMERGE'), [kinds, history.slice(0, 200)]);
        }
        // The list has a tab per kind of record and opens on the incidents.
        await ui.goList(page, 'tdc', searchQuery(made.source.code, name.includes('VA') ? '&stdc_loai=CASE' : ''));
        s.check(`${name}: the source is back in the default list`, (await ui.rowOf(page, made.source.id).count()) === 1);
      }
    },
  },

  'SDC-07-07': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await unlinked(ctx, '0707', {});
      const dc = await unlinked(ctx, '0707DC', { register: 'DISCONTINUATION', kind: 'CASE', source: 'EXCEL' });
      const t2 = await incident(ctx, '0707T2', { team: 't2', officer: 'cb2', history: 'DANG_XAC_MINH' });
      const page = await ctx.page('cb1');
      await open(ctx, page, entry.id);
      await openAttach(page);
      const none = await searchAttach(ctx, page, 'zzqq');
      s.check('with no result the box says the condition: only a Vụ việc "Tạm đình chỉ" the person may edit', /Tạm đình chỉ/.test(none.empty) && /được sửa/.test(none.empty) && !none.list, none);
      await page.getByTestId('attach-cancel').click();

      await page.goto(ui.entryUrl(dc.id, { register: 'dc' }));
      await page.getByTestId('stay-form').waitFor({ timeout: 90000 });
      await page.settle();
      if (s.check('the discontinuation entry offers "Gắn hồ sơ gốc"', await has(page, 'stay-attach'), await ui.textOf(page.getByTestId('stay-form')).then((t) => t.slice(0, 300)))) {
        await openAttach(page);
        const suspended = await searchAttach(ctx, page, 'VA-2BC');
        const stopped = await searchAttach(ctx, page, 'VA-DC-1');
        s.check('the discontinuation box does not list VA-2BC (suspended)', !/VA-2BC\b/.test(suspended.list), suspended);
        s.check('it lists VA-DC-1 (discontinued)', /VA-DC-1\b/.test(stopped.list), stopped);
        await page.getByTestId('attach-cancel').click();
      }
      for (const [name, recordId] of [['the suspended Vụ việc of T2', t2.id], ['VV-XM-1 (not suspended)', 'uat-inc-VV-XM-1']]) {
        const res = await direct(ctx, 'cb1', 'POST', entry.id, '/attach', { recordId });
        const words = res.body?.error?.message ?? res.body?.message;
        s.check(`direct attach to ${name} is refused in words`, refused(res) && !!words, said(res));
        // The permission refusal of the server is English for the whole product; a screen translates it by its code.
        if (refused(res) && !/[À-ỹ]/.test(String(words))) s.note(`direct attach to ${name}: the server's words are "${words}"`);
      }
      s.check('R-TAY-1 is still not attached', !(await entryOf(ctx, entry.id)).incidentId);
    },
  },

  'SDC-07-08': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await linked(ctx, '0708', { status: 'RESTORED', restore: ['04/QĐ-PH-MAU', '2026-11-01'] });
      const history = () => ctx.q.count(`SELECT count(*) n FROM "incident_status_history" WHERE "incidentId" = $1`, [entry.record.id]);
      const statusBefore = (await ctx.q.incident(entry.record.code)).status;
      const linesBefore = await history();
      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      const cards = async () => ({ restored: await cardNumber(ctx, page, 'restored'), archived: await cardNumber(ctx, page, 'archived') });
      const before = await cards();
      const act = async (testid) => {
        await (await rowAction(page, entry.id, testid)).first().click();
        await page.getByTestId('stay-lifecycle-confirm').click();
        await page.settle(800);
        return ui.textOf(page.getByTestId('stay-lifecycle-notice'));
      };
      await page.getByTestId('stay-card-restored').click();
      await ui.listReady(page);
      const archived = await act('btn-archive');
      s.check('a message says the entry was archived', /lưu trữ/i.test(archived), archived);
      await ui.listReady(page);
      const mid = await cards();
      s.check('"Đã phục hồi" goes down by 1 and "Đã lưu trữ" up by 1', mid.restored === before.restored - 1 && mid.archived === before.archived + 1, [before, mid]);
      s.check('the row left the "Đã phục hồi" list', (await ui.rowOf(page, entry.id).count()) === 0);
      await page.getByTestId('stay-card-archived').click();
      await ui.listReady(page);
      const row = (await ui.table(page)).rows.find((r) => r.id === entry.id);
      s.check('in "Đã lưu trữ" it still reads "Đã phục hồi"', !!row && Object.values(row.cells).join(' ').includes('Đã phục hồi'), row);
      await act('btn-unarchive');
      await ui.goList(page, 'tdc');
      const after = await cards();
      s.check('after "Khôi phục lưu trữ" both cards are back to their numbers', JSON.stringify(after) === JSON.stringify(before), [before, after]);
      await page.getByTestId('stay-card-restored').click();
      await ui.listReady(page);
      await ui.goList(page, 'tdc', searchQuery(entry.code, '&stdc_status=RESTORED'));
      s.check('the entry is in the "Đã phục hồi" list again', (await ui.rowOf(page, entry.id).count()) === 1);
      s.check('the Vụ việc did not change status and has no new history line', (await ctx.q.incident(entry.record.code)).status === statusBefore && (await history()) === linesBefore);
    },
  },

  'SDC-07-09': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const active = await linked(ctx, '0709', {});
      const page = await ctx.page('cb1');
      await open(ctx, page, active.id);
      s.check('the form of an entry in force has no "Lưu trữ"', !(await has(page, 'stay-archive')));
      await ui.goList(page, 'tdc', searchQuery(active.code));
      const offered = await rowAction(page, active.id, 'btn-archive');
      s.check('its row has no "Lưu trữ"', (await offered.count()) === 0);
      await page.keyboard.press('Escape');
      const res = await direct(ctx, 'cb1', 'POST', active.id, '/archive', {});
      const words = res.body?.error?.message ?? '';
      s.check('the direct archive is refused', refused(res) && !(await entryOf(ctx, active.id)).archivedAt, said(res));
      await open(ctx, page, active.id);
      await ui.goList(page, 'tdc', searchQuery(active.code));
      s.check('the entry is still in the default list', (await ui.rowOf(page, active.id).count()) === 1);
      s.note(`refusal of archiving an entry in force, as the server words it: ${res.body?.error?.code ?? ''} ${words}`);
      for (const [name, id] of [['R-HTH', 'uat-e-R-HTH'], ['R-CDC', 'uat-e-R-CDC'], ['R-GOP', 'uat-e-R-GOP']]) {
        await open(ctx, page, id);
        s.check(`${name} (ended) has "Lưu trữ"`, await has(page, 'stay-archive'), await ui.textOf(page.getByTestId('stay-record-history')));
      }
    },
  },

  'SDC-07-10': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await unlinked(ctx, '0710', { source: 'EXCEL', kind: 'CASE', severity: 'RAT_NGHIEM_TRONG', occurredOn: '2015-06-15', D: '2030-06-15', accused: [['Vũ Văn Một', 1980], ['Vũ Văn Hai', 1981], ['Vũ Văn Ba', 1982]], reviews: ['2026-12-01'] });
      const page = await ctx.page('cb1');
      const counts = async () => {
        await ui.goList(page, 'tdc', '?stdc_loai=CASE');
        return {
          active: await cardNumber(ctx, page, 'active'),
          unlinked: await cardNumber(ctx, page, 'unlinked'),
          caseTab: Number((await ui.textOf(page.getByTestId('tab-CASE'))).replace(/\D+/g, '')),
        };
      };
      const before = await counts();
      await open(ctx, page, entry.id, { edit: true });
      await page.keyboard.press('F3');
      await page.getByTestId('stay-delete-confirm').waitFor();
      // The box first says it is counting what goes with the entry; it is read once it has counted.
      await page.getByRole('dialog').getByText(/Đang đếm/).waitFor({ state: 'hidden' }).catch(() => {});
      const dialog = await ui.textOf(page.getByRole('dialog'));
      // The scenario quotes "1 lần rà soát"; its title and its oracle AC-70 say "số dòng rà soát" (L11 says "số lần").
      s.note(`the box words the reviews as: ${(dialog.match(/1 (lần|dòng) rà soát/) ?? ['(not said)'])[0]}`);
      s.check('the box names the code, "3 bị can" and the one review that will be lost', dialog.includes(entry.code) && dialog.includes('3 bị can') && /1 (lần|dòng) rà soát/.test(dialog), dialog);
      await page.getByRole('dialog').getByRole('button', { name: /Không xoá|Huỷ|Hủy/ }).click();
      await page.settle();
      s.check('after "Huỷ" nothing is deleted', !!(await entryOf(ctx, entry.id)));
      await page.keyboard.press('F3');
      await page.getByTestId('stay-delete-confirm').click();
      await page.waitForURL((url) => url.pathname === '/so-tam-dinh-chi', { timeout: 15000 }).catch(() => {});
      await page.settle(800);
      const notice = await ui.textOf(page.getByTestId('stay-list-notice'));
      s.check('a message says it was deleted and the screen is back on the list', /xo[áa]/i.test(notice) && new URL(page.url()).pathname === '/so-tam-dinh-chi', [notice, page.url()]);
      const after = await counts();
      s.check('the three numbers each go down by 1', after.active === before.active - 1 && after.unlinked === before.unlinked - 1 && after.caseTab === before.caseTab - 1, [before, after]);
      await ui.goList(page, 'tdc', searchQuery(entry.code, `&stdc_loai=CASE&stdc_status=${ALL_STATUSES}`));
      s.check('it is in no list, whatever the status', (await ui.rowOf(page, entry.id).count()) === 0);
      await page.goto(ui.entryUrl(entry.id));
      await page.settle(800);
      const gone = await ui.bodyText(page);
      s.check('its old address says in words it is not found, with a button back to the list', /không (tìm thấy|có)/i.test(gone) && /danh sách|quay lại/i.test(gone), gone.slice(0, 400));
    },
  },

  'SDC-07-11': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const attached = await linked(ctx, '0711', {});
      const restored = await linked(ctx, '0711PH', { status: 'RESTORED', restore: ['04/QĐ-PH-MAU', '2026-11-01'] });
      const page = await ctx.page('tt1');
      for (const [name, entry] of [['R-DO-1', attached], ['R-PH-CU', restored]]) {
        await open(ctx, page, entry.id);
        s.check(`${name}: no "Xoá" button`, !(await has(page, 'stay-delete')));
        await page.keyboard.press('F3');
        await page.waitForTimeout(400);
        s.check(`${name}: F3 does nothing`, !(await has(page, 'stay-delete-confirm')));
      }
      const remove = async (entry) => ctx.call('tt1', 'DELETE', `/stay-register/entries/${entry.id}?expectedUpdatedAt=${encodeURIComponent(await stampOf(ctx, 'tt1', entry.id))}`);
      const first = await remove(attached);
      s.check('deleting R-DO-1 is refused because it is attached to a record', refused(first) && /gắn|LINK/i.test(said(first)), said(first));
      const second = await remove(restored);
      // The server answers a code; its words are the product's translation of that code, which the screens show.
      const words = wordsOfCode(second.body?.error?.code);
      s.check('deleting R-PH-CU is refused, inviting to "Lưu trữ"', refused(second) && /lưu trữ/i.test(words), [said(second), words]);
      s.check('both entries are still there', !!(await entryOf(ctx, attached.id)) && !!(await entryOf(ctx, restored.id)));
      s.note(`refusals of a direct delete: ${first.body?.error?.code} / ${second.body?.error?.code}`);
    },
  },

  'SDC-07-12': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await unlinked(ctx, '0712', { source: 'EXCEL', status: 'EXPIRED', severity: 'IT_NGHIEM_TRONG', occurredOn: '1999-03-01', D: '2004-03-01', decisionDate: '1999-07-26', content: `Nội dung riêng của kịch bản 07-12 ${ui.uniq()}`, reviews: ['1999-09-01', '1999-10-01'] });
      const page = await ctx.page('qt');
      await open(ctx, page, entry.id);
      s.check('the expired entry has no plain "Xoá"', !(await has(page, 'stay-delete')));
      if (!s.check('qt sees "Xoá kèm dữ liệu"', await has(page, 'stay-purge'), await ui.textOf(page.getByTestId('stay-form')).then((t) => t.slice(0, 300)))) return;
      await page.getByTestId('stay-purge').first().click();
      await page.getByTestId('stay-purge-code').waitFor();
      const box = await ui.textOf(page.getByRole('dialog'));
      s.check('the box names the code and the 2 reviews that will be lost', box.includes(entry.code) && /2 lần rà soát/.test(box), box);
      const wrong = entry.code.slice(0, -1) + (entry.code.endsWith('1') ? '2' : '1');
      await page.getByTestId('stay-purge-code').fill(wrong);
      const disabled = await page.getByTestId('stay-purge-confirm').isDisabled();
      if (!disabled) await page.getByTestId('stay-purge-confirm').click();
      await page.settle(500);
      const said1 = await ui.textOf(page.getByRole('dialog'));
      s.check('a wrong code is refused with a message by the box, and the entry is still there', /(không|chưa) (khớp|đúng)/i.test(said1) && !!(await entryOf(ctx, entry.id)), [disabled, said1]);
      await page.getByTestId('stay-purge-code').fill(entry.code);
      await page.getByTestId('stay-purge-confirm').click();
      await page.waitForURL((url) => url.pathname === '/so-tam-dinh-chi', { timeout: 15000 }).catch(() => {});
      await page.settle(800);
      const notice = await ui.textOf(page.getByTestId('stay-list-notice'));
      s.check('it is deleted, a message says so and the screen is back on the list', !(await entryOf(ctx, entry.id)) && /xo[áa]/i.test(notice) && new URL(page.url()).pathname === '/so-tam-dinh-chi', [notice, page.url()]);
      await ui.goList(page, 'tdc', searchQuery(entry.code, `&stdc_status=${ALL_STATUSES}`));
      s.check('no list finds it', (await ui.rowOf(page, entry.id).count()) === 0);
      const audit = await ctx.q.many(`SELECT "action", "userId", "createdAt", "metadata" FROM "audit_logs" WHERE "subjectId" = $1 OR "metadata"::text LIKE $2 ORDER BY "createdAt" DESC`, [entry.id, `%${entry.code}%`]);
      const line = audit.find((a) => /PURGE|WITH_DATA|DELETE/i.test(a.action));
      s.check('the audit has a line of the delete with data: qt, the time and the code', !!line && line.userId === ui.L.userId('qt') && JSON.stringify(line.metadata).includes(entry.code), audit.slice(0, 3));
      s.check('the audit line holds no content of the file', !!line && !JSON.stringify(line.metadata).includes('Nội dung riêng'), line?.metadata);
      s.adapter('the audit log was read in the database');
    },
  },

  'SDC-07-13': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const free = await unlinked(ctx, '0713', { status: 'EXPIRED', severity: 'IT_NGHIEM_TRONG', occurredOn: '2019-01-01', D: '2024-01-01' });
      const attached = await linked(ctx, '0713PH', { status: 'RESTORED', restore: ['04/QĐ-PH-MAU', '2026-11-01'] });
      const tt = await ctx.page('tt1');
      await open(ctx, tt, free.id);
      s.check('tt1 does not see "Xoá kèm dữ liệu"', !(await has(tt, 'stay-purge')));
      const res = await direct(ctx, 'tt1', 'DELETE', free.id, '/with-data', { confirmCode: free.code });
      s.check('the direct call of tt1 is refused (403)', res.status === 403, said(res));
      s.check('R-K is still there', !!(await entryOf(ctx, free.id)));
      const qt = await ctx.page('qt');
      await open(ctx, qt, attached.id);
      s.check('qt: no "Xoá kèm dữ liệu" on an entry that was attached', !(await has(qt, 'stay-purge')));
      const admin = await direct(ctx, 'qt', 'DELETE', attached.id, '/with-data', { confirmCode: attached.code });
      s.check('qt: the direct call is refused and the entry stays', refused(admin) && !!(await entryOf(ctx, attached.id)), said(admin));
    },
  },

  'SDC-07-14': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const record = await caseWith(ctx, '0714', [['Phạm Văn Cảnh', 1985]]);
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1 WHERE "id" = $1`, [record.id]);
      const governed = await unlinked(ctx, '0714G', { case: record.id, kind: 'CASE', source: 'FROM_CASE', previous: 'DANG_DIEU_TRA', decisionNumber: `14-${ui.uniq()}/QĐ`, accused: [['Phạm Văn Cảnh', 1985, `${record.id}-s1`]] });
      const free = await unlinked(ctx, '0714X', { kind: 'CASE', source: 'EXCEL' });
      const incidentEntry = await linked(ctx, '0714I', {});
      const page = await ctx.page('cb1');
      await open(ctx, page, governed.id);
      await page.getByTestId('stay-edit').click();
      await page.settle();
      await tab(page, 'decision');
      const locked = async (field) => ({
        note: await ui.textOf(page.getByTestId(`stay-locked-${field}`)),
        readonly: await page.evaluate((f) => {
          const el = document.querySelector(`[data-testid="stay-${f}"]`);
          return !!el && (el.readOnly || el.disabled);
        }, field),
      });
      for (const field of ['decisionNumber', 'decisionDate', 'legalBasisClause', 'legalBasisContent']) {
        const got = await locked(field);
        s.check(`governed: "${field}" is read only with the note "Đổi bằng hành động pháp lý tại Vụ án"`, got.readonly && got.note === 'Đổi bằng hành động pháp lý tại Vụ án', got);
      }
      await tab(page, 'general');
      await page.getByTestId('stay-note').fill('Ghi chú đổi ở sổ');
      const status = await ui.pickTyped(page, 'stay-fileStatusId', 'Mất', 'Mất').catch((e) => ({ found: false, error: e.message }));
      await page.getByTestId('stay-save').click();
      await page.settle(800);
      const saved = await entryOf(ctx, governed.id);
      s.check('the note and the file status are edited and saved', saved.note === 'Ghi chú đổi ở sổ' && saved.fileStatusId === (await directory(ctx, 'STAY_FILE_STATUS', 'Mất')), [status, saved.note, await ui.textOf(page.getByTestId('stay-error'))]);
      const res = await direct(ctx, 'cb1', 'PATCH', governed.id, '', { decisionNumber: '999/QĐ' });
      s.check('the direct change of the decision number is refused and the number stays', refused(res) && (await entryOf(ctx, governed.id)).decisionNumber === governed.decisionNumber, said(res));
      for (const [name, entry] of [['R-XL-VA (no record)', free], ['R-DO-1 (Vụ việc)', incidentEntry]]) {
        await open(ctx, page, entry.id, { edit: true });
        await tab(page, 'decision');
        const got = [await locked('decisionNumber'), await locked('decisionDate'), await locked('legalBasisClause')];
        s.check(`${name}: the three cells can be edited`, got.every((g) => !g.readonly && !g.note), got);
      }
    },
  },

  'SDC-07-15': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      // Received after the day the scenario later moves the offence to (08/03/2019): an offence cannot follow its receipt.
      const entry = await linked(ctx, '0715', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', receivedOn: '2019-04-01', D: '2028-03-08' });
      const page = await ctx.page('cb1');
      await open(ctx, page, entry.id, { edit: true });
      await ui.pick(page, 'stay-severity', 'RAT_NGHIEM_TRONG');
      await page.getByTestId('stay-save').click();
      await page.settle(800);
      const first = await ctx.q.one(`SELECT "capDoToiPham"::text AS severity, to_char("ngayHetThoiHieuVV", 'YYYY-MM-DD') AS d FROM "incidents" WHERE "id" = $1`, [entry.record.id]);
      const stored1 = await entryOf(ctx, entry.id);
      s.check('after the save in the register: the Vụ việc is "Rất nghiêm trọng", limitation 08/03/2033, as the entry', first.severity === 'RAT_NGHIEM_TRONG' && first.d === '2033-03-08' && stored1.d === '2033-03-08', [first, stored1.d, await ui.textOf(page.getByTestId('stay-error'))]);
      await page.goto(`${ui.WEB}/vu-viec/${entry.record.id}/edit`);
      await page.getByTestId('register-link-banner').waitFor({ timeout: 90000 });
      await page.settle();
      const occurred = page.getByTestId('field-ngayXayRa');
      if (await occurred.count()) {
        await occurred.fill('2019-03-08');
        await occurred.blur();
        await page.getByTestId('btn-save-top').click();
        await page.settle(1500);
      } else s.notRun('change "Ngày xảy ra" on the form of the Vụ việc', 'the box of "Ngày xảy ra" was not found on the form');
      const second = await ctx.q.one(`SELECT to_char("ngayXayRa", 'YYYY-MM-DD') AS occurred, to_char("ngayHetThoiHieuVV", 'YYYY-MM-DD') AS d FROM "incidents" WHERE "id" = $1`, [entry.record.id]);
      await open(ctx, page, entry.id);
      const values = await B.formValues(page);
      await tab(page, 'limitation');
      const limitation = await ui.textOf(page.getByTestId('limitation-section'));
      s.check('after the save on the Vụ việc: the entry reads 08/03/2019 and the limitation 08/03/2034', /08\/03\/2019|2019-03-08/.test(values.occurredOn ?? '') && limitation.includes('08/03/2034') && second.d === '2034-03-08', [values.occurredOn, limitation.slice(0, 200), second]);
      await ui.goList(page, 'tdc', searchQuery(entry.code));
      const row = (await ui.table(page)).rows.find((r) => r.id === entry.id);
      s.check('the limitation of the list is the same day', !!row && Object.values(row.cells).join(' ').includes('08/03/2034'), row?.cells);
      await open(ctx, page, entry.id);
      await historyText(ctx, page);
      const kinds = await page.getByTestId('stay-history-row').allInnerTexts();
      s.check('the history has a line for the change made on the Vụ việc too (the day it happened)', kinds.some((t) => /Ngày xảy ra|08\/03\/2019/.test(t)), kinds.slice(0, 8));
    },
  },

  'SDC-07-16': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const empty = await incident(ctx, '0716A', { history: 'DANG_XAC_MINH' });
      const filled = await incident(ctx, '0716B', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-01-01' });
      const a = await unlinked(ctx, '0716A', { severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10' });
      const b = await unlinked(ctx, '0716B', { severity: 'RAT_NGHIEM_TRONG', occurredOn: '2015-05-05', D: '2030-05-05' });
      const page = await ctx.page('cb1');
      for (const [name, entry, record] of [['R-A', a, empty], ['R-B', b, filled]]) {
        await open(ctx, page, entry.id);
        await pickRecord(ctx, page, record);
        await confirmAttach(page);
        s.check(`${name} is attached`, await has(page, 'attach-done'), await ui.textOf(page.getByTestId('attach-error')));
        await closeDialog(page);
      }
      const incidentRow = (id) => ctx.q.one(`SELECT "capDoToiPham"::text AS severity, to_char("ngayXayRa", 'YYYY-MM-DD') AS occurred, to_char("ngayHetThoiHieuVV", 'YYYY-MM-DD') AS d FROM "incidents" WHERE "id" = $1`, [id]);
      const ra = await incidentRow(empty.id);
      const ea = await entryOf(ctx, a.id);
      s.check('(a) the Vụ việc takes "Nghiêm trọng", 10/10/2020; limitation 10/10/2030 on both', ra.severity === 'NGHIEM_TRONG' && ra.occurred === '2020-10-10' && ra.d === '2030-10-10' && ea.d === '2030-10-10', [ra, ea.severity, ea.occurred, ea.d]);
      const rb = await incidentRow(filled.id);
      const eb = await entryOf(ctx, b.id);
      s.check('(b) R-B follows the record: "Ít nghiêm trọng", 01/01/2022; limitation 01/01/2027 on both', eb.severity === 'IT_NGHIEM_TRONG' && eb.occurred === '2022-01-01' && eb.d === '2027-01-01' && rb.d === '2027-01-01' && rb.severity === 'IT_NGHIEM_TRONG', [rb, eb.severity, eb.occurred, eb.d]);
      await open(ctx, page, b.id);
      const text = JSON.stringify(await B.formValues(page)) + (await ui.textOf(page.getByTestId('stay-form')));
      s.check('(b) no box still shows the old values of R-B (Rất nghiêm trọng, 05/05/2015)', !/05\/05\/2015|2015-05-05/.test(text) && !/"severity":"Rất nghiêm trọng/.test(text), text.match(/.{40}(05\/05\/2015|2015-05-05|Rất nghiêm trọng).{40}/g));
      for (const [name, entry, day] of [['R-A', a, '10/10/2030'], ['R-B', b, '01/01/2027']]) {
        await ui.goList(page, 'tdc', searchQuery(entry.code));
        const row = (await ui.table(page)).rows.find((r) => r.id === entry.id);
        s.check(`${name}: the limitation of the list is ${day}`, !!row && Object.values(row.cells).join(' ').includes(day), row?.cells);
      }
    },
  },

  'SDC-07-17': {
    run: async (s, ctx) => {
      const taken = await allowDeletes(ctx);
      try {
        await deleteRefusals(s, ctx);
      } finally {
        await taken();
      }
    },
  },

  'SDC-07-18': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await linked(ctx, '0718', { diverges: true }, { status: 'DA_GIAI_QUYET' });
      const statusLines = () => ctx.q.count(`SELECT count(*) n FROM "incident_status_history" WHERE "incidentId" = $1`, [entry.record.id]);
      const lines = await statusLines();
      const tt = await ctx.page('tt1');
      await open(ctx, tt, entry.id);
      const flag = await ui.textOf(tt.getByTestId('stay-diverges'));
      s.check('R-LECH shows the flag "Lệch với hồ sơ gốc"', /Lệch với hồ sơ gốc/.test(flag), flag);
      let refusal = '';
      if (await has(tt, 'stay-restore')) {
        await tt.getByTestId('stay-restore').click();
        await tt.getByTestId('restore-dialog').waitFor();
        if (await has(tt, 'restore-decision-number')) {
          await tt.getByTestId('restore-decision-number').fill('40/QĐ');
          await tt.getByTestId('restore-decision-date').fill('2026-09-01');
          await tt.getByTestId('restore-basis').fill('Căn cứ phục hồi của kịch bản');
          await tt.getByTestId('btn-restore-confirm').click();
          await tt.settle(800);
        }
        refusal = await ui.textOf(tt.getByTestId('restore-dialog'));
        await tt.keyboard.press('Escape');
      } else refusal = await ui.textOf(tt.getByTestId('stay-form'));
      s.check('"Phục hồi" is refused, naming the status "Đã giải quyết" and inviting an administrator to "Đóng do đối soát"', /Đã giải quyết/.test(refusal) && /Đóng do đối soát/.test(refusal) && (await entryOf(ctx, entry.id)).status === 'ACTIVE', refusal.slice(0, 700));
      await open(ctx, tt, entry.id);
      s.check('tt1 does not see "Đóng do đối soát"', !(await has(tt, 'stay-reconcile')));
      const qt = await ctx.page('qt');
      await open(ctx, qt, entry.id);
      const blank = await lifecycle(ctx, qt, 'reconcile', '');
      s.check('qt: without a reason it is stopped', /lý do/i.test(blank.dialog) && (await entryOf(ctx, entry.id)).status === 'ACTIVE', blank.dialog);
      const reason = 'hồ sơ đã giải quyết theo QĐ 40/QĐ ngày 01/09/2026, bản ghi không được đóng lúc đó';
      await qt.getByTestId('stay-lifecycle-reason').fill(reason);
      await qt.getByTestId('stay-lifecycle-confirm').click();
      await qt.settle(800);
      await open(ctx, qt, entry.id);
      s.check('with a reason the entry is "Đóng do đối soát" and the flag is gone', (await entryOf(ctx, entry.id)).status === 'RECONCILED' && !(await has(qt, 'stay-diverges')), await ui.textOf(qt.getByTestId('stay-diverges')));
      const history = await historyText(ctx, qt);
      s.check('the reason is in the tab "Lịch sử"', history.includes(reason), history.slice(0, 400));
      s.check('the Vụ việc stays "Đã giải quyết" with no new status line', (await ctx.q.incident(entry.record.code)).status === 'DA_GIAI_QUYET' && (await statusLines()) === lines);
    },
  },

  'SDC-07-19': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await unlinked(ctx, '0719', {});
      const page = await ctx.page('cb1');
      await open(ctx, page, entry.id, { edit: true });
      await page.getByTestId('stay-assignedTeamId-trigger').click();
      const search = page.getByTestId('stay-assignedTeamId-search');
      if (await search.count()) await search.fill('so 2');
      await page.settle(300);
      const offered = (await page.locator('[data-testid^="stay-assignedTeamId-option-"]').allInnerTexts()).map(ui.clean);
      s.check('the box does not list "Tổ công tác Số 2"', !offered.some((t) => t === ui.L.TEAMS.t2.name), offered);
      await page.keyboard.press('Escape');
      const picked = await ui.pickTyped(page, 'stay-assignedTeamId', 'Nhom 1', ui.L.TEAMS.t1n.name);
      s.check('the sub-team of T1 can be chosen (typed without accents)', picked.found, picked.offered);
      await page.getByTestId('stay-save').click();
      await page.settle(800);
      const custody = await ctx.q.one(`SELECT "assignedTeamId" FROM "stay_entries" WHERE "id" = $1`, [entry.id]);
      await open(ctx, page, entry.id);
      const values = await B.formValues(page);
      s.check('the move to T1N is saved and shown', custody.assignedTeamId === ui.L.TEAMS.t1n.id && (values.assignedTeamId ?? '').includes(ui.L.TEAMS.t1n.name), [custody, values.assignedTeamId, await ui.textOf(page.getByTestId('stay-error'))]);
      const res = await direct(ctx, 'cb1', 'PATCH', entry.id, '', { assignedTeamId: ui.L.TEAMS.t2.id });
      const now = await entryOf(ctx, entry.id);
      s.check('the direct change to T2 is refused in words and the unit stays T1N', refused(res) && now.assignedTeamId === ui.L.TEAMS.t1n.id, [said(res), now.assignedTeamId]);
    },
  },

  'SDC-07-20': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      // Received before the new decision day, so moving the decision to 2025 is a lawful change.
      const entry = await unlinked(ctx, '0720', { decisionDate: '2026-03-03', receivedOn: '2025-01-10' });
      const page = await ctx.page('cb1');
      const address = ui.entryUrl(entry.id);
      await open(ctx, page, entry.id, { edit: true });
      await tab(page, 'decision');
      const box = page.getByTestId('stay-decisionDate');
      await box.fill('2025-03-03');
      await box.blur();
      await page.getByTestId('stay-save').click();
      await page.settle(800);
      const saved = await entryOf(ctx, entry.id);
      s.check('the decision day is 03/03/2025', saved.decided === '2025-03-03', [saved.decided, await ui.textOf(page.getByTestId('stay-error'))]);
      s.check('the code is unchanged', saved.code === entry.code && /^TDC-2026-/.test(saved.code), [entry.code, saved.code]);
      await page.goto(address);
      await page.getByTestId('stay-form').waitFor({ timeout: 90000 });
      await page.settle();
      const title = await ui.textOf(page.getByTestId('stay-form'));
      s.check('the copied address opens the same entry, under the same code', title.includes(entry.code), title.slice(0, 200));
      await ui.goList(page, 'tdc', searchQuery(entry.code));
      const row = (await ui.table(page)).rows.find((r) => r.id === entry.id);
      s.check('the list shows the same code', !!row && Object.values(row.cells).join(' ').includes(entry.code), row?.cells);
      // The export buttons of the list sit in the filter panel.
      const toggle = page.getByTestId('list-page-shell-filter-toggle');
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      const file = await ui.download(page, () => page.getByTestId('stay-export-list').click(), 'sdc-07-20');
      const cells = JSON.stringify(await ui.readWorkbook(file.path));
      s.check('the exported file has the same code and the new day', cells.includes(entry.code) && cells.includes('03/03/2025'), cells.slice(0, 400));
    },
  },

  'SDC-07-21': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const { t1n, t2 } = ui.L.TEAMS;
      const own = await linked(ctx, '0721', { team: 't1n', officer: 'cbn' });
      const list = (teamId) => ctx.q.many(`SELECT "id" FROM "stay_entries" WHERE "assignedTeamId" = $1 AND "register"::text = 'SUSPENSION' ORDER BY "id"`, [teamId]).then((r) => r.map((x) => x.id));
      const before = { t1n: await list(t1n.id), t2: await list(t2.id) };
      const ld = await ctx.page('ld');
      const filtered = async (teamId) => {
        await ui.goList(ld, 'tdc', `?stdc_don_vi=${teamId}`);
        return ui.total(ld);
      };
      const seen = { t2: await filtered(t2.id) };
      const qt = await ctx.page('qt');
      const openTeams = async () => {
        await qt.goto(`${ui.WEB}/to-nhom`);
        await qt.getByTestId('team-action-delete-uat-t1').waitFor({ timeout: 90000 });
        await qt.settle();
      };
      await openTeams();
      if (!(await has(qt, `team-action-merge-${t1n.id}`)))
        await qt.getByTestId(`team-action-delete-${ui.L.TEAMS.t1.id}`).locator('xpath=ancestor::div[contains(@class,"border-b")][1]').locator('button').first().click();
      await qt.getByTestId(`team-action-merge-${t1n.id}`).click();
      await qt.getByTestId('team-merge-target').selectOption(t2.id);
      await qt.getByTestId('team-merge-preview').click();
      await qt.getByTestId('team-merge-summary').waitFor();
      const summary = await ui.textOf(qt.getByTestId('team-merge-summary'));
      s.note(`preview of the team merge: ${summary.slice(0, 300)}`);
      await qt.getByTestId('team-merge-confirm').click();
      await qt.getByTestId('team-merge-done').waitFor({ timeout: 60000 });
      let merged = true;
      try {
        const now = { t1n: await list(t1n.id), t2: await list(t2.id) };
        s.check(`the ${before.t1n.length} entries of T1N are now of T2`, before.t1n.length >= 5 && now.t1n.length === 0 && before.t1n.every((id) => now.t2.includes(id)), [before.t1n.length, now.t1n.length]);
        const after = await filtered(t2.id);
        s.check(`ld: the filter on T2 counts exactly ${before.t1n.length} more`, after - seen.t2 === before.t1n.length, [seen.t2, after]);
        await open(ctx, ld, own.id);
        const values = await B.formValues(ld);
        s.check('ld: R-T1N opens with unit T2', (values.assignedTeamId ?? '').includes(t2.name), values.assignedTeamId);
        const tt = await ctx.page('tt2');
        await ui.goList(tt, 'tdc', searchQuery(own.code));
        s.check('tt2 sees R-T1N in the list', (await ui.rowOf(tt, own.id).count()) === 1);
        await openTeams();
        await qt.locator('[data-testid^="team-merge-undo-"]').first().click();
        await qt.getByTestId('team-merge-undo-result').waitFor({ timeout: 60000 }).catch(() => {});
        await qt.settle(800);
        merged = false;
        const back = { t1n: await list(t1n.id), t2: await list(t2.id) };
        s.check('after the undo the entries are back on T1N', JSON.stringify(back.t1n) === JSON.stringify(before.t1n), [before.t1n.length, back.t1n.length]);
        s.check('the number of T2 is back', (await filtered(t2.id)) === seen.t2);
        await ui.goList(tt, 'tdc', searchQuery(own.code));
        s.check('tt2 does not see R-T1N any more', (await ui.rowOf(tt, own.id).count()) === 0);
      } finally {
        if (merged) s.note('the team merge was left applied: the undo step did not run');
      }
    },
  },

  'SDC-07-22': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const { t1, t1n } = ui.L.TEAMS;
      const entry = await linked(ctx, '0722', { team: 't1n', officer: 'cbn' });
      const qt = await ctx.page('qt');
      await qt.goto(`${ui.WEB}/to-nhom`);
      await qt.getByTestId(`team-action-delete-${t1.id}`).waitFor({ timeout: 90000 });
      if (!(await has(qt, `team-action-deactivate-${t1n.id}`)))
        await qt.getByTestId(`team-action-delete-${t1.id}`).locator('xpath=ancestor::div[contains(@class,"border-b")][1]').locator('button').first().click();
      await qt.getByTestId(`team-action-deactivate-${t1n.id}`).click();
      await qt.settle(800);
      try {
        const state = await ctx.q.one(`SELECT "isActive" FROM "teams" WHERE "id" = $1`, [t1n.id]);
        s.check('the team is deactivated', state.isActive === false, state);
        await ui.goList(qt, 'tdc', searchQuery(entry.code));
        const row = (await ui.table(qt)).rows.find((r) => r.id === entry.id);
        s.check(`the column "Đơn vị lưu giữ" reads "${t1n.name} (đã ngừng)"`, !!row && Object.values(row.cells).join(' | ').includes(`${t1n.name} (đã ngừng)`), row?.cells);
        await open(ctx, qt, entry.id, { edit: true });
        await qt.getByTestId('stay-note').fill('Ghi chú đổi khi tổ đã ngừng');
        await qt.getByTestId('stay-save').click();
        await qt.settle(800);
        const cell = await ui.textOf(qt.getByTestId('stay-field-assignedTeamId'));
        const stored = await entryOf(ctx, entry.id);
        s.check('the save is stopped with a message by "Đơn vị lưu giữ" asking for an active team', /đang hoạt động/i.test(cell) && stored.note !== 'Ghi chú đổi khi tổ đã ngừng', [cell, await ui.textOf(qt.getByTestId('stay-errors')), await ui.textOf(qt.getByTestId('stay-error')), stored.note]);
        s.check('the typed note is still there', (await qt.getByTestId('stay-note').inputValue()) === 'Ghi chú đổi khi tổ đã ngừng');
        await qt.getByTestId('stay-assignedTeamId-trigger').click();
        const offered = await qt.locator('[data-testid^="stay-assignedTeamId-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
        s.check('the box does not list T1N', !offered.some((id) => id.endsWith(`-option-${t1n.id}`)), offered.length);
        await qt.keyboard.press('Escape');
        const picked = await ui.pickTyped(qt, 'stay-assignedTeamId', t1.name, t1.name);
        await qt.getByTestId('stay-save').click();
        await qt.settle(800);
        const after = await entryOf(ctx, entry.id);
        s.check('with T1 chosen it saves', picked.found && after.assignedTeamId === t1.id && after.note === 'Ghi chú đổi khi tổ đã ngừng', [after.assignedTeamId, after.note, await ui.textOf(qt.getByTestId('stay-error'))]);
      } finally {
        await ctx.pg.query(`UPDATE "teams" SET "isActive" = true, "status" = 'ACTIVE' WHERE "id" = $1`, [t1n.id]);
      }
    },
  },

  'SDC-07-23': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const record = await caseWith(ctx, '0723', []);
      const entry = await unlinked(ctx, '0723', { case: record.id, kind: 'CASE', source: 'FROM_CASE', previous: 'DANG_DIEU_TRA' });
      const page = await ctx.page('cb1');
      await open(ctx, page, entry.id);
      await tab(page, 'accused');
      const panel = await ui.textOf(page.getByTestId('stay-panel-accused'));
      s.check('the tab "Bị can" says "Chưa xác định bị can"', panel.includes('Chưa xác định bị can'), panel);
      await page.getByTestId('stay-edit').click();
      await page.settle();
      await tab(page, 'general');
      await page.getByTestId('stay-note').fill('Lưu không có bị can');
      await page.getByTestId('stay-save').click();
      await page.settle(800);
      const saved = await entryOf(ctx, entry.id);
      s.check('it saves with no accused', saved.note === 'Lưu không có bị can', [saved.note, await ui.textOf(page.getByTestId('stay-errors')), await ui.textOf(page.getByTestId('stay-error'))]);
      await ui.goList(page, 'tdc', searchQuery(entry.code, '&stdc_loai=CASE'));
      const table = await ui.table(page);
      const row = table.rows.find((r) => r.id === entry.id);
      const header = table.headers.find((h) => /bị can/i.test(h));
      s.check('the column "Số bị can" of the list reads 0', !!row && !!header && /^0\b/.test(row.cells[header]), [header, row?.cells]);
    },
  },

  'SDC-07-24': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const target = await linked(ctx, '0724T', { decisionNumber: `145-${tag}/QĐ`, severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14' });
      const source = await unlinked(ctx, '0724E', { source: 'EXCEL', decisionNumber: `145-${tag}/QĐ-TĐC`, note: 'sổ giấy trang 14' });
      await ctx.pg.query(`UPDATE "stay_entries" SET "fileStatusId" = $2 WHERE "id" = $1`, [source.id, await directory(ctx, 'STAY_FILE_STATUS', 'Kiểm diện')]);
      const page = await ctx.page('tt1');
      await open(ctx, page, source.id);
      await pickRecord(ctx, page, target.record);
      await confirmAttach(page, true);
      await closeDialog(page);
      const edit = await direct(ctx, 'cb1', 'PATCH', target.id, '', { note: 'sổ giấy trang 14, đã đối chiếu', fileStatusId: await directory(ctx, 'STAY_FILE_STATUS', 'Mất') });
      if (!s.check('cb1 edits the target after the merge', edit.status < 300, said(edit))) return;
      s.adapter('the edit of cb1 between the merge and the un-merge was made through the server');
      const copies = { target: await copyOf(ctx, target.id), source: await copyOf(ctx, source.id) };
      await open(ctx, page, source.id);
      let words = '';
      if (await has(page, 'stay-unmerge')) words = (await lifecycle(ctx, page, 'unmerge')).dialog;
      else words = `no "Bỏ gộp" is offered on the screen, so the person reads no refusal; the screen says: ${(await ui.textOf(page.getByTestId('stay-form'))).slice(0, 300)}`;
      s.check('"Bỏ gộp" is refused: the target changed since the merge, naming the cells "Ghi chú" and "Tình trạng hồ sơ"', /đã (thay )?đổi/.test(words) && /Ghi chú/.test(words) && /Tình trạng hồ sơ/.test(words), words.slice(0, 700));
      const res = await direct(ctx, 'tt1', 'POST', source.id, '/unmerge', { reason: 'UAT SDC-07-24' });
      s.check('the direct un-merge is refused for the same reason', refused(res) && /TARGET_CHANGED/.test(said(res)), said(res));
      s.check('R-E is still "Đã gộp" and points to R-DO-1', (await entryOf(ctx, source.id)).mergedIntoId === target.id && (await entryOf(ctx, source.id)).status === 'MERGED');
      s.check('both entries keep every cell as copied', differences(copies.target, await copyOf(ctx, target.id)).length === 0 && differences(copies.source, await copyOf(ctx, source.id)).length === 0);
      for (const id of [source.id, target.id]) {
        await open(ctx, page, id);
        await historyText(ctx, page);
        const kinds = await page.getByTestId('stay-history-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
        s.check('no un-merge line in the history', !kinds.includes('UNMERGE'), kinds);
      }
    },
  },

  'SDC-07-25': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      // Received after the day the scenario later moves the offence to (08/03/2019): an offence cannot follow its receipt.
      const values = { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', receivedOn: '2019-04-01', D: '2028-03-08' };
      const ended = await linked(ctx, '0725P', { ...values, status: 'RESTORED', restore: ['05/QĐ-PH-MAU', '2026-12-08'] });
      const active = await linked(ctx, '0725K', values);
      const before = await entryOf(ctx, ended.id);
      const changes = () => ctx.q.count(`SELECT count(*) n FROM "stay_entry_changes" WHERE "entryId" = $1`, [ended.id]);
      const lines = await changes();
      const page = await ctx.page('cb1');
      const changeRecord = async (record) => {
        const current = data(await ctx.call('cb1', 'GET', `/incidents/${record.id}`));
        return ctx.call('cb1', 'PUT', `/incidents/${record.id}`, { capDoToiPham: 'RAT_NGHIEM_TRONG', ngayXayRa: '2019-03-08', expectedUpdatedAt: current?.updatedAt });
      };
      const first = await changeRecord(ended.record);
      const second = await changeRecord(active.record);
      s.adapter('the two changes on the Vụ việc were sent to the server by the request the form sends');
      const incidentOf = (id) => ctx.q.one(`SELECT "capDoToiPham"::text AS severity, to_char("ngayXayRa", 'YYYY-MM-DD') AS occurred FROM "incidents" WHERE "id" = $1`, [id]);
      const vvP = await incidentOf(ended.record.id);
      s.check('VV-P saves and holds "Rất nghiêm trọng", 08/03/2019', vvP.severity === 'RAT_NGHIEM_TRONG' && vvP.occurred === '2019-03-08', [vvP, said(first)]);
      const kept = await entryOf(ctx, ended.id);
      s.check('R-PH-1 still holds "Nghiêm trọng", 08/03/2018, limitation 08/03/2028', kept.severity === 'NGHIEM_TRONG' && kept.occurred === '2018-03-08' && kept.d === '2028-03-08', [before.d, kept.severity, kept.occurred, kept.d]);
      await ui.goList(page, 'tdc');
      await page.getByTestId('stay-card-restored').click();
      await ui.listReady(page);
      await open(ctx, page, ended.id);
      const shown = await B.formValues(page);
      await tab(page, 'limitation');
      const limitation = await ui.textOf(page.getByTestId('limitation-section'));
      s.check('the screen shows the values kept at the end', /Nghiêm trọng/.test(shown.severity ?? '') && !/Rất/.test(shown.severity ?? '') && /08\/03\/2018|2018-03-08/.test(shown.occurredOn ?? '') && limitation.includes('08/03/2028'), [shown.severity, shown.occurredOn, limitation.slice(0, 160)]);
      s.check('the history has no new line', (await changes()) === lines, [lines, await changes()]);
      const followed = await entryOf(ctx, active.id);
      const vvK = await ctx.q.one(`SELECT to_char("ngayHetThoiHieuVV", 'YYYY-MM-DD') AS d FROM "incidents" WHERE "id" = $1`, [active.record.id]);
      s.check('R-KHONG-MAU follows its record: "Rất nghiêm trọng", 08/03/2019, limitation 08/03/2034 on both', followed.severity === 'RAT_NGHIEM_TRONG' && followed.occurred === '2019-03-08' && followed.d === '2034-03-08' && vvK.d === '2034-03-08', [followed.severity, followed.occurred, followed.d, vvK.d, said(second)]);
      await open(ctx, page, ended.id, { edit: true });
      const disabled = await page.getByTestId('stay-severity-trigger').isDisabled().catch(() => true);
      s.check('on R-PH-1 the box "Phân loại" is locked', disabled);
    },
  },
};

module.exports = {
  PREPARE: B.ownNamesUnique,
  SCENARIOS,
  // The fault: the entry R-HTH is put back in force, so "Lưu trữ" must be missing on it and SDC-07-09 must go red.
  SEEDED_FAULT: {
    break: (ctx) => ctx.pg.query(`UPDATE "stay_entries" SET "status" = 'RECONCILED', "archivedAt" = now() WHERE "id" = 'uat-e-R-HTH'`),
    restore: (ctx) => ctx.pg.query(`UPDATE "stay_entries" SET "status" = 'EXPIRED', "archivedAt" = NULL WHERE "id" = 'uat-e-R-HTH'`),
  },
};
