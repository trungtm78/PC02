/**
 * DEMO records of the clip "Quy trình và hạn xử lý", made through the HTTP API (never by editing tables): petitions
 * received on past days so that their first step falls in each warning band today, one petition whose flow is only
 * proposed, one waiting for the leader's decision. Every name is invented. Idempotent: what is there is kept.
 */
import fs from 'fs';
import path from 'path';
import { api, cast, userOf, WORK, teamIdByCode } from './demo-shared.mjs';

export const FLOW_NAME = 'Giải quyết đơn tố cáo (demo)';
export const TYPE_NAME = cast.informationTypes[0].name; // "Đơn tố cáo"
const rows = (body) => (Array.isArray(body) ? body : body?.data ?? body?.items ?? body?.flows ?? []);
const unwrap = (body) => body?.data ?? body;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Today in Việt Nam, as YYYY-MM-DD, moved by `days`. */
export function vnDay(days = 0) {
  return new Date(Date.now() + 7 * 3600e3 + days * 86400e3).toISOString().slice(0, 10);
}
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400e3);

async function workingDayTest() {
  const year = unwrap(await api('admin', 'GET', `/processing-calendar/years/${vnDay().slice(0, 4)}`));
  const weekend = new Set(year.weekendDays ?? [0, 6]);
  const special = new Map((year.days ?? []).map((d) => [String(d.date).slice(0, 10), d.kind]));
  return (ymd) => {
    const kind = special.get(ymd);
    if (kind) return kind === 'WORKING';
    return !weekend.has(new Date(`${ymd}T00:00:00Z`).getUTCDay());
  };
}

/** The band of the first step (3 working days, red 1 / yellow 2 / green 3) of a petition received on `ymd`. */
function firstStepBand(ymd, isWorking) {
  let due = ymd;
  for (let left = 3; left > 0; ) { due = addDays(due, 1); if (isWorking(due)) left -= 1; }
  const remaining = diffDays(due, vnDay());
  if (remaining < 0) return 'OVERDUE';
  if (remaining <= 1) return 'RED';
  if (remaining <= 2) return 'YELLOW';
  if (remaining <= 3) return 'GREEN';
  return 'NONE';
}

export async function crimeId() {
  const found = rows(await api('admin', 'GET', `/crimes?search=${encodeURIComponent('lừa đảo')}`));
  if (!found.length) throw new Error('no crime in the catalogue to put on a petition');
  return found[0].id;
}

export async function petitionBySummary(summary) {
  const list = rows(unwrap(await api('admin', 'GET', `/petitions?search=${encodeURIComponent(summary)}&limit=50`)));
  return list.find((p) => p.summary === summary) ?? null;
}

export const recordOf = async (who, id) => unwrap(await api(who, 'GET', `/processing/records/PETITION/${id}`));

/** Waits for the flow of a new petition (the server applies it a moment after the save). */
export async function waitForFlow(who, id) {
  for (let i = 0; i < 30; i++) {
    try { return await recordOf(who, id); } catch (_e) { await sleep(1000); }
  }
  throw new Error(`the petition ${id} never got a flow`);
}

/** @returns the petition (existing or new) and its record flow. */
export async function ensurePetition({ who, teamCode, summary, sender, received, type = TYPE_NAME, phone }) {
  let petition = await petitionBySummary(summary);
  if (!petition) {
    petition = unwrap(await api(who, 'POST', '/petitions', {
      receivedDate: received, gioTiepNhan: '08:30', senderName: sender, senderPhone: phone, petitionType: 'TO_CAO',
      loaiThongTin: type, assignedTeamId: await teamIdByCode(teamCode), crimeChinhId: await crimeId(), summary,
      detailContent: `${summary}: nội dung minh hoạ cho video hướng dẫn, không phải hồ sơ thật.`,
    }));
  }
  return { petition, record: await waitForFlow(who, petition.id) };
}

const command = async (who, id, url, body = {}) => {
  const record = await recordOf(who, id);
  return unwrap(await api(who, 'POST', `/processing/records/PETITION/${id}${url}`, { ...body, expectedRevision: record.revision }));
};
const stepNamed = (record, name) => {
  const step = record.steps.find((s) => s.name === name);
  if (!step) throw new Error(`the record has no step "${name}" (flow: ${record.flowName})`);
  return step;
};

export async function assign(who, id, stepName, assignee, role = 'MAIN') {
  const record = await recordOf(who, id);
  const step = stepNamed(record, stepName);
  const party = step.parties.find((p) => p.role === role);
  if (party.assigneeUserId) return;
  await command(who, id, `/steps/${step.stepKey}/parties/${party.id}/assignee`, { userId: userOf(assignee) });
}

export async function complete(who, id, stepName) {
  const step = stepNamed(await recordOf(who, id), stepName);
  if (step.status === 'OPEN') await command(who, id, `/steps/${step.stepKey}/complete`);
}

export async function report(who, id, stepName, body) {
  const step = stepNamed(await recordOf(who, id), stepName);
  if (step.status === 'OPEN') await command(who, id, `/steps/${step.stepKey}/reports`, body);
}

export async function nudge(who, id, stepName, message) {
  const step = stepNamed(await recordOf(who, id), stepName);
  try {
    await api(who, 'POST', `/processing/records/PETITION/${id}/steps/${step.stepKey}/nudge`, { message });
  } catch (e) {
    if (!/NUDGE_TOO_SOON/.test(e.message)) throw e;
  }
}

export const STEP = { first: 'Tiếp nhận và phân loại', verify: 'Xác minh', check: 'Kiểm tra kết quả', conclude: 'Kết luận và trả lời' };

