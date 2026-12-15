/**
 * Group 11 — regression and the read-only cells of the case and incident forms (uat/approved/11-hoi-quy).
 *
 * The regression scenarios compare the system after the deployment with the control snapshot taken before the registers
 * were built (uat/run/so-tdc-baseline/results). The figures are produced by `m2-regression.cjs`: the base code and the
 * current code (after the new migrations and the load tool) read the SAME data, a copy of the control database, for the
 * reports, the cards and the data scope; the baseline script runs again on the current code for the scenarios that act
 * on records. They are read through the requests the screens make, so those results are "PASS (adapter)" at best.
 */
const fs = require('node:fs');
const path = require('node:path');
const B = require('./lane-b3-lib.cjs');
const B2 = require('./lane-b2-lib.cjs');

const BEFORE = path.join(__dirname, '../../../uat/run/so-tdc-baseline/results');
const AFTER = path.join(__dirname, '../ket-qua/regression-after.json');
const ADAPTER = 'the two runs are compared through the requests the screens make (m2-regression.cjs); no production copy exists, the data are those of the control run, read by the base code before and by the current code after';

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
/** The snapshot before the deployment and the figures after it, or null when the second run was not made. */
function runs(s) {
  if (!fs.existsSync(AFTER)) {
    s.notRun('the second run, after the deployment', 'ket-qua/regression-after.json is missing: run node tools/uat-so-tdc/m2-regression.cjs');
    return null;
  }
  const after = readJson(AFTER);
  if (!after.old || !after.fresh || !after.copy) {
    s.notRun('the second run, after the deployment', 'ket-qua/regression-after.json does not hold all of its three parts');
    return null;
  }
  s.adapter(ADAPTER);
  return { before: readJson(path.join(BEFORE, 'snapshot.json')), after };
}

