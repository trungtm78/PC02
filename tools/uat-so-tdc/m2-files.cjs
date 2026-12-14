/**
 * The Excel files of the sample data as `uat/approved/_bo-du-lieu-mau.md` DEFINES them ("Tệp Excel"), written for the
 * people and teams of this runner (T1 and the officers of the named set). Every sheet is written by the product's own
 * layout code through `sinh-tep-excel.cjs`, so each file is as valid as one the register exports.
 *
 *   F-300          300 clean rows of the register of incidents, unit T1
 *   F-300-LOI      300 rows of T1: sheet rows 17, 58, 120, 233 (as Excel and the preview number them) name the team "Tổ công tác Số 1A" (no such team); 6 rows repeat an
 *                  entry "Đang hiệu lực" of T1 that is already in the register (number + decision day + unit)
 *   F-300-SUA      F-300-LOI with the four team names put right
 *   F-2000         2,000 clean rows of T1
 *   F-SAI-TIEU-DE  one header cell changed;  F-MACRO  a file with a macro part
 *
 * The files the Task 103 loader wrote (`m73-*.xlsx`) spread their rows over four teams and carry other faults than the
 * ones SPEC 7.3 names, so they cannot stand for these labels.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const X = require('./sinh-tep-excel.cjs');

const NAMES = {
  'F-300': 'm2-300-dong-sach.xlsx',
  'F-300-LOI': 'm2-300-dong-4-ten-to-sai-6-trung.xlsx',
  'F-300-SUA': 'm2-300-dong-da-sua-ten-to.xlsx',
  'F-2000': 'm2-2000-dong.xlsx',
  'F-SAI-TIEU-DE': 'm2-sai-tieu-de.xlsx',
  'F-MACRO': 'm2-co-macro.xlsx',
};
/** Rows of F-2000 carry this run's tag in their numbers: a second run imports 2,000 new rows, not 2,000 duplicates. */
const RUN = Date.now().toString(36).slice(-5).toUpperCase();
/** Row numbers of the SHEET (what the preview shows); the data of the register sheets starts at row 5. */
const BAD_ROWS = [17, 58, 120, 233];
const FIRST_DATA_ROW = 5;
const OFFICERS = ['cb1', 'tt1', 'ht'];
const SEVERITIES = ['IT_NGHIEM_TRONG', 'NGHIEM_TRONG', 'RAT_NGHIEM_TRONG'];
const YEARS = { IT_NGHIEM_TRONG: 5, NGHIEM_TRONG: 10, RAT_NGHIEM_TRONG: 15 };
const CLAUSES = ['điểm a khoản 1 Điều 148 BLTTHS', 'điểm b khoản 1 Điều 148 BLTTHS', 'điểm c khoản 1 Điều 148 BLTTHS'];

const iso = (d) => d.toISOString().slice(0, 10);
const plus = (text, days) => iso(new Date(new Date(`${text}T00:00:00Z`).getTime() + days * 86400000));
const plusYears = (text, years) => `${Number(text.slice(0, 4)) + years}${text.slice(4)}`;

/** `count` sound rows of T1: numbers `${prefix}n/QĐ-TĐC`, a decision day on or before 11/12/2026. */
function rows(prefix, count) {
  return Array.from({ length: count }, (_, i) => {
    const severity = SEVERITIES[i % 3];
    const occurredOn = plus('2022-01-01', (i * 3) % 900);
    const decisionDate = plus('2025-01-02', (i * 2) % 700);
    return {
      id: `${prefix}${i + 1}`, article: 173, content: `${prefix}${i + 1}: Vụ việc mẫu của tệp Excel`, occurredOn, severity,
      decisionNumber: `${prefix}${i + 1}/QĐ-TĐC`, decisionDate, team: 't1', officer: OFFICERS[i % 3],
      D: plusYears(occurredOn, YEARS[severity]), note: null, legalBasisClause: CLAUSES[i % 3],
    };
  });
}

/** The six entries of T1 "Đang hiệu lực" the faulty file repeats: the named, hand-typed or door entries of the set. */
async function entriesToRepeat(pg) {
  const r = await pg.query(
    `SELECT "decisionNumber", to_char("decisionDate", 'YYYY-MM-DD') AS d, "severity"::text AS severity, to_char("occurredOn", 'YYYY-MM-DD') AS occ
       FROM "stay_entries" WHERE "register" = 'SUSPENSION' AND "recordKind" = 'INCIDENT' AND "status" = 'ACTIVE' AND "assignedTeamId" = $1
        AND "id" LIKE 'uat-e-R-%' AND "occurredOn" IS NOT NULL AND "severity" IS NOT NULL AND "decisionNumber" IS NOT NULL AND "decisionDate" IS NOT NULL AND "archivedAt" IS NULL
      ORDER BY "id" LIMIT 6`,
    [L.TEAMS.t1.id],
  );
  if (r.rows.length < 6) throw new Error(`only ${r.rows.length} entries of T1 in force to repeat`);
  return r.rows;
}

/** Writes the six files into `dir` (always rewritten: the rows to repeat are read from the database as it is now). */
async function ensureFiles(pg, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const teamNames = { t1: L.TEAMS.t1.name, bad: `${L.TEAMS.t1.name}A` };
  const officerNames = Object.fromEntries(OFFICERS.map((k) => [k, { lastName: L.PEOPLE[k][1], firstName: L.PEOPLE[k][2] }]));
  const clean = rows('P', 300);
  const faulty = rows('Q', 300);
  const repeat = await entriesToRepeat(pg);
  repeat.forEach((e, i) => {
    faulty[140 + i * 7] = { ...faulty[140 + i * 7], decisionNumber: e.decisionNumber, decisionDate: e.d, severity: e.severity, occurredOn: e.occ, D: plusYears(e.occ, YEARS[e.severity]) };
  });
  const fixed = faulty.map((r) => ({ ...r }));
  const broken = faulty.map((r, i) => (BAD_ROWS.includes(i + FIRST_DATA_ROW) ? { ...r, team: 'bad' } : r));
  const files = {
    [NAMES['F-300']]: await X.sheetFile(clean, teamNames, officerNames),
    [NAMES['F-300-LOI']]: await X.sheetFile(broken, teamNames, officerNames),
    [NAMES['F-300-SUA']]: await X.sheetFile(fixed, teamNames, officerNames),
    [NAMES['F-2000']]: await X.sheetFile(rows(`R${RUN}-`, 2000), teamNames, officerNames),
  };
  const small = await X.sheetFile(clean.slice(0, 20), teamNames, officerNames);
  files[NAMES['F-SAI-TIEU-DE']] = await X.withWrongHeader(small);
  files[NAMES['F-MACRO']] = await X.withMacro(small);
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), bytes);
  return { dir, names: Object.keys(files), repeated: repeat.map((e) => e.decisionNumber) };
}

module.exports = { NAMES, BAD_ROWS, ensureFiles, rows };