/** The petition the clip follows on screen: received today, held by Tổ Điều tra số 1. */
export const mainPetition = () =>
  ensurePetition({ who: 'dung', teamCode: 'DT1', summary: 'Đơn tố giác demo 01', sender: 'Nguyễn Thị Hoa (demo)', received: vnDay(), phone: '0900000101' });

/** A petition whose last step waits for the leader: steps 1–3 done, the result report of step 4 sent. */
export async function petitionAwaitingDecision() {
  const { petition } = await ensurePetition({ who: 'dung', teamCode: 'DT1', summary: 'Đơn tố giác demo 02', sender: 'Trần Văn Lâm (demo)', received: vnDay(-1), phone: '0900000102' });
  const id = petition.id;
  await assign('dung', id, STEP.first, 'giang');
  await complete('dung', id, STEP.first);
  await report('giang', id, STEP.verify, {
    kind: 'RESULT', doneWork: 'Đã làm việc với người tố cáo và người bị tố cáo, thu thập tài liệu liên quan.',
    findings: 'Nội dung tố cáo có cơ sở một phần (minh hoạ).', proposalKind: 'REPLY', proposalContent: 'Đề xuất kết luận và trả lời người tố cáo.',
  });
  await complete('dung', id, STEP.check);
  await report('giang', id, STEP.conclude, {
    kind: 'RESULT', doneWork: 'Đã dự thảo kết luận nội dung tố cáo và thông báo kết quả cho người tố cáo.',
    findings: 'Tố cáo đúng một phần; đã làm rõ trách nhiệm của các bên liên quan (minh hoạ).',
    proposalKind: 'REPLY', proposalBasis: 'Điều 30 Luật Tố cáo 2018 (minh hoạ)', proposalContent: 'Đề xuất ban hành kết luận và trả lời đơn trong hạn.',
  });
  return id;
}

const BAND_PLAN = [
  { n: '03', band: 'GREEN', team: 'DT1', who: 'dung', sender: 'Lê Văn Phúc (demo)', assignee: 'giang' },
  { n: '04', band: 'YELLOW', team: 'DT1', who: 'dung', sender: 'Phạm Thị Mai (demo)', assignee: 'giang' },
  { n: '05', band: 'RED', team: 'DT1', who: 'dung', sender: 'Hoàng Văn Sơn (demo)' },
  { n: '06', band: 'OVERDUE', team: 'DT1', who: 'dung', sender: 'Vũ Thị Lan (demo)', assignee: 'giang' },
  { n: '07', band: 'YELLOW', team: 'DT2', who: 'hai', sender: 'Đặng Văn Tùng (demo)', assignee: 'khanh' },
  { n: '08', band: 'OVERDUE', team: 'DT2', who: 'hai', sender: 'Bùi Thị Ngọc (demo)' },
  { n: '09', band: 'GREEN', team: 'DT2', who: 'hai', sender: 'Đỗ Văn Kiên (demo)', assignee: 'khanh' },
  // Finished late: its first step is completed after the deadline, which shows in the on-time rate.
  { n: '10', band: 'OVERDUE', team: 'DT2', who: 'hai', sender: 'Ngô Thị Hạnh (demo)', completeLate: true },
];

/**
 * One petition per line of the plan, received on the most recent day that puts its first step in the wanted band
 * TODAY (the dates move with the calendar, the bands do not). Returns { band: [petition ids] }.
 */
export async function ensureBandPetitions() {
  const isWorking = await workingDayTest();
  const dayFor = (band) => {
    for (let back = 0; back <= 14; back++) if (firstStepBand(vnDay(-back), isWorking) === band) return vnDay(-back);
    throw new Error(`no received date of the last two weeks gives the band ${band}`);
  };
  const byBand = {};
  for (const line of BAND_PLAN) {
    const summary = `Đơn tố giác demo ${line.n}`;
    const existed = await petitionBySummary(summary);
    const { petition } = await ensurePetition({ who: line.who, teamCode: line.team, summary, sender: line.sender, received: dayFor(line.band), phone: `09000001${line.n}` });
    if (!existed) {
      if (line.assignee) await assign(line.who, petition.id, STEP.first, line.assignee);
      if (line.completeLate) await complete(line.who, petition.id, STEP.first);
    }
    (byBand[line.band] ??= []).push(petition.id);
  }
  return byBand;
}

/** A petition whose information type is not in the catalogue: its flow is only PROPOSED until someone confirms. */
export async function petitionWithProposedFlow() {
  const { petition, record } = await ensurePetition({
    who: 'dung', teamCode: 'DT1', summary: 'Đơn phản ánh demo 11', sender: 'Trịnh Văn Bảo (demo)', received: vnDay(-1),
    type: 'Phản ánh qua đường dây nóng', phone: '0900000111',
  });
  return { id: petition.id, confirmed: record.confirmed };
}

/** A small PDF to attach to a report (one page, one line of text). */
export function demoAttachment() {
  const file = path.join(WORK, 'bien-ban-xac-minh-demo.pdf');
  if (!fs.existsSync(file)) {
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      null,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    const stream = 'BT /F1 16 Tf 72 760 Td (Bien ban xac minh - tai lieu MINH HOA cho video huong dan) Tj ET';
    objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    let body = '%PDF-1.4\n';
    const offsets = [];
    objects.forEach((object, i) => { offsets.push(body.length); body += `${i + 1} 0 obj\n${object}\nendobj\n`; });
    const xref = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    fs.mkdirSync(WORK, { recursive: true });
    fs.writeFileSync(file, body, 'latin1');
  }
  return file;
}