/** Without what differs between any two runs: ids, stamps, the random tag of a run, codes drawn from a counter. */
const NOISE = /^(id|ids|.*Id|createdAt|updatedAt|generatedAt|code|caseCode|at|pausedSince|shiftMs|lower|upper|dueBefore|dueAfter)$/;
const plain = (value) => {
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k, v]) => !NOISE.test(k) && v !== null).map(([k, v]) => [k, plain(v)]));
  if (typeof value !== 'string') return value;
  // An answer recorded as text holds the same ids and stamps as the fields above (and may be cut in the middle of one).
  const text = value.replace(/"(createdAt|updatedAt)":"[^"]*("|$)/g, '"$1":"AT"').replace(/\bcm[a-z0-9]{6,23}\b/g, 'ID');
  return text.replace(/sdc-[0-9a-f]{8}|(?<=[-\s(])[0-9a-f]{8}\b/g, 'RUN');
};
/** The paths at which two values differ, with both sides. */
function differences(a, b, at = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object') return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differences(a[k], b[k], `${at}.${k}`));
  return [{ at, before: a, after: b }];
}
const same = (s, name, before, after) => {
  const found = differences(plain(before), plain(after));
  return s.check(name, before !== undefined && !found.length, before === undefined ? 'the control run has no such figure' : found.slice(0, 12));
};

/** A TĐC report without its rows by reason (2.x of the period, 5.6.x of the closing stock): those are what SDC-11-02 changes. */
const withoutReasonRows = (report) => (report?.body?.rows ? { ...report, body: { ...report.body, rows: report.body.rows.filter((r) => !/^(2|5\.6)\.\d/.test(r.rowKey)) } } : report);
/** The totals of the two parts grouped by reason: every period, both reports. */
const reasonTotals = (reports) => Object.entries(reports ?? {}).flatMap(([period, of]) => ['tdac-vu-an', 'tdac-vu-viec'].flatMap((name) => (of[name]?.body?.rows ?? []).filter((r) => r.rowKey === '2' || r.rowKey === '5').map((r) => `${period} ${name} ${r.rowKey}=${r.total}`)));
const allReports = (reports, strip) => Object.fromEntries(Object.entries(reports ?? {}).map(([period, of]) => [period, Object.fromEntries(Object.entries(of).map(([name, r]) => [name, strip ? withoutReasonRows(r) : r]))]));

const day = (iso) => iso.split('-').reverse().join('/');

/** A suspended case with the values of the old cells, by the set-up the control run used. */
async function caseWithValues(ctx, label, values, over = {}) {
  const code = `VA-${label}-${ctx.ui.uniq()}`;
  const id = await ctx.ui.fixture(ctx, (S) => S.legalCase(ctx.pg, code, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', ...over }));
  await ctx.pg.query(
    `UPDATE "cases" SET "soQuyetDinhTamDinhChi" = $2, "ngayTamDinhChi" = $3::date, "canCuTamDinhChiVuAn" = $4, "ngayHetThoiHieu" = $5::date,
            "lyDoTamDinhChiVuAn" = ARRAY['CHUA_XAC_DINH_BI_CAN']::"ly_do_tam_dinh_chi_vu_an"[], "soLanTamDinhChi" = 1 WHERE "id" = $1`,
    [id, values.so, values.ngay, values.canCu, values.hetThoiHieu],
  );
  // The case sample takes no team or officer of its own: it always makes a case of T1.
  if (over.team) await ctx.pg.query(`UPDATE "cases" SET "assignedTeamId" = $2, "investigatorId" = $3 WHERE "id" = $1`, [id, ctx.ui.L.TEAMS[over.team].id, ctx.ui.L.userId(over.officer)]);
  return { id, code };
}

async function openTab(page, url, tabName) {
  await page.goto(url);
  const tab = page.getByRole('button', { name: tabName, exact: true }).or(page.getByRole('tab', { name: tabName, exact: true })).first();
  await tab.waitFor({ timeout: 90000 });
  await page.settle();
  await tab.click();
  await page.settle();
}
const cellText = (ctx, page, field) => ctx.ui.textOf(page.locator(`[data-testid="field-${field}"]:visible`).first());
/** True when the cell of the register is there, locked: its wrapper holds nothing a person can type in or choose. */
const locked = (page, field) =>
  page.locator(`[data-testid="register-owned-${field}"]:visible`).first().evaluate((el) => !el.querySelector('input, textarea, select, button, [contenteditable="true"]'), undefined, { timeout: 5000 }).catch(() => false);

const CASE_CELLS = ['soQuyetDinhTamDinhChi', 'ngayTamDinhChi', 'canCuTamDinhChiVuAn', 'lyDoTamDinhChiVuAn', 'ngayHetThoiHieu', 'soQuyetDinhPhucHoi', 'ngayPhucHoi', 'canCuPhucHoiVuAn'];
const INCIDENT_CELLS = ['soQuyetDinhTamDinhChiVV', 'ngayTamDinhChiVV', 'canCuTamDinhChi', 'lyDoTamDinhChiVuViec', 'ngayHetThoiHieuVV', 'soQuyetDinhPhucHoiVV', 'ngayPhucHoiVV'];
/** Captions of the cells a person can still type in on the open tab. */
const editableCaptions = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('input:not([type="hidden"]), textarea, select')]
      .filter((el) => el.offsetParent !== null && !el.readOnly && !el.disabled)
      .map((el) => (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent) || el.closest('div')?.parentElement?.querySelector('label')?.textContent || '')
      .map((t) => t.trim()),
  );
const saveForm = async (page) => {
  await page.getByRole('button', { name: /^(Lưu|Cập nhật)/ }).first().click();
  await page.settle(2000);
};

const SCENARIOS = {
  'SDC-11-01': {
    run: async (s, ctx) => {
      const r = runs(s);
      if (!r) return;
      const { old, copy } = r.after;
      const statuses = [old.before, copy.after].flatMap((m) => Object.entries(m.reports).flatMap(([period, of]) => Object.entries(of).map(([name, x]) => [period, name, x.status])));
      s.check('every report opens without an error before and after the deployment', statuses.length === 32 && statuses.every((x) => x[2] === 200), statuses.filter((x) => x[2] !== 200));
      same(s, 'the same data give the same figures after the deployment and the load, outside the rows by reason', allReports(old.before.reports, true), allReports(copy.after.reports, true));
      same(s, 'the load tool changes no figure of the reports', copy.beforeLoad.reports, copy.after.reports);
      s.check('the load tool really wrote entries', copy.load.code === 0 && copy.load.entries > 0, copy.load);
      s.check('the monthly package of 11/2026 can be built before and after the deployment', old.before.monthly.status === 200 && copy.after.monthly.status === 200, [old.before.monthly, copy.after.monthly]);
      same(s, 'the monthly package of 11/2026 gives the same figures after the deployment and the load', old.before.monthly, copy.after.monthly);
      const [was, now] = [reasonTotals(old.before.reports), reasonTotals(copy.after.reports)];
      s.check('the totals of the parts grouped by reason do not change', was.length > 0 && JSON.stringify(was) === JSON.stringify(now), [was, now]);
    },
  },

  'SDC-11-02': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const A = 'CHUA_XAC_DINH_BI_CAN';
      const Bb = 'BI_CAN_BENH_TAM_THAN';
      // A month of its own, so that only the three cases of the scenario are counted.
      await ctx.pg.query(`UPDATE "cases" SET "ngayTamDinhChi" = NULL WHERE "caseCode" LIKE 'VA-1102-%'`);
      await ctx.pg.query(`DELETE FROM "case_status_history" WHERE "caseId" IN (SELECT "id" FROM "cases" WHERE "caseCode" LIKE 'VA-1102-%')`);
      for (const [name, reasons] of [['X', [A]], ['Y', [Bb]], ['Z', [A, Bb]]]) {
        const code = `VA-1102-${name}-${ui.uniq()}`;
        const id = await ui.fixture(ctx, (S) => S.legalCase(ctx.pg, code, { severity: 'NGHIEM_TRONG', occurredOn: '2015-01-05' }));
        await ctx.pg.query(`UPDATE "cases" SET "ngayTamDinhChi" = DATE '2019-06-10', "lyDoTamDinhChiVuAn" = $2::"ly_do_tam_dinh_chi_vu_an"[] WHERE "id" = $1`, [id, reasons]);
        // The report counts the decisions of a period from the status history, which the application writes on suspension.
        await ctx.pg.query(`INSERT INTO "case_status_history" ("id", "caseId", "fromStatus", "toStatus", "changedAt") VALUES (gen_random_uuid()::text, $1, 'DANG_DIEU_TRA', 'TAM_DINH_CHI', '2019-06-10T03:00:00Z')`, [id]);
      }
      const page = await ctx.page('qt');
      await page.goto(`${ui.WEB}/reports/tdac`);
      await page.getByRole('button', { name: 'Vụ án TĐC', exact: true }).click();
      const days = page.locator('input[type="date"]');
      await days.nth(0).fill('2019-06-01');
      await days.nth(1).fill('2019-06-30');
      await page.getByRole('button', { name: 'Xem trước' }).click();
      await page.locator('table tbody tr').first().waitFor({ timeout: 60000 });
      await page.settle(800);
      const rows = await page.locator('table tbody tr').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('td')].map((td) => td.textContent.trim())));
      const reasons = rows.filter((c) => /^2\.\d/.test(c[0] ?? '') && Number(c[2]) > 0);
      s.check('the part grouped by reason has exactly two groups with a case', reasons.length === 2, reasons.length ? reasons : rows.slice(0, 12));
      s.check('each of the two groups counts 2 (X and Z; Y and Z)', reasons.length === 2 && reasons.every((c) => c[2] === '2'), reasons);
      s.check('the groups are named in words, never by a code and never as a pair "{A,B}"', reasons.length === 2 && reasons.every((c) => /[a-zà-ỹ] [a-zà-ỹ]/i.test(c[1]) && !/[{}]|[A-Z]_[A-Z]/.test(c[1])), reasons.map((c) => c[1]));
      s.check('the decisions of the period are 3', rows.find((c) => c[0] === '2')?.[2] === '3', rows.slice(0, 4));
    },
  },

  'SDC-11-07': {
    run: async (s, ctx) => {
      const r = runs(s);
      if (!r) return;
      const [before, after] = [r.before['SDC-11-07'], r.after.fresh.snapshot['SDC-11-07']];
      same(s, 'the action goes submitted, approved, executed on the first case and rejected on the second, as before', before, after);
      s.check('the two registers hold nothing of the two cases', r.after.fresh.stayOf?.['11-07'] === 0, r.after.fresh.stayOf);
      s.check('a rejected action changes nothing of the second case', JSON.stringify(after?.case2?.caseBefore) === JSON.stringify(after?.case2?.caseAfter), after?.case2);
      // The control run opens no screen: the form is opened here, on the system after the deployment.
      const va = await B2.governedCase(ctx, '1107', {});
      await B2.governed(ctx, async () => {
        const cb1 = await ctx.page('cb1');
        const groups = () => cb1.locator('[data-testid="register-group"]').count();
        await B2.goLegal(ctx, cb1, va.id);
        await B2.chooseAction(cb1, 'CONCLUDE_INITIAL');
        const other = await groups();
        await B2.chooseAction(cb1, 'SUSPEND_INITIAL');
        const suspending = await groups();
        s.check('the form of this action has no group of cells of the register', other === 0 && suspending === 1, { conclusion: other, suspension: suspending });
      });
    },
  },

  'SDC-11-08': {
    run: async (s, ctx) => {
      const r = runs(s);
      if (!r) return;
      const { old, copy } = r.after;
      for (const who of ['qt', 'tt1']) for (const [run, seen] of [['before the deployment', old.before.cards], ['after the deployment and the load', copy.after.cards]]) s.check(`${who}, ${run}: each card says the total of its list`, JSON.stringify(seen[who].cards) === JSON.stringify(seen[who].lists), seen[who]);
      same(s, 'the three cards, for qt and tt1, are those of before the deployment', old.before.cards, copy.after.cards);
      same(s, 'the load tool changes none of the cards', copy.beforeLoad.cards, copy.after.cards);
      s.note('the production figures 504 / 29 / 0 are not checked: no copy of production exists here');
    },
  },

  'SDC-11-09': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const control = readJson(path.join(BEFORE, 'snapshot-web.json')).stored;
      const record = await caseWithValues(ctx, '1109', control);
      const page = await ctx.page('cb1');
      await openTab(page, `${ui.WEB}/cases/${record.id}/edit`, 'Vụ việc TĐC');
      s.check('the tab "Vụ việc TĐC" opens and shows its cells', (await ui.bodyText(page)).includes('Ngày tiếp nhận (theo biên bản tiếp nhận nguồn tin)'), (await ui.bodyText(page)).slice(0, 300));
      await page.getByRole('button', { name: 'Vụ án TĐC', exact: true }).or(page.getByRole('tab', { name: 'Vụ án TĐC', exact: true })).first().click();
      await page.settle();
      for (const [field, value] of [['soQuyetDinhTamDinhChi', control.so], ['ngayTamDinhChi', control.ngayShown], ['canCuTamDinhChiVuAn', control.canCu], ['ngayHetThoiHieu', control.hetThoiHieuShown], ['lyDoTamDinhChiVuAn', 'Chưa xác định được bị can']]) {
        const shown = await cellText(ctx, page, field);
        s.check(`the tab "Vụ án TĐC" still shows "${value}"`, shown.includes(value), [field, shown]);
      }
    },
  },

  'SDC-11-10': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const values = { so: `1110-${ui.uniq()}/QĐ`, ngay: '2026-04-04', canCu: 'Điều 229 khoản 1 điểm a', hetThoiHieu: '2030-05-05' };
      const crimeId = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
      const make = async (label, over, entry) => {
        const record = await caseWithValues(ctx, label, values, over);
        const id = await ui.fixture(ctx, (S) => S.entry(ctx.pg, `${label}-${ui.uniq()}`, { case: record.id, kind: 'CASE', source: 'FROM_CASE', previous: 'DANG_DIEU_TRA', crimeId, severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', D: '2030-05-05', decisionNumber: values.so, decisionDate: values.ngay, ...entry }));
        return { ...record, entryId: id };
      };
      const own = await make('1110', {}, {});
      const page = await ctx.page('cb1');
      await openTab(page, `${ui.WEB}/cases/${own.id}/edit`, 'Vụ án TĐC');
      for (const field of CASE_CELLS) s.check(`"${field}" is locked`, await locked(page, field), await cellText(ctx, page, field));
      s.check('the cells show the values of the case', (await cellText(ctx, page, 'soQuyetDinhTamDinhChi')).includes(values.so) && (await cellText(ctx, page, 'ngayTamDinhChi')) === day(values.ngay), [await cellText(ctx, page, 'soQuyetDinhTamDinhChi'), await cellText(ctx, page, 'ngayTamDinhChi')]);
      const typed = await editableCaptions(page);
      s.check('no cell for the number of suspensions, the review, the restoration or the limitation can be typed in on the tab', !typed.some((t) => /số lần|rà soát|phục hồi|thời hiệu|tạm đình chỉ vụ án/i.test(t)), typed);
      await page.locator('[data-testid="field-soQuyetDinhTamDinhChi"]:visible').first().click();
      await page.keyboard.type('999/QĐ');
      s.check('typing on the decision number changes nothing', !(await cellText(ctx, page, 'soQuyetDinhTamDinhChi')).includes('999/QĐ'));
      const before = await ctx.q.one(`SELECT * FROM "cases" WHERE "id" = $1`, [own.id]);
      const note = `ghi chú ${ui.uniq()}`;
      const other = page.locator('textarea:visible').first();
      if (await other.count()) await other.fill(note);
      await saveForm(page);
      const after = await ctx.q.one(`SELECT * FROM "cases" WHERE "id" = $1`, [own.id]);
      s.check('the form saves with another cell changed', JSON.stringify(after).includes(note), [after.updatedAt, before.updatedAt, await ui.bodyText(page).then((t) => t.slice(0, 300))]);
      const cellsOf = (row) => JSON.stringify([row.soQuyetDinhTamDinhChi, row.ngayTamDinhChi, row.canCuTamDinhChiVuAn, row.lyDoTamDinhChiVuAn, row.ngayHetThoiHieu, row.soLanTamDinhChi]);
      s.check('saving does not change the cells of the register', cellsOf(before) === cellsOf(after), [cellsOf(before), cellsOf(after)]);
      await openTab(page, `${ui.WEB}/cases/${own.id}/edit`, 'Vụ án TĐC');
      const link = page.locator('[data-testid="register-owned-link"]:visible').first();
      if (s.check('there is a link to the entry of the register', (await link.count()) > 0)) {
        await link.click();
        await page.getByTestId('stay-form').waitFor({ timeout: 60000 });
        s.check('the link opens that entry', new URL(page.url()).pathname.endsWith(own.entryId), page.url());
      }
      // The person without the view of the register: kq, on a case of the own team (kq cannot open the cases of T1).
      const theirs = await make('1110K', { team: 't10', officer: 'kq' }, { team: 't10', officer: 'kq' });
      s.adapter('the person who may edit but not view the register is kq, on a case of T10 carrying the same values');
      const kq = await ctx.page('kq');
      await openTab(kq, `${ui.WEB}/cases/${theirs.id}/edit`, 'Vụ án TĐC');
      s.check('kq still sees the value of the cells, read only', (await cellText(ctx, kq, 'soQuyetDinhTamDinhChi')).includes(values.so) && (await locked(kq, 'soQuyetDinhTamDinhChi')), await cellText(ctx, kq, 'soQuyetDinhTamDinhChi'));
      s.check('kq sees no link to the register', (await kq.locator('[data-testid="register-owned-link"]').count()) === 0);
    },
  },

  'SDC-11-13': {
    run: async (s, ctx) => {
      const r = runs(s);
      if (!r) return;
      const [before, after] = [r.before['SDC-11-13'], r.after.fresh.snapshot['SDC-11-13']];
      const delta = (pair) => {
        const walk = (a, b) => (typeof a === 'number' || typeof b === 'number' ? (b ?? 0) - (a ?? 0) : a && typeof a === 'object' ? Object.fromEntries(Object.keys({ ...a, ...b }).map((k) => [k, walk(a?.[k], b?.[k])])) : 0);
        return walk(pair.before, pair.after);
      };
      same(s, 'every card and figure changes by the suspension of W exactly as it did before the deployment', delta(before), delta(after));
      s.check('the card "Tạm đình chỉ" of the incident list goes up by 1', delta(after).incidents?.byGroup?.['tam-dinh-chi'] === 1, delta(after).incidents?.byGroup);
    },
  },

  'SDC-11-14': {
    run: async (s, ctx) => {
      const r = runs(s);
      if (!r) return;
      const [before, after] = [r.before['SDC-11-14'], r.after.fresh.snapshot['SDC-11-14']];
      same(s, 'prosecution and the two transfers of petitions give what they gave before', before, after);
      s.check('the two registers hold nothing of the new records', r.after.fresh.stayOf?.['11-14'] === 0, r.after.fresh.stayOf);
      const failed = r.after.fresh.results.filter((x) => /^SDC-11-14$/.test(x.id) && x.status !== 'PASS');
      s.check('the claims of the scenario itself hold in the second run', !failed.length, failed);
    },
  },

  'SDC-11-15': {
    run: async (s, ctx) => {
      const r = runs(s);
      if (!r) return;
      same(s, 'the ward import answers the file with an error, the clean file and the repeated confirmation as before', r.before['SDC-11-15'], r.after.fresh.snapshot['SDC-11-15']);
      const failed = r.after.fresh.results.filter((x) => x.id === 'SDC-11-15' && x.status !== 'PASS');
      s.check('the claims of the scenario itself hold in the second run', !failed.length, failed);
    },
  },

  'SDC-11-16': {
    run: async (s, ctx) => {
      const r = runs(s);
      if (!r) return;
      const { old: control, copy } = r.after;
      s.check('the mode production runs was reached before and after', control.mode === 'ENFORCE' && copy.mode === 'ENFORCE', [control.mode, copy.mode]);
      // The base code answers 500 for the requests of ward officers to whoever reaches a team (a defect on main,
      // repaired on this branch): there is no earlier figure to hold those accounts to, every other one is compared.
      const broken = 'Hồ sơ phân công';
      const unbroken = (control_, copy_) => {
        const without = (seen, who) => Object.fromEntries(Object.entries(seen.totals[who]).filter(([name]) => !(name === broken && control_.totals[who]?.[name] === 'HTTP 500')));
        const strip = (seen) => ({ ...seen, totals: Object.fromEntries(Object.keys(seen.totals).map((who) => [who, without(seen, who)])) });
        return [strip(control_), strip(copy_)];
      };
      const repaired = Object.keys(control.off.totals).filter((who) => control.off.totals[who][broken] === 'HTTP 500');
      if (repaired.length) {
        s.check('where the base code answered 500, the list opens now', repaired.every((who) => Number.isInteger(copy.off.totals[who][broken])), repaired.map((who) => [who, copy.off.totals[who][broken]]));
        s.adapter(`the base code answers HTTP 500 to "${broken}" for ${repaired.join(', ')}: a defect of main repaired here, so those figures have nothing to be compared with`);
      }
      same(s, 'permission mode of a new database: the totals and the direct openings after the deployment', ...unbroken(control.off, copy.off));
      same(s, 'mode of production: the totals and the direct openings after the deployment', ...unbroken(control.enforce, copy.enforce));
      s.check('the register templates were given to T1 and T2', copy.templatesGiven?.length === 2 && copy.templatesGiven.every((t) => t.status === 200), copy.templatesGiven);
      // A team takes one template: the register templates are given with what the team already gave kept as its grants.
      same(s, 'mode of production, after the register templates are given to T1 and T2 on the team screen: the totals and the direct openings', ...unbroken(control.enforce, copy.stayTemplates));
    },
  },

  'SDC-11-19': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const crimeId = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
      // A record suspended through the product, so the incident and its entry hold the same values.
      const suspend = async (label, o) => {
        const code = `VV-${label}-${ui.uniq()}`;
        const id = await ui.fixture(ctx, (S) => S.incident(ctx.pg, code, { status: 'DANG_XAC_MINH', severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', ...o }));
        const res = await ctx.call('qt', 'PATCH', `/incidents/${id}/status`, { status: 'TAM_DINH_CHI', decisionNumber: `${code}/QĐ`, decisionDate: '2026-03-03', canCu: 'Điều 148 BLTTHS 2015', lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'] });
        const entry = await ctx.q.one(`SELECT e.*, to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d FROM "stay_entries" e WHERE e."incidentId" = $1`, [id]);
        if (!entry) throw new Error(`the suspension of ${code} made no entry: ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
        return { id, code, entry };
      };
      const own = await suspend('1119', {});
      const page = await ctx.page('cb1');
      const url = `${ui.WEB}/vu-viec/${own.id}/edit`;
      await openTab(page, url, 'Vụ việc TĐC');
      const shown = Object.fromEntries(await Promise.all(INCIDENT_CELLS.map(async (f) => [f, await cellText(ctx, page, f)])));
      s.check('the cells show the values of the entry of the register', shown.soQuyetDinhTamDinhChiVV.includes(own.entry.decisionNumber) && shown.ngayTamDinhChiVV === '03/03/2026' && shown.canCuTamDinhChi.includes('Điều 148 BLTTHS 2015') && /giám định/i.test(shown.lyDoTamDinhChiVuViec) && shown.ngayHetThoiHieuVV === day(own.entry.d), { shown, entry: [own.entry.decisionNumber, own.entry.d] });
      for (const field of INCIDENT_CELLS) s.check(`"${field}" is locked`, await locked(page, field), shown[field]);
      const typed = await editableCaptions(page);
      s.check('no cell for the review, the restoration or the limitation can be typed in on the tab', !typed.some((t) => /rà soát|phục hồi|thời hiệu|quyết định tạm đình chỉ/i.test(t)), typed);
      await page.locator('[data-testid="field-soQuyetDinhTamDinhChiVV"]:visible').first().click();
      await page.keyboard.type('999/QĐ');
      s.check('typing on the decision number changes nothing', !(await cellText(ctx, page, 'soQuyetDinhTamDinhChiVV')).includes('999/QĐ'));
      const cellsOf = async () => JSON.stringify(await ctx.q.one(`SELECT "soQuyetDinhTamDinhChiVV", "ngayTamDinhChiVV", "canCuTamDinhChi", "lyDoTamDinhChiVuViec", "ngayHetThoiHieuVV" FROM "incidents" WHERE "id" = $1`, [own.id]));
      const before = await cellsOf();
      const note = `bổ sung biên bản ${ui.uniq()}`;
      const other = page.locator('textarea:visible').first();
      if (await other.count()) await other.fill(note);
      else s.note('the tab "Vụ việc TĐC" has no free text cell to change');
      await saveForm(page);
      s.check('the new note is saved', JSON.stringify(await ctx.q.one(`SELECT * FROM "incidents" WHERE "id" = $1`, [own.id])).includes(note), (await ui.bodyText(page)).slice(0, 300));
      s.check('saving does not change the cells of the register', (await cellsOf()) === before, [before, await cellsOf()]);
      await openTab(page, url, 'Vụ việc TĐC');
      const link = page.locator('[data-testid="register-owned-link"]:visible').first();
      if (s.check('there is a link to the entry of the register', (await link.count()) > 0)) {
        await link.click();
        await page.getByTestId('stay-form').waitFor({ timeout: 60000 });
        s.check('the link opens that entry', new URL(page.url()).pathname.endsWith(own.entry.id), page.url());
      }
      const theirs = await suspend('1119K', { team: 't10', officer: 'kq' });
      const kq = await ctx.page('kq');
      await openTab(kq, `${ui.WEB}/vu-viec/${theirs.id}/edit`, 'Vụ việc TĐC');
      s.check('kq sees the values, read only', (await cellText(ctx, kq, 'soQuyetDinhTamDinhChiVV')).includes(theirs.entry.decisionNumber) && (await locked(kq, 'soQuyetDinhTamDinhChiVV')), await cellText(ctx, kq, 'soQuyetDinhTamDinhChiVV'));
      s.check('kq sees no link to the register', (await kq.locator('[data-testid="register-owned-link"]').count()) === 0);
    },
  },
};

module.exports = {
  SCENARIOS,
  PREPARE: B.ownNamesUnique,
  // Seeded fault: a case loses its suspension values before the screen reads them.
  SEEDED_FAULT: {
    break: async (ctx) => {
      await ctx.pg.query(`CREATE OR REPLACE FUNCTION uat_b3_drop_so() RETURNS trigger AS $$ BEGIN NEW."soQuyetDinhTamDinhChi" := NULL; RETURN NEW; END $$ LANGUAGE plpgsql`);
      await ctx.pg.query(`CREATE TRIGGER uat_b3_drop_so BEFORE UPDATE ON "cases" FOR EACH ROW EXECUTE FUNCTION uat_b3_drop_so()`);
    },
    restore: async (ctx) => {
      await ctx.pg.query(`DROP TRIGGER IF EXISTS uat_b3_drop_so ON "cases"`);
      await ctx.pg.query(`DROP FUNCTION IF EXISTS uat_b3_drop_so()`);
    },
  },
};
