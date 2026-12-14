/**
 * The legal actions of a governed Vụ án, driven over HTTP the way the screens do: draft, submit to a reviewer,
 * approve, execute. Used by V-12, V-15, V-17 and the second half of SDC-03-28. The published rule version is the one of
 * the release step (REL-RULE, runbook so-tdc-phat-hanh-quy-tac.md).
 */
const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');

const { ok2xx, said } = M;
const iso = (d) => new Date(d).toISOString();
const data = (r) => r.body?.data ?? r.body ?? {};
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

module.exports = (C, H) => {
  const { uniq } = H;

  /** Runs `body` with the governance switch on, and puts it back. */
  async function governed(ctx, body) {
    const flag = (await ctx.q.one(`SELECT "enabled" FROM "feature_flags" WHERE "key" = 'CASE_GOVERNANCE_V1'`))?.enabled;
    await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'CASE_GOVERNANCE_V1'`);
    await L.sleep(1500);
    try {
      return await body();
    } finally {
      await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [flag]);
      await L.sleep(1200);
    }
  }

  /** The published version that holds `code`; the release step is run first when no version holds the two new actions. */
  async function versionWith(ctx, code) {
    const find = () => ctx.q.one(`SELECT "id" FROM "case_rule_versions" WHERE "status" = 'PUBLISHED' AND position($1 in "definition"::text) > 0 AND position('DISCONTINUE_SUSPENDED' in "definition"::text) > 0 ORDER BY "publishedAt" DESC LIMIT 1`, [`"${code}"`]);
    if (!(await find())) await C.releaseNow(ctx);
    const row = await find();
    if (!row) throw new Error(`no published rule version holds ${code}`);
    return row.id;
  }

  /** A Vụ án of T1 (officer cb1) already taken over by governance. */
  async function governedCase(ctx, label, { status = 'TAM_DINH_CHI', phase = null, subjects = [] } = {}) {
    const id = await M.fixture(ctx.pg, (S) => S.legalCase(ctx.pg, `VA-M2-${label}-${uniq()}`, { status, severity: 'IT_NGHIEM_TRONG', occurredOn: '2019-01-01', subjects }));
    await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = $2 WHERE "id" = $1`, [id, phase]);
    return id;
  }

  async function uploadDocument(ctx, who, caseId, title) {
    const form = new FormData();
    form.append('file', new Blob([PDF], { type: 'application/pdf' }), 'quyet-dinh.pdf');
    form.append('title', title);
    form.append('caseId', caseId);
    const res = await fetch(`${ctx.base}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${ctx.tk[who]}` }, body: form });
    const body = await res.json().catch(() => ({}));
    const id = body?.data?.id ?? body?.id;
    if (!id) throw new Error(`the source document was not stored: HTTP ${res.status}`);
    return id;
  }

  const stampOf = async (ctx, table, id) => ctx.q.one(`SELECT * FROM "${table}" WHERE "id" = $1`, [id]);
  async function version(ctx, caseId, requestId) {
    const record = await stampOf(ctx, 'cases', caseId);
    const request = requestId ? await stampOf(ctx, 'case_action_requests', requestId) : null;
    return { requestKey: `m2-act-${uniq()}`, expectedUpdatedAt: iso(record.updatedAt), ...(request ? { expectedAggregateUpdatedAt: iso(request.updatedAt), expectedRevision: request.revision } : {}) };
  }

  /**
   * cb1 drafts and submits the action; `until` 'submitted' stops there, 'executed' lets tt1 approve and execute it.
   * Returns { requestId, draft, submit, review, execute } with the answers.
   */
  async function act(ctx, caseId, actionCode, { number, legalBasis = 'Điều 148 BLTTHS 2015', payload = {}, until = 'executed' } = {}) {
    const ruleVersionId = await versionWith(ctx, actionCode);
    const docId = await uploadDocument(ctx, 'cb1', caseId, `QĐ ${number}`);
    const decision = { type: 'DECISION', number, date: '2026-12-10', effectiveDate: '2026-12-10', issuer: 'Cơ quan CSĐT (UAT)', signatory: 'Thủ trưởng (UAT)', legalBasis, sourceDocumentId: docId };
    const out = {};
    out.draft = await ctx.call('cb1', 'POST', `/cases/${caseId}/actions`, { ...(await version(ctx, caseId)), actionCode, ruleVersionId, payload: { decision, ...payload } });
    out.requestId = data(out.draft).id;
    if (!out.requestId) return out;
    out.submit = await ctx.call('cb1', 'POST', `/cases/${caseId}/actions/${out.requestId}/submit`, { ...(await version(ctx, caseId, out.requestId)), reviewerId: L.userId('tt1') });
    if (until === 'submitted' || !ok2xx(out.submit)) return out;
    out.review = await ctx.call('tt1', 'POST', `/cases/${caseId}/actions/${out.requestId}/review`, { ...(await version(ctx, caseId, out.requestId)), approve: true, note: 'Đã đối chiếu hồ sơ' });
    if (!ok2xx(out.review)) return out;
    out.execute = await ctx.call('tt1', 'POST', `/cases/${caseId}/actions/${out.requestId}/execute`, await version(ctx, caseId, out.requestId));
    return out;
  }
  const answers = (out) => ['draft', 'submit', 'review', 'execute'].filter((k) => out[k]).map((k) => `${k}: ${said(out[k])}`);

  const caseStatus = async (ctx, id) => (await ctx.q.one(`SELECT "status"::text AS status FROM "cases" WHERE "id" = $1`, [id])).status;
  const entriesOf = (ctx, caseId) => ctx.q.many(`SELECT "id", "register"::text AS register, "status"::text AS status, "expiryConfirmed", "previousEntryId" FROM "stay_entries" WHERE "caseId" = $1 ORDER BY "createdAt"`, [caseId]);
  const suspensionEntry = (ctx, label, caseId, over) => M.fixture(ctx.pg, (S) => S.entry(ctx.pg, `${label}-${uniq()}`, { case: caseId, kind: 'CASE', previous: 'DANG_DIEU_TRA', severity: 'IT_NGHIEM_TRONG', occurredOn: '2019-01-01', decisionNumber: `${label}/QĐ-TĐC`, D: '2030-01-01', ...over }));

  async function expiryThenDiscontinue(s, ctx) {
    s.adapter('the dialogs were replaced by draft, submit, approve and execute over HTTP under the rule version of the release step; the registers were read by SQL');
    await governed(ctx, async () => {
      const caseId = await governedCase(ctx, 'V12');
      await suspensionEntry(ctx, 'M2-V12', caseId, { D: '2024-01-01' });
      const first = await act(ctx, caseId, 'REVIEW_EXPIRY', { number: `V12a-${uniq()}/QĐ`, payload: { expirationEvaluation: 'EXPIRED_VERIFIED' } });
      s.check('REVIEW_EXPIRY is drafted, submitted, approved and executed', !!first.execute && ok2xx(first.execute), answers(first));
      let entries = await entriesOf(ctx, caseId);
      s.check('after it the suspension row is still in force, marked "Đã xác nhận hết thời hiệu"', entries.length === 1 && entries[0].status === 'ACTIVE' && entries[0].expiryConfirmed === true, entries);
      const second = await act(ctx, caseId, 'DISCONTINUE_EXPIRED', { number: `V12b-${uniq()}/QĐ`, payload: { expirationEvaluation: 'EXPIRED_VERIFIED' } });
      s.check('DISCONTINUE_EXPIRED is executed', !!second.execute && ok2xx(second.execute), answers(second));
      entries = await entriesOf(ctx, caseId);
      const stay = entries.find((e) => e.register === 'SUSPENSION');
      const end = entries.find((e) => e.register === 'DISCONTINUATION');
      s.check('the case is "Đình chỉ", the suspension row closed "Chuyển đình chỉ"', (await caseStatus(ctx, caseId)) === 'DINH_CHI' && stay?.status === 'MOVED_TO_DISCONTINUATION', [await caseStatus(ctx, caseId), stay?.status]);
      s.check('the discontinuation register has a new row linked to it', end?.status === 'ACTIVE' && end?.previousEntryId === stay?.id, end);
    });
  }
  async function submittedOnly(s, ctx) {
    s.adapter('the dialog was replaced by draft and submit over HTTP; the register and the case were read by SQL');
    await governed(ctx, async () => {
      const caseId = await governedCase(ctx, 'V15', { status: 'DANG_DIEU_TRA', phase: 'INITIAL' });
      const out = await act(ctx, caseId, 'SUSPEND_INITIAL', { number: `V15-${uniq()}/QĐ`, until: 'submitted' });
      s.check('the suspension action is submitted and not approved', !!out.submit && ok2xx(out.submit), answers(out));
      s.check('the register has no row yet', (await entriesOf(ctx, caseId)).length === 0);
      s.check('the case status has not changed', (await caseStatus(ctx, caseId)) === 'DANG_DIEU_TRA', await caseStatus(ctx, caseId));
    });
  }
  async function discontinueSuspended(s, ctx) {
    s.adapter('the dialog was replaced by draft, submit, approve and execute over HTTP under the rule version of the release step; the registers were read by SQL');
    await governed(ctx, async () => {
      const caseId = await governedCase(ctx, 'V17');
      await suspensionEntry(ctx, 'M2-V17', caseId, {});
      const out = await act(ctx, caseId, 'DISCONTINUE_SUSPENDED', { number: `V17-${uniq()}/QĐ-ĐC`, legalBasis: 'hành vi không cấu thành tội phạm', payload: { register: { reasonCodes: otherThanExpiry() } } });
      s.check('DISCONTINUE_SUSPENDED is executed', !!out.execute && ok2xx(out.execute), answers(out));
      const entries = await entriesOf(ctx, caseId);
      const stay = entries.find((e) => e.register === 'SUSPENSION');
      const end = entries.find((e) => e.register === 'DISCONTINUATION');
      s.check('the case is "Đình chỉ", the suspension row closed "Chuyển đình chỉ"', (await caseStatus(ctx, caseId)) === 'DINH_CHI' && stay?.status === 'MOVED_TO_DISCONTINUATION', [await caseStatus(ctx, caseId), stay?.status]);
      s.check('the discontinuation register has a new row linked to it', end?.status === 'ACTIVE' && end?.previousEntryId === stay?.id, end);
    });
  }
  /** The ground of V-17 and SDC-03-28: a code of LyDoKhongKhoiTo that is not the expiry (BR-33). */
  const otherThanExpiry = () => ['HANH_VI_KHONG_CAU_THANH_TOI_PHAM'];

  Object.assign(C.examplesMore, { 'V-12': expiryThenDiscontinue, 'V-15': submittedOnly, 'V-17': discontinueSuspended });
  C.governance = { governed, act, answers, otherThanExpiry };

  /** SDC-03-28, the step the release alone does not do: both actions submitted after the release, waiting for approval. */
  C.submitAfterRelease = async (s, ctx) => {
    await governed(ctx, async () => {
      const va = (await ctx.q.caseOf('VA-2BC')).id;
      const dc = (await ctx.q.caseOf('VA-DC-1')).id;
      // The named set puts both cases in the phase INITIAL, which no action of the system leaves on a suspended or a
      // discontinued case (every suspension and discontinuation action ends in no phase): set as the system would.
      s.adapter('VA-2BC and VA-DC-1 of the named set carry the investigation phase INITIAL, a state no action produces on a suspended or discontinued case; the phase was cleared for the two submissions and put back');
      const phases = await ctx.q.many(`SELECT "id", "investigationPhase"::text AS phase FROM "cases" WHERE "id" = ANY($1)`, [[va, dc]]);
      await ctx.pg.query(`UPDATE "cases" SET "investigationPhase" = NULL WHERE "id" = ANY($1)`, [[va, dc]]);
      const made = [];
      for (const [caseId, code, number, legalBasis, payload] of [
        [va, 'DISCONTINUE_SUSPENDED', '13/QĐ-ĐC', 'hành vi không cấu thành tội phạm', { register: { reasonCodes: otherThanExpiry() } }],
        [dc, 'RESTORE_DISCONTINUED', '11/QĐ-PH', 'có căn cứ mới', { deadlineFacts: { restoration: { date: '2026-12-10', quality: 'VERIFIED', sourceReferenceIds: [] }, gravity: 'IT_NGHIEM_TRONG' } }],
      ]) {
        const out = await act(ctx, caseId, code, { number, legalBasis, payload, until: 'submitted' });
        const state = out.requestId ? (await ctx.q.one(`SELECT "status"::text AS status FROM "case_action_requests" WHERE "id" = $1`, [out.requestId])).status : null;
        s.check(`${code} can be submitted after the release and waits for approval`, !!out.submit && ok2xx(out.submit) && state === 'SUBMITTED', [...answers(out), state]);
        if (out.requestId) made.push(out.requestId);
      }
      // The named cases are left as found: the two requests of this check are removed.
      await ctx.pg.query(`DELETE FROM "case_action_requests" WHERE "id" = ANY($1)`, [made]);
      for (const c of phases) await ctx.pg.query(`UPDATE "cases" SET "investigationPhase" = $2 WHERE "id" = $1`, [c.id, c.phase]);
    });
  };
};
