/** Ward requests of the sample data, through the API: `ph` of ward A writes, `td` of PC02 decides. */
const L = require('./lib.cjs');

async function wardKit(api, pg, run) {
  const teams = L.readState().teams;
  const crime = (await pg.query('SELECT "id" FROM "crimes" ORDER BY "code" LIMIT 1')).rows[0].id;
  const step = async (who, method, url, body) => {
    const res = await api.call(who, method, url, body);
    if (res.status >= 300) throw new Error(`ward ${url.split('/').pop()} by ${who}: ${L.brief(res)} ${L.short(res.body?.details ?? res.body?.error?.details ?? '')}`);
    return L.d(res);
  };
  const inv = await step('ph', 'POST', '/ward-investigators', { teamId: teams.ph, fullName: `Cán bộ điều tra UATDV ${run} ${Date.now()}`, allowSameName: true });
  const content = (name) => ({
    caseType: 'CASE', kind: 'NEW', crimeId: crime, summary: `${name} UATDV ${run}`, content: `Nội dung ${name} UATDV ${run}`, discoveredOn: '2026-11-10', place: 'Hẻm 12',
    subjectsUnknown: true, subjects: [], proposedInvestigatorId: inv.id, entryOfficerName: 'Cán bộ UATDV', entryOfficerPhone: '0901234567',
  });
  const read = (id, who = 'td') => step(who, 'GET', `/ward-assignments/${id}`);
  const stamped = async (who, method, id, path, body = {}) => api.call(who, method, `/ward-assignments/${id}${path}`, { expectedUpdatedAt: (await read(id)).updatedAt, ...body });
  const must = async (who, method, id, path, body) => {
    const res = await stamped(who, method, id, path, body);
    if (res.status >= 300) throw new Error(`ward ${path} by ${who}: ${L.brief(res)}`);
    return res;
  };
  /** A request of ward A brought to `state`; `extra` = more fields of the form (the contacts). */
  async function make(name, state = 'DRAFT', extra = {}) {
    const w = await step('ph', 'POST', '/ward-assignments', { ...content(name), ...extra });
    if (state !== 'DRAFT') await must('ph', 'POST', w.id, '/submit');
    if (state === 'RETURNED') await must('td', 'POST', w.id, '/return', { reasonText: 'UATDV bổ sung', requirements: ['Bổ sung nội dung'] });
    if (state === 'APPROVED') {
      await must('td', 'POST', w.id, '/approve', { assignedInvestigatorId: inv.id, requirements: ['Báo kết quả trước hạn'] });
      const decision = (await read(w.id)).rounds.flatMap((r) => r.decisions ?? []).find((x) => x.kind === 'APPROVE');
      await step('td', 'POST', `/ward-assignments/${w.id}/decisions/${decision.id}/slip`, {});
      return { id: w.id, decisionId: decision.id };
    }
    return { id: w.id };
  }
  return { teams, content, investigatorId: inv.id, read, stamped, make, step };
}

module.exports = { wardKit };
