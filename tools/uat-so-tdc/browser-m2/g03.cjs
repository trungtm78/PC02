/**
 * Group 03, the incident half (uat/approved/03-chuyen-tu-ho-so). Every expected value is the one the scenario text and
 * the SPEC state; the database is read only to know which record a screen element is, and to prove what was stored.
 *
 * The register has no column and no search over the code of the source record (SPEC AC-06 lists none), so where a
 * scenario says "find it in the register by the incident code" the entry is found by its own code, or opened from the
 * record, and the uniqueness is proved by SQL (said as an adapter).
 */
const B = require('./lane-b2-lib.cjs');

const NO_SOURCE_SEARCH = 'the register has no filter or column for the code of the source record (SPEC AC-06 lists none): the entry was reached by its own code / from the record, uniqueness read by SQL';
const DECISION = { decisionNumber: '145/QĐ-TĐC', decisionDate: '2026-12-10', reason: true, basisClause: 'điểm a khoản 1 Điều 148 BLTTHS', basisContent: 'chưa xác định được đối tượng' };

/** A copy without its code inside the text, so a search of the register never finds it through the content. */
const incident = (ctx, tag, over = {}) => B.newIncident(ctx, tag, { name: `Vụ việc mẫu ${tag}`, description: `Nội dung vụ việc mẫu ${tag}`, ...over });

const cardNumber = async (ctx, page, key) => {
  const card = ctx.ui.tid(page, `stay-card-${key}`);
  await ctx.ui.shows(card);
  await page.settle();
  return Number(/\d[\d.]*/.exec(await card.innerText())?.[0].replace(/\./g, ''));
};
/** The number on the "Tạm đình chỉ" card of the incident list. */
const incidentCard = async (page) => {
  await page.settle();
  return page.evaluate(() => {
    const hit = [...document.querySelectorAll('button')].find((e) => /^Tạm đình chỉ\s*\n+\s*[\d.]+$/.test(e.innerText.trim()));
    return hit ? Number(hit.innerText.replace(/\D/g, '')) : null;
  });
};

const openSuspendFromForm = async (ctx, page, id) => {
  await B.goIncident(ctx, page, id);
  await ctx.ui.tid(page, 'btn-suspend-incident').click();
  await ctx.ui.shows(ctx.ui.tid(page, 'suspend-decision-number'));
  await page.settle();
};

/** Saves the dialog and returns the code its notice names (null when no notice came). */
async function saveSuspend(ctx, page) {
  await ctx.ui.tid(page, 'btn-suspend-save').click();
  const done = ctx.ui.tid(page, 'suspend-done');
  if (!(await ctx.ui.shows(done, 15000))) return { code: null, text: await ctx.ui.textOf(ctx.ui.tid(page, 'suspend-incident-dialog')) };
  const text = await ctx.ui.textOf(done);
  return { code: /TDC-\d{4}-\d{5}/.exec(text)?.[0] ?? null, text };
}

/** Opens the entry of a code from the register list. */
async function openFromRegister(ctx, page, code) {
  await ctx.ui.goList(page, 'tdc');
  await B.registerSearch(ctx, page, code);
  const rows = (await ctx.ui.table(page)).rows;
  if (rows.length !== 1) return { rows };
  await ctx.ui.tid(page, `btn-view-${rows[0].id}`).click();
  await ctx.ui.shows(ctx.ui.tid(page, 'stay-form'));
  await page.settle();
  return { rows, id: rows[0].id };
}

const viewEntry = async (ctx, page, id) => {
  await ctx.ui.goEntry(page, id);
  return B.entryCells(page);
};

const SCENARIOS = {
  'SDC-03-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0301', { listedOn: '2026-12-01' });
      const page = await ctx.page('cb1');
      await ui.goList(page, 'tdc');
      const activeBefore = await cardNumber(ctx, page, 'active');
      await B.goIncidentList(ctx, page);
      const suspendedBefore = await incidentCard(page);
      await B.goIncidentList(ctx, page, inc.code);
      await page.evaluate(() => (window.__uatMark = 1));
      await B.rowMenu(ctx, page, inc.id);
      await ui.tid(page, `btn-suspend-${inc.id}`).click();
      await ui.shows(ui.tid(page, 'suspend-decision-number'));
      await page.settle();
      await B.fillSuspend(ctx, page, { ...DECISION, severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', fileStatus: 'Kiểm diện' });
      const made = await saveSuspend(ctx, page);
      s.check('the notice says "Đã tạm đình chỉ, mã sổ TDC-2026-…"', /Đã tạm đình chỉ, mã sổ TDC-2026-\d{5}/.test(made.text), made.text);
      await ui.tid(page, 'btn-suspend-close').click();
      await page.settle();
      const row = await ui.textOf(B.incidentRow(page, inc.code));
      s.check('the row turns "Tạm đình chỉ" in place, without a reload', /Tạm đình chỉ/.test(row) && (await page.evaluate(() => window.__uatMark === 1)), row);
      // The cards count what the list is narrowed to: compared on the same view as before, so the list is opened again.
      await B.goIncidentList(ctx, page);
      s.check('the incident card "Tạm đình chỉ" rose by exactly 1', (await incidentCard(page)) === suspendedBefore + 1, [suspendedBefore, await incidentCard(page)]);

      const entries = await ctx.q.entriesOfIncident(inc.code);
      s.adapter(NO_SOURCE_SEARCH);
      s.check('the register holds exactly one entry of the incident, "Đang hiệu lực"', entries.length === 1 && entries[0].status === 'ACTIVE', entries.map((e) => e.status));
      const opened = await openFromRegister(ctx, page, made.code);
      s.check('the register lists that one row under its code', opened.rows.length === 1 && opened.rows[0].cells['Mã'] === made.code, opened.rows.map((r) => r.cells['Mã']));
      // Neither the entry form nor the list writes the source; the "Nguồn" filter is where a screen says it.
      const listedUnder = async (source) => {
        await ui.goList(page, 'tdc');
        await B.registerSearch(ctx, page, made.code);
        await B.chooseMany(ctx, page, 'filter-nguon', [source]);
        await B.applyFilters(ctx, page);
        return (await ui.table(page)).rows.filter((r) => r.cells['Mã'] === made.code).length;
      };
      s.check('its source is "Từ Vụ việc": the Nguồn filter keeps it for that value only', (await listedUnder('FROM_INCIDENT')) === 1 && (await listedUnder('MANUAL')) === 0);
      s.note('the entry does not say where it came from: "Nguồn" can only be read through the list filter');
      await ui.goList(page, 'tdc');
      s.check('the register card "Đang hiệu lực" rose by exactly 1', (await cardNumber(ctx, page, 'active')) === activeBefore + 1, [activeBefore, await cardNumber(ctx, page, 'active')]);
      const cells = await viewEntry(ctx, page, entries[0].id);
      const head = cells['stay-record-history'] ?? '';
      s.check('status "Đang hiệu lực", "Trạng thái trước: Đang xác minh", "Lần thứ 1"', /Đang hiệu lực/.test(head) && /Trạng thái trước: Đang xác minh/.test(head) && /Lần thứ 1/.test(head), head);
      s.check('decision number and day', cells['stay-decisionNumber'] === '145/QĐ-TĐC' && cells['stay-decisionDate'] === '2026-12-10', [cells['stay-decisionNumber'], cells['stay-decisionDate']]);
      s.check('reason, basis article and basis words', /Chưa|chưa/.test(cells['stay-reasonCodes-trigger'] ?? '') && cells['stay-legalBasisClause'] === DECISION.basisClause && cells['stay-legalBasisContent'] === DECISION.basisContent, [cells['stay-reasonCodes-trigger'], cells['stay-legalBasisClause'], cells['stay-legalBasisContent']]);
      s.check('class "Nghiêm trọng", unit T1, officer cb1', cells['stay-severity-trigger'] === 'Nghiêm trọng' && cells['stay-assignedTeamId-trigger'] === 'Tổ công tác Số 1' && cells['stay-custodyOfficerId-trigger'] === 'Nguyễn Văn Bình', [cells['stay-severity-trigger'], cells['stay-assignedTeamId-trigger'], cells['stay-custodyOfficerId-trigger']]);
      s.check('limitation day 08/03/2028', cells['limitation-date'] === '08/03/2028', cells['limitation-date']);
      s.check('the history tab is read', (await ui.tid(page, 'tab-history').count()) === 1);
      await B.entryTab(page, 'history');
      s.check('the history tab draws without a load error', (await ui.tid(page, 'stay-history-load-error').count()) === 0, await ui.textOf(ui.tid(page, 'stay-form')));
      const history = await ctx.q.history(inc.code);
      s.check('the incident status history has "Đang xác minh" to "Tạm đình chỉ"', history.some((h) => h.from === 'DANG_XAC_MINH' && h.to === 'TAM_DINH_CHI'), history);
      s.note('the incident list shows the current month by default: VV-XM-1 (received 02/02/2026) is not on screen until the period is widened');
    },
  },

  'SDC-03-02': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      const made = [];
      for (const [tag, status, number, before] of [['PC', 'DA_PHAN_CONG', '146/QĐ-TĐC', 'Đã phân công'], ['QH', 'QUA_HAN', '147/QĐ-TĐC', 'Quá hạn']]) {
        const inc = await incident(ctx, `0302${tag}`, { status });
        await openSuspendFromForm(ctx, page, inc.id);
        await B.fillSuspend(ctx, page, { ...DECISION, decisionNumber: number });
        const done = await saveSuspend(ctx, page);
        s.check(`${tag}: suspended with a register code`, !!done.code, done.text);
        made.push({ tag, inc, before });
      }
      for (const { tag, inc, before } of made) {
        const entries = await ctx.q.entriesOfIncident(inc.code);
        s.check(`${tag}: the incident is "Tạm đình chỉ" with one entry in force`, (await B.statusOf(ctx, inc.code)) === 'TAM_DINH_CHI' && entries.filter((e) => e.status === 'ACTIVE').length === 1, entries.map((e) => e.status));
        const cells = await viewEntry(ctx, page, entries[0].id);
        s.check(`${tag}: the entry says "Trạng thái trước: ${before}"`, (cells['stay-record-history'] ?? '').includes(`Trạng thái trước: ${before}`), cells['stay-record-history']);
      }
      const done = await incident(ctx, '0302GQ', { status: 'DA_GIAI_QUYET', listedOn: '2026-12-01' });
      await B.goIncident(ctx, page, done.id);
      s.check('a resolved incident has no "Tạm đình chỉ" on its form', (await ui.tid(page, 'btn-suspend-incident').count()) === 0);
      await B.goIncidentList(ctx, page, done.code);
      s.check('the resolved incident is on the list', (await B.incidentRow(page, done.code).count()) === 1);
      // A row with nothing to offer in its menu draws no menu button at all.
      if (await ui.tid(page, `btn-action-menu-${done.id}`).count()) await B.rowMenu(ctx, page, done.id);
      s.check('and it offers no "Tạm đình chỉ"', (await ui.tid(page, `btn-suspend-${done.id}`).count()) === 0);
    },
  },

  'SDC-03-04': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0304', { severity: 'NGHIEM_TRONG', occurredOn: '2026-01-20' });
      const page = await ctx.page('cb1');
      await openSuspendFromForm(ctx, page, inc.id);
      const dialog = await ui.textOf(ui.tid(page, 'suspend-incident-dialog'));
      const cells = ['Số quyết định', 'Ngày quyết định', 'Lý do', 'Căn cứ (điểm, khoản, điều)', 'Căn cứ (nội dung)', 'Phân loại tội phạm', 'Ngày xảy ra', 'Đơn vị lưu giữ', 'Cán bộ quản lý', 'Tình trạng hồ sơ'];
      s.check('the dialog has every cell of the data list', cells.every((c) => dialog.includes(c)), cells.filter((c) => !dialog.includes(c)));
      s.check('class "Nghiêm trọng" filled from the incident', (await ui.textOf(ui.tid(page, 'suspend-severity-trigger'))) === 'Nghiêm trọng', await ui.textOf(ui.tid(page, 'suspend-severity-trigger')));
      s.check('offence day 20/01/2026 filled from the incident', (await ui.tid(page, 'suspend-occurred-on').inputValue()) === '2026-01-20');
      s.check('custody unit defaults to T1, officer to cb1', (await ui.textOf(ui.tid(page, 'suspend-custody-team-trigger'))) === 'Tổ công tác Số 1' && (await ui.textOf(ui.tid(page, 'suspend-custody-officer-trigger'))) === 'Nguyễn Văn Bình');
      s.check('the limitation day 20/01/2036 with its explanation is shown before saving', /20\/01\/2036/.test(dialog) && /20\/01\/2026 \+ 10 năm/.test(dialog), dialog);
      s.check('number and day of decision are empty', (await ui.tid(page, 'suspend-decision-number').inputValue()) === '' && (await ui.tid(page, 'suspend-decision-date').inputValue()) === '');
      const marked = await page.evaluate(() => ['suspend-decision-number', 'suspend-decision-date'].map((id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-required')));
      s.check('and are marked required', marked.every((m) => m === 'true') && /Số quyết định \*/.test(dialog) && /Ngày quyết định \*/.test(dialog), marked);
      for (const box of ['suspend-custody-team', 'suspend-custody-officer']) {
        await ui.tid(page, `${box}-trigger`).click();
        const search = ui.tid(page, `${box}-search`);
        const typed = box === 'suspend-custody-team' ? 'to cong tac' : 'nguyen van';
        const searchable = (await search.count()) === 1;
        if (searchable) await search.fill(typed);
        await page.settle(250);
        const offered = (await page.locator(`[data-testid^="${box}-option-"]`).allInnerTexts()).map(ui.clean);
        s.check(`${box}: a type-to-search box that finds "${typed}" without accents`, searchable && offered.length > 0, offered);
        if (box === 'suspend-custody-team') {
          await search.fill('');
          await page.settle(250);
          const all = (await page.locator(`[data-testid^="${box}-option-"]`).allInnerTexts()).map(ui.clean);
          s.check('the unit box offers only units cb1 may write (nothing of T2 or T10)', all.length > 0 && !all.some((t) => /Số 2$|Số 10$/.test(t)), all);
        }
        await page.keyboard.press('Escape');
      }
    },
  },

  'SDC-03-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0305', {});
      const page = await ctx.page('cb1');
      await openSuspendFromForm(ctx, page, inc.id);
      const good = { number: '301/QĐ-TĐC', date: '2026-12-10', clause: 'điểm a khoản 1 Điều 148 BLTTHS' };
      const fill = async (o) => {
        await ui.tid(page, 'suspend-decision-number').fill(o.number ?? good.number);
        await ui.tid(page, 'suspend-decision-date').fill(o.date ?? good.date);
        await ui.tid(page, 'suspend-basis-clause').fill(o.clause ?? good.clause);
      };
      const values = async () => ({
        number: await ui.tid(page, 'suspend-decision-number').inputValue(),
        date: await ui.tid(page, 'suspend-decision-date').inputValue(),
        clause: await ui.tid(page, 'suspend-basis-clause').inputValue(),
      });
      const errorText = (field) => ui.textOf(ui.tid(page, `${field}-error`));
      const attempt = async (name, o, field, pattern, reasonChosen) => {
        await fill(o);
        const before = await values();
        await ui.tid(page, 'btn-suspend-save').click();
        await page.waitForTimeout(500);
        await page.settle();
        const shown = field === 'reasons' ? await ui.textOf(ui.tid(page, 'suspend-reasons-field')) : await errorText(field);
        s.check(`${name}: the dialog stays, the error is by the cell`, (await ui.tid(page, 'suspend-done').count()) === 0 && pattern.test(shown), shown);
        const after = await values();
        s.check(`${name}: the other cells keep their values`, JSON.stringify(before) === JSON.stringify(after), [before, after]);
        const otherErrors = (await page.locator('[data-testid^="suspend-"][data-testid$="-error"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).filter((t) => t !== `${field}-error`);
        s.check(`${name}: no other cell is marked`, field === 'reasons' || reasonChosen === false || otherErrors.length === 0, otherErrors);
      };
      // The reason is ticked for the rounds that are not about it; round 3 runs before it is ticked.
      await attempt('round 3, no reason', {}, 'reasons', /Chọn ít nhất|Bắt buộc|bắt buộc/i, false);
      await B.pickFirstReason(ctx, page, 'suspend-reasons');
      await attempt('round 1, no decision number', { number: '' }, 'suspend-decision-number', /Bắt buộc|bắt buộc/i);
      await attempt('round 2, no decision day', { date: '' }, 'suspend-decision-date', /Bắt buộc|bắt buộc/i);
      await attempt('round 4, no basis', { clause: '' }, 'suspend-basis-clause', /Bắt buộc|bắt buộc/i);
      await attempt('round 5, decision day tomorrow', { date: '2026-12-12' }, 'suspend-decision-date', /tương lai|sau hôm nay/);
      await attempt('round 6, decision day before the receipt', { date: '2026-02-01' }, 'suspend-decision-date', /trước ngày tiếp nhận/);
      page.confirmNext = true;
      await ui.tid(page, 'btn-suspend-cancel').click();
      await page.settle();
      s.check('after closing, the incident is still "Đang xác minh" and the register has no entry of it', (await B.statusOf(ctx, inc.code)) === 'DANG_XAC_MINH' && (await ctx.q.entriesOfIncident(inc.code)).length === 0, await ctx.q.entriesOfIncident(inc.code));
      s.adapter(NO_SOURCE_SEARCH);
    },
  },

  'SDC-03-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0306', { status: 'DA_PHAN_CONG' });
      const page = await ctx.page('cb1');
      await openSuspendFromForm(ctx, page, inc.id);
      await B.fillSuspend(ctx, page, { ...DECISION, decisionNumber: '148/QĐ-TĐC' });
      const done = await saveSuspend(ctx, page);
      const link = ui.tid(page, 'suspend-entry-link');
      s.check('the notice has the register code and a link to the entry', !!done.code && (await link.count()) === 1 && (await ui.textOf(link)).includes(done.code), done.text);
      const [entry] = await ctx.q.entriesOfIncident(inc.code);
      await link.click();
      await ui.shows(ui.tid(page, 'stay-form'));
      await page.settle();
      s.check('the link opens the entry of this incident', page.url().endsWith(`/so-tam-dinh-chi/${entry.id}`), page.url());
      await B.goIncident(ctx, page, inc.id);
      const banner = ui.tid(page, 'register-link-banner');
      s.check(`the incident form has the band "Đang tạm đình chỉ, bản ghi sổ ${done.code}"`, (await ui.shows(banner)) && (await ui.textOf(banner)) === `Đang tạm đình chỉ, bản ghi sổ ${done.code}`, await ui.textOf(banner));
      await banner.click();
      await ui.shows(ui.tid(page, 'stay-form'));
      await page.settle();
      s.check('the band opens that very entry', page.url().endsWith(`/so-tam-dinh-chi/${entry.id}`), page.url());
      const back = ui.tid(page, 'stay-source-record').getByRole('link').first();
      s.check('the entry links back to the incident', (await back.count()) === 1 && (await back.getAttribute('href'))?.includes(inc.id), await ui.textOf(ui.tid(page, 'stay-source-record')));
      await back.click();
      await ui.shows(ui.tid(page, 'incident-form-page'));
      s.check('and it opens that incident', page.url().includes(inc.id), page.url());
    },
  },

  'SDC-03-07': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0307', { team: 't10', officer: 'kq' });
      const kq = await ctx.page('kq');
      await openSuspendFromForm(ctx, kq, inc.id);
      await B.fillSuspend(ctx, kq, { ...DECISION, decisionNumber: '12/QĐ-TĐC' });
      const done = await saveSuspend(ctx, kq);
      s.check('kq (no right on the register) saves the dialog', !!done.code, done.text);
      s.check('the notice has the code but no link', (await ui.tid(kq, 'suspend-entry-link').count()) === 0, done.text);
      await ui.tid(kq, 'btn-suspend-close').click();
      await B.goIncident(ctx, kq, inc.id);
      await kq.settle();
      s.check('the incident form has no band to the register', (await ui.tid(kq, 'register-link-banner').count()) === 0 && (await ui.tid(kq, 'register-owned-link').count()) === 0);
      const qt = await ctx.page('qt');
      s.adapter(NO_SOURCE_SEARCH);
      const opened = await openFromRegister(ctx, qt, done.code);
      s.check('qt finds the entry in the suspension register, in force', opened.rows.length === 1 && /Đang hiệu lực/.test(JSON.stringify(opened.rows[0].cells)), opened.rows);
      const cells = await B.entryCells(qt);
      s.check('its custody unit is T10', cells['stay-assignedTeamId-trigger'] === 'Tổ công tác Số 10', cells['stay-assignedTeamId-trigger']);
    },
  },

  'SDC-03-09': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0309', {});
      const cb1 = await ctx.page('cb1');
      const tt1 = await ctx.page('tt1');
      await openSuspendFromForm(ctx, cb1, inc.id);
      await B.fillSuspend(ctx, cb1, { ...DECISION, decisionNumber: '150/QĐ-TĐC' });
      await B.goIncident(ctx, tt1, inc.id, true);
      const note = tt1.getByTestId('field-ghiChuKhac');
      await note.locator('textarea, input').first().or(note).first().fill('tt1 sửa ghi chú khi cb1 đang mở hộp thoại');
      await tt1.getByTestId('btn-save').or(tt1.getByRole('button', { name: /^Lưu/ })).first().click();
      await tt1.waitForTimeout(800);
      await tt1.settle();
      const changed = (await ctx.q.incident(inc.code)).ghiChuKhac ?? '';
      s.check('precondition: tt1 changed the incident', /tt1 sửa ghi chú/.test(JSON.stringify(await ctx.q.incident(inc.code))), changed);
      await ui.tid(cb1, 'btn-suspend-save').click();
      const error = ui.tid(cb1, 'suspend-error');
      await ui.shows(error);
      s.check('cb1 is told "Hồ sơ đã thay đổi" and asked to reload', /Hồ sơ đã thay đổi/.test(await ui.textOf(error)) && /[Tt]ải lại/.test(await ui.textOf(error)), await ui.textOf(ui.tid(cb1, 'suspend-incident-dialog')));
      s.check('nothing was written: still "Đang xác minh", no entry', (await B.statusOf(ctx, inc.code)) === 'DANG_XAC_MINH' && (await ctx.q.entriesOfIncident(inc.code)).length === 0);
      s.check('the change of tt1 is still there', /tt1 sửa ghi chú/.test(JSON.stringify(await ctx.q.incident(inc.code))));
      await openSuspendFromForm(ctx, cb1, inc.id);
      await B.fillSuspend(ctx, cb1, { ...DECISION, decisionNumber: '150/QĐ-TĐC' });
      const done = await saveSuspend(ctx, cb1);
      s.check('after reloading cb1 suspends it; exactly one entry', !!done.code && (await ctx.q.entriesOfIncident(inc.code)).length === 1, done.text);
      s.check('the change of tt1 survived the suspension', /tt1 sửa ghi chú/.test(JSON.stringify(await ctx.q.incident(inc.code))));
    },
  },

  'SDC-03-10': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0310', { listedOn: '2026-12-01' });
      const page = await ctx.page('cb1');
      await B.goIncident(ctx, page, inc.id, true);
      const box = 'field-capDoToiPham';
      await ui.tid(page, `${box}-trigger`).click();
      const search = ui.tid(page, `${box}-search`);
      const options = page.locator(`[data-testid^="${box}-option-"]`);
      await ui.shows(options);
      const all = (await options.allInnerTexts()).map(ui.clean);
      s.check('a type-to-search box with exactly the four classes', (await search.count()) === 1 && JSON.stringify(all) === JSON.stringify(['Ít nghiêm trọng', 'Nghiêm trọng', 'Rất nghiêm trọng', 'Đặc biệt nghiêm trọng']), all);
      await search.fill('dac biet');
      await page.settle(250);
      const found = (await options.allInnerTexts()).map(ui.clean);
      s.check('typing without accents finds "Đặc biệt nghiêm trọng"', JSON.stringify(found) === JSON.stringify(['Đặc biệt nghiêm trọng']), found);
      await options.first().click();
      const save = async () => {
        const done = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/incidents/${inc.id}`), { timeout: 30000 }).then((r) => r.status(), () => null);
        await page.getByTestId('btn-save').or(page.getByRole('button', { name: /^Lưu/ })).first().click();
        const status = await done;
        await page.settle();
        return status;
      };
      const first = await save();
      s.check('the form saves', first === 200, [first, await ui.textOf(ui.tid(page, 'validation-errors'))]);
      await B.goIncident(ctx, page, inc.id, true);
      s.check('reopened, the form shows "Đặc biệt nghiêm trọng"', (await ui.textOf(ui.tid(page, `${box}-trigger`))) === 'Đặc biệt nghiêm trọng', await ui.textOf(ui.tid(page, `${box}-trigger`)));
      await B.goIncidentList(ctx, page);
      await B.openFilters(ctx, page);
      await ui.pick(page, 'filter-cap-do-toi-pham', 'DAC_BIET_NGHIEM_TRONG').catch(async () => ui.pickTyped(page, 'filter-cap-do-toi-pham', 'Đặc biệt', 'Đặc biệt nghiêm trọng'));
      await page.keyboard.press('Escape');
      await B.applyFilters(ctx, page);
      const rows = await page.locator('table tbody tr').allInnerTexts();
      s.check('the filtered list holds the incident', rows.some((r) => r.includes(inc.code)), rows.slice(0, 4));
      const stored = await ctx.q.many(`SELECT "code", "capDoToiPham"::text AS c FROM "incidents" WHERE "code" = ANY($1)`, [rows.map((r) => /VV-[^\s\t]+/.exec(r)?.[0]).filter(Boolean)]);
      s.check('every row shown has that class', rows.length > 0 && stored.length === rows.length && stored.every((r) => r.c === 'DAC_BIET_NGHIEM_TRONG'), stored);
      const total = await ui.textOf(ui.tid(page, 'so-dong-khop-bo-loc'));
      s.check('the total line agrees with the rows', new RegExp(`\\b${rows.length}\\b`).test(total), [total, rows.length]);
      await B.goIncident(ctx, page, inc.id, true);
      await ui.tid(page, `${box}-clear`).click();
      s.check('the box can be emptied and saved', (await save()) === 200, await ui.textOf(ui.tid(page, 'validation-errors')));
      await B.goIncident(ctx, page, inc.id, true);
      s.check('reopened, it is still empty', (await ui.tid(page, `${box}-clear`).count()) === 0 && (await ctx.q.incident(inc.code)).capDoToiPham === null, await ui.textOf(ui.tid(page, `${box}-trigger`)));
    },
  },

  'SDC-03-17': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const xm = await incident(ctx, '0317XM', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08' });
      const gq = await incident(ctx, '0317GQ', { status: 'DA_GIAI_QUYET' });
      const held = await B.linkedIncident(ctx, '0317DO', {});
      const other = await incident(ctx, '0317T2', { team: 't2', officer: 'cb2' });
      const vadt = await B.newCase(ctx, '0317', { status: 'DANG_DIEU_TRA', subjects: ['Lê Văn An', 'Trần Văn Bảo'] });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1 WHERE "id" = $1`, [vadt.id]);
      await B.governed(ctx, async () => {
        const page = await ctx.page('cb1');
        await ui.goList(page, 'tdc');
        const add = ui.tid(page, 'stay-add-from-record');
        s.check('the suspension register offers "Thêm từ Vụ việc"', /Thêm từ Vụ việc/.test(await ui.textOf(add)), await ui.textOf(add));
        await add.click();
        const search = ui.tid(page, 'add-from-record-search');
        await ui.shows(search);
        const offered = async (text) => {
          await search.fill(text);
          await page.waitForTimeout(700);
          await page.settle();
          return page.locator('[data-testid^="add-from-record-pick-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice('add-from-record-pick-'.length)));
        };
        const part = (code) => code.slice(3).toLowerCase();
        const found = await offered(part(xm.code));
        s.check('a part of the code, lower case, finds the incident under verification', found.includes(xm.id), [part(xm.code), found]);
        for (const [who, rec] of [['the resolved incident', gq], ['the incident already suspended', held], ['the incident of T2', other]]) {
          const hit = await offered(part(rec.code));
          s.check(`${who} is not offered`, !hit.includes(rec.id), hit);
        }
        await offered(part(xm.code));
        await ui.tid(page, `add-from-record-pick-${xm.id}`).click();
        await ui.shows(ui.tid(page, 'suspend-decision-number'));
        await page.settle();
        s.check('choosing it opens the suspension dialog of that incident, filled from it', (await ui.tid(page, 'suspend-occurred-on').inputValue()) === '2018-03-08' && (await ui.textOf(ui.tid(page, 'suspend-severity-trigger'))) === 'Nghiêm trọng');
        await ui.tid(page, 'btn-suspend-x').click();
        await ui.goList(page, 'tdc');
        await ui.tid(page, 'tab-CASE').click();
        await ui.listReady(page);
        s.check('on the case tab the button is "Thêm từ Vụ án"', /Thêm từ Vụ án/.test(await ui.textOf(add)), await ui.textOf(add));
        await add.click();
        await ui.shows(search);
        await search.fill(vadt.code);
        await page.waitForTimeout(700);
        await page.settle();
        await ui.tid(page, `add-from-record-pick-${vadt.id}`).click();
        await page.waitForURL(/\/governance/, { timeout: 30000 }).catch(() => {});
        await page.settle();
        const action = page.getByLabel('Thao tác nghiệp vụ', { exact: true });
        await ui.shows(action, 60000);
        await page.waitForFunction(() => document.querySelector('[aria-label="Thao tác nghiệp vụ"]')?.value, null, { timeout: 20000 }).catch(() => {});
        const chosen = await action.evaluate((el) => el.options[el.selectedIndex]?.textContent);
        s.check('choosing the case opens its legal action form with the suspension action chosen', page.url().includes(`/cases/${vadt.id}/governance`) && /đình chỉ/i.test(chosen) && /[Tt]ạm/.test(chosen), [page.url(), chosen]);
        await ui.goList(page, 'dc');
        const dcAdd = ui.tid(page, 'stay-add-from-record');
        s.check('the discontinuation register offers only "Thêm từ Vụ án"', /Thêm từ Vụ án/.test(await ui.textOf(dcAdd)) && !(await page.getByRole('button', { name: /Thêm từ Vụ việc/ }).count()), await ui.textOf(dcAdd));
      });
    },
  },

  'SDC-03-18': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0318', { listedOn: '2026-12-01' });
      const page = await ctx.page('cb1');
      const before = await B.reportSuspensions(ctx, page, 'Vụ việc TĐC', '2026-12-30');
      s.adapter('the report keeps the figures of a period for 5 minutes: it was read for 01-30/12 before and for 01-31/12 after');
      await B.suspendByApi(ctx, inc.id, { capDoToiPham: 'NGHIEM_TRONG', ngayXayRa: '2018-03-08' });
      const [entry] = await ctx.q.entriesOfIncident(inc.code);
      await B.goIncident(ctx, page, inc.id);
      await ui.tid(page, 'tab-nut-incident-tdc').click();
      await page.settle();
      const cell = async (field) => ui.textOf(ui.tid(page, `field-${field}`));
      const form = {
        number: await cell('soQuyetDinhTamDinhChiVV'),
        date: await cell('ngayTamDinhChiVV'),
        reason: await cell('lyDoTamDinhChiVuViec'),
        basis: await cell('canCuTamDinhChi'),
        times: await cell('soLanTamDinhChiVV'),
        limit: await cell('ngayHetThoiHieuVV'),
      };
      s.check('the incident shows decision "145/QĐ-TĐC" of 10/12/2026', form.number === '145/QĐ-TĐC' && form.date === '10/12/2026', form);
      s.check('its reason and basis are the ones typed', /giám định/.test(form.reason) && form.basis.includes('điểm a khoản 1 Điều 148 BLTTHS') && form.basis.includes('chưa xác định được đối tượng'), form);
      await timesCell(s, ctx, inc.code, form.times, 1);
      s.check('its limitation day is 08/03/2028', form.limit === '08/03/2028', form.limit);
      const cells = await viewEntry(ctx, page, entry.id);
      s.check('the register entry holds the same values', cells['stay-decisionNumber'] === '145/QĐ-TĐC' && cells['stay-decisionDate'] === '2026-12-10' && cells['stay-legalBasisContent'] === 'chưa xác định được đối tượng' && cells['limitation-date'] === '08/03/2028', [cells['stay-decisionNumber'], cells['stay-decisionDate'], cells['stay-legalBasisContent'], cells['limitation-date']]);
      const after = await B.reportSuspensions(ctx, page, 'Vụ việc TĐC');
      s.check('the report TĐC (incidents) counts one more decision of suspension in the period', before.count !== null && after.count === before.count + 1, [before, after]);
      s.suspect('the report TĐC shows the row of the incident', 'the screen /reports/tdac is a table of counts per category; it lists no record, so there is no row of one incident with its number and days to read');
    },
  },

  'SDC-03-20': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0320', {});
      await B.suspendByApi(ctx, inc.id, {});
      const [first] = await ctx.q.entriesOfIncident(inc.code);
      await B.restoreByApi(ctx, first.id);
      const page = await ctx.page('cb1');
      const before = await viewEntry(ctx, page, first.id);
      await openSuspendFromForm(ctx, page, inc.id);
      await B.fillSuspend(ctx, page, { ...DECISION, decisionNumber: '201/QĐ-TĐC', decisionDate: '2026-12-11' });
      const done = await saveSuspend(ctx, page);
      s.check('the second suspension is saved', !!done.code, done.text);
      s.adapter(NO_SOURCE_SEARCH);
      const entries = await ctx.q.entriesOfIncident(inc.code);
      const fresh = entries.find((e) => e.id !== first.id);
      s.check('two entries of the incident, another code', entries.length === 2 && fresh && fresh.code !== first.code, entries.map((e) => [e.code, e.status]));
      const freshCells = await viewEntry(ctx, page, fresh.id);
      s.check('the new one is "Đang hiệu lực", "Lần thứ 2"', /Đang hiệu lực/.test(freshCells['stay-record-history']) && /Lần thứ 2/.test(freshCells['stay-record-history']), freshCells['stay-record-history']);
      const after = await viewEntry(ctx, page, first.id);
      s.check('the old one is "Đã phục hồi", "Lần thứ 1"', /Đã phục hồi/.test(after['stay-record-history']) && /Lần thứ 1/.test(after['stay-record-history']), after['stay-record-history']);
      const keys = ['stay-record-history', 'stay-decisionNumber', 'stay-decisionDate', 'stay-legalBasisClause', 'stay-legalBasisContent', 'stay-restoration', 'limitation-date'];
      s.check('every cell of the old entry reads as before', keys.every((k) => before[k] === after[k]), keys.filter((k) => before[k] !== after[k]).map((k) => [k, before[k], after[k]]));
      await B.goIncident(ctx, page, inc.id);
      await ui.tid(page, 'tab-nut-incident-tdc').click();
      await page.settle();
      const number = await ui.textOf(ui.tid(page, 'field-soQuyetDinhTamDinhChiVV'));
      const date = await ui.textOf(ui.tid(page, 'field-ngayTamDinhChiVV'));
      s.check('the incident carries the number and day of the second time', number === '201/QĐ-TĐC' && date === '11/12/2026', [number, date]);
      await timesCell(s, ctx, inc.code, await ui.textOf(ui.tid(page, 'field-soLanTamDinhChiVV')), 2);
    },
  },

  'SDC-03-21': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0321', { times: 3 });
      await B.newEntry(ctx, '0321-old', { incident: inc.id, status: 'RESTORED', previous: 'DANG_XAC_MINH', restore: ['02/QĐ-PH-MAU', '2026-06-01'] });
      const page = await ctx.page('cb1');
      await openSuspendFromForm(ctx, page, inc.id);
      await B.fillSuspend(ctx, page, { ...DECISION, decisionNumber: '77/QĐ-TĐC' });
      const done = await saveSuspend(ctx, page);
      s.check('the incident is suspended', !!done.code, done.text);
      const fresh = (await ctx.q.entriesOfIncident(inc.code)).find((e) => e.status === 'ACTIVE');
      const cells = await viewEntry(ctx, page, fresh.id);
      s.check('the new entry reads "Lần thứ 4", not 2', /Lần thứ 4\b/.test(cells['stay-record-history']), cells['stay-record-history']);
      await B.goIncident(ctx, page, inc.id);
      await ui.tid(page, 'tab-nut-incident-tdc').click();
      await page.settle();
      await timesCell(s, ctx, inc.code, await ui.textOf(ui.tid(page, 'field-soLanTamDinhChiVV')), 4);
    },
  },

  'SDC-03-30': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const inc = await incident(ctx, '0330', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08' });
      await B.suspendByApi(ctx, inc.id, {});
      const [first] = await ctx.q.entriesOfIncident(inc.code);
      const fix = await ctx.call('tt1', 'POST', `/stay-register/entries/${first.id}/limitation/manual`, { expectedUpdatedAt: B.iso(first.updatedAt), endsOn: '2030-03-08', reason: 'cộng thời gian đối tượng trốn theo văn bản VKS số 12' });
      if (fix.status >= 300) throw new Error(`precondition: the manual change answered ${fix.status} ${JSON.stringify(fix.body).slice(0, 300)}`);
      await B.restoreByApi(ctx, first.id);
      const page = await ctx.page('cb1');
      await openSuspendFromForm(ctx, page, inc.id);
      await ui.shows(ui.tid(page, 'suspend-incident-dialog').getByText(/Lần trước đã sửa tay/));
      const dialog = await ui.textOf(ui.tid(page, 'suspend-incident-dialog'));
      s.check('the limitation day shown is 08/03/2028', /Ngày hết thời hiệu 08\/03\/2028/.test(dialog), dialog);
      s.check('a hint names the earlier manual day and its reason', dialog.includes('Lần trước đã sửa tay: 08/03/2030, lý do cộng thời gian đối tượng trốn theo văn bản VKS số 12'), dialog);
      const inputs = await ui.tid(page, 'suspend-incident-dialog').locator('input, textarea').evaluateAll((els) => els.map((e) => e.value));
      s.check('08/03/2030 is typed into no cell', !inputs.some((v) => /2030/.test(v)), inputs);
      await B.fillSuspend(ctx, page, { ...DECISION, decisionNumber: '202/QĐ-TĐC' });
      const done = await saveSuspend(ctx, page);
      s.check('the second suspension is saved', !!done.code, done.text);
      const fresh = (await ctx.q.entriesOfIncident(inc.code)).find((e) => e.status === 'ACTIVE');
      const now = await viewEntry(ctx, page, fresh.id);
      s.check('the new entry: "Lần thứ 2", 08/03/2028, counted from the offence day, not by hand', /Lần thứ 2/.test(now['stay-record-history']) && now['limitation-date'] === '08/03/2028' && /08\/03\/2018 \+ 10 năm/.test(now['limitation-explanation'] ?? '') && !/Sửa tay/.test(now['limitation-preview'] ?? ''), [now['stay-record-history'], now['limitation-preview']]);
      const old = await viewEntry(ctx, page, first.id);
      s.check('the first entry stays "Đã phục hồi", 08/03/2030, "Sửa tay"', /Đã phục hồi/.test(old['stay-record-history']) && /08\/03\/2030/.test(old['limitation-section'] ?? '') && /[Ss]ửa tay/.test(old['limitation-section'] ?? ''), [old['stay-record-history'], old['limitation-section']]);
      await B.goIncident(ctx, page, inc.id);
      await ui.tid(page, 'tab-nut-incident-tdc').click();
      await page.settle();
      s.check('the incident form reads 08/03/2028', (await ui.textOf(ui.tid(page, 'field-ngayHetThoiHieuVV'))) === '08/03/2028', await ui.textOf(ui.tid(page, 'field-ngayHetThoiHieuVV')));
      const never = await incident(ctx, '0330XM', {});
      await openSuspendFromForm(ctx, page, never.id);
      await page.settle(800);
      s.check('an incident never changed by hand has no hint', !/Lần trước/.test(await ui.textOf(ui.tid(page, 'suspend-incident-dialog'))));
    },
  },
};

/** The stored count is what AC-30 and AC-31 ask; the cell the text reads is on no form of the product. */
async function timesCell(s, ctx, code, shown, expected) {
  const stored = Number((await ctx.q.incident(code)).soLanTamDinhChiVV);
  s.check(`the stored count of suspensions is ${expected}`, stored === expected, stored);
  if (shown) return s.check(`the incident form reads ${expected} suspensions`, shown === String(expected), shown);
  s.note('no screen of the incident says how many times it was suspended; only the register entry says "Lần thứ N"');
  return s.suspect('the incident form reads "số lần TĐC"', 'neither the incident form nor the legacy layout it follows has that cell, and no AC asks for one: AC-30 and AC-31 are about the stored column, checked above');
}

/** The seeded fault: the server's officer of the dialog default is moved away, so SDC-03-04 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Bính' WHERE "id" = 'uat-u-cb1'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Bình' WHERE "id" = 'uat-u-cb1'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
