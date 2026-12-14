/**
 * The PLAN of the sample data of SPEC 7.3 (Task 103): pure functions, no database, no network, no clock of their own.
 * `buildPlan({ today })` says, for one day and one seed, every record and entry to write and what each must come to;
 * `gieo-du-lieu.cjs` writes them through the real API and `sinh-tep-excel.cjs` lays the Excel rows out.
 *
 * ORACLE. The numbers this plan must reach are the table of SPEC 7.3, `EXPECTED` below, copied from the SPEC and from
 * nothing else. The calendar and the alert-level arithmetic here are this file's own (SPEC BR-08, BR-10, BR-13): the
 * product's code is not read to decide what the product must answer, so a fault in it shows as a count that differs.
 *
 * The alert levels move with the day: the dates of the entries are written RELATIVE to `today`, and the plan of another
 * day has other dates. A second load on a later day finds the entries of the first (by their keys) and adds nothing; the
 * levels it then reads are those of the new day, and the table of counts says so.
 */

// ── deterministic random numbers ─────────────────────────────────────────────────────────────────────────────────
/** mulberry32: a 32-bit generator, small and fixed (the same seed gives the same plan on every machine). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED = 7310;

function randoms(rnd) {
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const shuffle = (list) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  /** One of `items` by weights (numbers, any scale). */
  const weighted = (items, weights) => {
    const total = weights.reduce((a, b) => a + b, 0);
    let x = rnd() * total;
    for (let i = 0; i < items.length; i += 1) {
      x -= weights[i];
      if (x < 0) return items[i];
    }
    return items[items.length - 1];
  };
  return { int, pick, shuffle, weighted };
}

// ── the calendar: days as 'YYYY-MM-DD', arithmetic in UTC (Viet Nam has no daylight saving) ─────────────────────
const MS_DAY = 86_400_000;
const parse = (d) => Date.parse(`${d}T00:00:00Z`);
const text = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d, n) => text(parse(d) + n * MS_DAY);
const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / MS_DAY);
const lastDayOfMonth = (y, m1) => new Date(Date.UTC(y, m1, 0)).getUTCDate();
/** Calendar months, keeping the day, cut back to the last day of a shorter month (31/05 minus 3 months = 28/02). */
function addMonths(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(Math.min(day, lastDayOfMonth(ny, nm))).padStart(2, '0')}`;
}
const addYears = (d, n) => addMonths(d, n * 12);
const todayVn = (now = Date.now()) => text(now + 7 * 3600 * 1000);

// ── the rules of the SPEC, written here ──────────────────────────────────────────────────────────────────────────
/** BR-08 default years by classification. */
const SEVERITY_YEARS = { IT_NGHIEM_TRONG: 5, NGHIEM_TRONG: 10, RAT_NGHIEM_TRONG: 15, DAC_BIET_NGHIEM_TRONG: 20 };
const SEVERITIES = Object.keys(SEVERITY_YEARS);
/** BR-10: 12 / 6 / 3 months before the last day D. */
const THRESHOLDS = { green: 12, yellow: 6, red: 3 };
const LEVELS = ['NONE', 'GREEN', 'YELLOW', 'RED', 'EXPIRED'];

/** Level of an entry whose limitation ends on D, on `today`: from the threshold day itself, D itself still RED. */
function alertLevel(today, D, t = THRESHOLDS) {
  if (today > D) return 'EXPIRED';
  if (today >= addMonths(D, -t.red)) return 'RED';
  if (today >= addMonths(D, -t.yellow)) return 'YELLOW';
  if (today >= addMonths(D, -t.green)) return 'GREEN';
  return 'NONE';
}

/** BR-13: an ACTIVE entry is overdue when its anchor (latest review, else the decision day) plus 1 month is before today. */
function reviewOverdue(today, anchor, months = 1) {
  return today > addMonths(anchor, months);
}

// ── what SPEC 7.3 asks (the oracle) ──────────────────────────────────────────────────────────────────────────────
const EXPECTED = Object.freeze({
  suspensionIncident: 420,
  suspensionCase: 180,
  discontinuation: 60,
  sourceExcel: 300,
  sourceFromIncident: 80,
  sourceManualIncident: 40,
  severityMissing: 15,
  occurredMissing: 25,
  accusedPerCaseMax: 6,
  caseWithoutAccused: 10,
  discontinuationFromExpiry: 20,
  perStatusAtLeast: 15,
  perAlertLevelAtLeast: 10,
  boundaryEntries: 5,
  reviewsPerEntryMax: 8,
  overdueEntries: 12,
  contentLength: 1500,
  accusedNameLength: 60,
  decisionNumberExample: '1949A/QĐ-ĐTTH',
  decisionYearFrom: 1999,
  teams: 4,
  accounts: 8,
  incidents: 100,
  cases: 40,
  restrictedCases: 6,
  emptyTeams: 1,
  excelFiles: 5,
});

// ── text pools ───────────────────────────────────────────────────────────────────────────────────────────────────
const FAMILY = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý'];
const MIDDLE = ['Văn', 'Thị', 'Minh', 'Quốc', 'Hữu', 'Thanh', 'Ngọc', 'Đức', 'Anh', 'Hoài', 'Gia', 'Bảo', 'Thiên', 'Phúc'];
const GIVEN = ['An', 'Bình', 'Cường', 'Dũng', 'Giang', 'Hải', 'Hùng', 'Khoa', 'Lan', 'Linh', 'Long', 'Mai', 'Nam', 'Phong', 'Quân', 'Sơn', 'Tâm', 'Thảo', 'Trang', 'Tuấn', 'Vinh', 'Yến'];
const TOPICS = ['trộm cắp tài sản', 'lừa đảo chiếm đoạt tài sản', 'cố ý gây thương tích', 'cướp giật tài sản', 'tàng trữ trái phép chất ma tuý', 'hủy hoại tài sản', 'lạm dụng tín nhiệm chiếm đoạt tài sản', 'buôn bán hàng cấm', 'đánh bạc', 'gây rối trật tự công cộng'];
const WARDS = ['Bến Nghé', 'Bến Thành', 'Tân Định', 'Cầu Ông Lãnh', 'Nguyễn Thái Bình', 'Phạm Ngũ Lão', 'Võ Thị Sáu', 'Đa Kao', 'Thảo Điền', 'An Phú'];
/** Articles of the Penal Code that the crime catalogue of the product holds (the load checks it). */
const ARTICLES = [123, 134, 168, 171, 173, 174, 175, 178, 260, 265, 269, 272, 280, 290];
/** The reasons of the catalogue of each kind of record (enums LyDoTamDinhChiVuViec and LyDoTamDinhChiVuAn: they differ). */
const REASONS = {
  INCIDENT: ['CHUA_CO_KET_QUA_GIAM_DINH', 'CHUA_CO_KET_QUA_DINH_GIA', 'YEU_CAU_TAI_LIEU_CHUA_CO', 'BAT_KHA_KHANG', 'CAN_CU_KHAC'],
  CASE: ['CHUA_XAC_DINH_BI_CAN', 'KHONG_BIET_BI_CAN_O_DAU', 'CHUA_CO_KET_QUA_GIAM_DINH', 'CHUA_CO_KET_QUA_DINH_GIA', 'BAT_KHA_KHANG'],
};
const CLAUSES = ['điểm a khoản 1 Điều 148 BLTTHS', 'điểm b khoản 1 Điều 148 BLTTHS', 'điểm c khoản 1 Điều 148 BLTTHS'];
const LONG_SENTENCE =
  'Đối tượng thực hiện hành vi phạm tội tại địa bàn quận, cơ quan điều tra đã thu thập được các tài liệu, chứng cứ ban đầu; hiện chưa xác định được nhân thân, lai lịch của đối tượng nên ra quyết định tạm đình chỉ theo quy định của Bộ luật Tố tụng hình sự. ';

/** Text of exactly `length` characters (code points), with accents, ending on a letter. */
function textOfLength(length, seedText = LONG_SENTENCE) {
  const chars = Array.from(seedText.repeat(Math.ceil(length / seedText.length) + 1));
  let out = chars.slice(0, length);
  while (out[out.length - 1] === ' ') out = out.slice(0, -1).concat(['a']);
  return out.join('');
}

/** A person's name of exactly `length` characters. */
function nameOfLength(rnd, length) {
  const { pick } = randoms(rnd);
  let name = pick(FAMILY);
  while (Array.from(name).length < length - 6) name += ` ${pick(MIDDLE)}`;
  const given = pick(GIVEN);
  const room = length - Array.from(name).length - 1;
  if (room <= 0) return Array.from(name).slice(0, length).join('');
  let tail = given;
  while (Array.from(tail).length < room) tail += pick(['a', 'n', 'h', 'g', 'u']);
  return `${name} ${Array.from(tail).slice(0, room).join('')}`;
}

// ── the teams and their people (keys of nguoi-va-to.cjs) ─────────────────────────────────────────────────────────
const TEAM_KEYS = ['t1', 't2', 't3'];
/** The accounts of a team that can keep a file there. */
const OFFICERS_OF = { t1: ['cb1', 'tt1', 'ht'], t2: ['cb2', 'tt2', 'ht'], t3: ['ld'] };

// ── the plan ─────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Group sizes. The default is SPEC 7.3. `--5000` keeps the records and the entries that go through a record door
 * (they are the people's own work) and grows the groups typed by hand or imported, to 5,000 entries in all.
 */
function groupSizes(mode) {
  if (mode !== '5000')
    return { excel: 300, incManual: 40, incDoor: 80, caseDoor: 30, caseManual: 150, dcManual: 40, dcFromExpiry: 20 };
  const fixed = 80 + 30 + 20;
  const base = { excel: 300, incManual: 40, caseManual: 150, dcManual: 40 };
  const sum = Object.values(base).reduce((a, b) => a + b, 0);
  const grow = (5000 - fixed) / sum;
  const sized = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.floor(v * grow)]));
  sized.excel += 5000 - fixed - Object.values(sized).reduce((a, b) => a + b, 0);
  return { ...sized, incDoor: 80, caseDoor: 30, dcFromExpiry: 20 };
}

/**
 * A day D at which the entry is on `level` on `today`, found by drawing offsets until the rule of this file agrees.
 * `boundary` asks for the exact day a level begins.
 */
function dayForLevel(today, level, rnd, boundary = null) {
  const { int } = randoms(rnd);
  if (boundary) {
    // The first (or last) day of a level, by the level on today and on the day next to it. On a day such as 31/12 no D
    // has "D minus 6 months" equal to today (30/06 minus 6 months is 30/12), so the test is the change of level itself.
    const level = (day, D) => alertLevel(day, D);
    // When no D makes today the first day (month ends), the last day of the level before is the boundary.
    const test = {
      GREEN_FROM: (D) => (level(today, D) === 'GREEN' && level(addDays(today, -1), D) === 'NONE') || (level(today, D) === 'NONE' && level(addDays(today, 1), D) === 'GREEN'),
      YELLOW_FROM: (D) => (level(today, D) === 'YELLOW' && level(addDays(today, -1), D) === 'GREEN') || (level(today, D) === 'GREEN' && level(addDays(today, 1), D) === 'YELLOW'),
      RED_FROM: (D) => (level(today, D) === 'RED' && level(addDays(today, -1), D) === 'YELLOW') || (level(today, D) === 'YELLOW' && level(addDays(today, 1), D) === 'RED'),
      RED_LAST: (D) => level(today, D) === 'RED' && level(addDays(today, 1), D) === 'EXPIRED',
      EXPIRED_FIRST: (D) => level(today, D) === 'EXPIRED' && level(addDays(today, -1), D) === 'RED',
    }[boundary];
    const months = { GREEN_FROM: 12, YELLOW_FROM: 6, RED_FROM: 3, RED_LAST: 0, EXPIRED_FIRST: 0 }[boundary];
    const centre = boundary === 'EXPIRED_FIRST' ? addDays(today, -1) : addMonths(today, months);
    for (let shift = 0; shift <= 40; shift += 1)
      for (const sign of [0, 1, -1]) {
        const D = addDays(centre, sign * shift);
        if (test(D)) return D;
      }
    throw new Error(`no day for the boundary ${boundary} on ${today}`);
  }
  const range = {
    NONE: [380, 1800],
    GREEN: [190, 358],
    YELLOW: [96, 176],
    RED: [1, 88],
    EXPIRED: [-9000, -2],
  }[level];
  for (let tries = 0; tries < 200; tries += 1) {
    const D = addDays(today, int(range[0], range[1]));
    if (alertLevel(today, D) === level) return D;
  }
  throw new Error(`no day for the level ${level} on ${today}`);
}

/** A day of occurrence such that occurrence + the years of `severity` is exactly D, or null (29/02 corners). */
function occurrenceFor(D, severity) {
  const years = SEVERITY_YEARS[severity];
  const centre = addYears(D, -years);
  for (const shift of [0, -1, 1, -2, 2]) {
    const day = addDays(centre, shift);
    if (addYears(day, years) === D) return day;
  }
  return null;
}

const pad = (n, w = 4) => String(n).padStart(w, '0');

/**
 * The plan of one day. `mode` is 'base' (SPEC 7.3) or '5000'. Returns:
 *   incidents[], cases[]   the records of the sample data, with the status each must be left in
 *   entries[]              every entry typed, imported or opened through a door, with its fate and its reviews
 *   excel                  the rows of the Excel files
 *   expected               EXPECTED, and the sizes of this plan
 */
function buildPlan({ today, seed = SEED, mode = 'base' }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new RangeError(`today must be YYYY-MM-DD, got ${today}`);
  const rnd = mulberry32(seed);
  const R = randoms(rnd);
  const sizes = groupSizes(mode);
  const entries = [];
  let decisionSeq = 0;
  const thisYear = Number(today.slice(0, 4));
  const earliest = `${EXPECTED.decisionYearFrom}-01-01`;

  const teamOf = () => R.weighted(TEAM_KEYS, [4, 3.5, 2.5]);
  const articleOf = () => R.pick(ARTICLES);

  const newEntry = (group, register, kind, source, extra = {}) => {
    const team = extra.team ?? teamOf();
    const entry = {
      id: `E${pad(entries.length + 1)}`,
      group, register, kind, source, team,
      officer: R.pick(OFFICERS_OF[team]),
      article: articleOf(),
      severity: null, occurredOn: null, receivedOn: null, decisionDate: null, D: null, level: null,
      decisionNumber: null, content: null, legalBasisClause: R.pick(CLAUSES), reasonCodes: [R.pick(REASONS[kind])], note: null,
      accused: [], fate: 'ACTIVE', archive: false, reviews: [], overdue: false, boundary: null, fresh: false,
      recordIdx: null, mergeIntoDoorIdx: null,
      ...extra,
    };
    entry.key = `m73:${entry.id}`;
    entries.push(entry);
    return entry;
  };

  // 1. the entries of every group, with their fates ---------------------------------------------------------------
  const incDoor = Array.from({ length: sizes.incDoor }, (_, i) =>
    newEntry('INC_DOOR', 'SUSPENSION', 'INCIDENT', 'FROM_INCIDENT', {
      recordIdx: i,
      fate: i < 30 ? 'RESTORE' : i < 50 ? 'MERGE_TARGET' : 'ACTIVE',
    }),
  );
  const excel = Array.from({ length: sizes.excel }, () => newEntry('INC_EXCEL', 'SUSPENSION', 'INCIDENT', 'EXCEL'));
  const incManual = Array.from({ length: sizes.incManual }, () => newEntry('INC_MANUAL', 'SUSPENSION', 'INCIDENT', 'MANUAL'));
  const caseDoor = Array.from({ length: sizes.caseDoor }, (_, i) =>
    newEntry('CASE_DOOR', 'SUSPENSION', 'CASE', 'FROM_CASE', { recordIdx: i, fate: i < 10 ? 'RESTORE' : 'ACTIVE' }),
  );
  const caseManual = Array.from({ length: sizes.caseManual }, () => newEntry('CASE_MANUAL', 'SUSPENSION', 'CASE', 'MANUAL'));
  const dcManual = Array.from({ length: sizes.dcManual }, () => newEntry('DC_MANUAL', 'DISCONTINUATION', 'CASE', 'MANUAL'));

  // Fates inside the imported group (shuffled so that they are not the first rows of the file).
  const excelOrder = R.shuffle(excel);
  excelOrder.slice(0, 25).forEach((e, i) => Object.assign(e, { fate: 'EXPIRE', archive: i < 10 }));
  excelOrder.slice(25, 45).forEach((e, i) => Object.assign(e, { fate: 'MERGE', mergeIntoDoorIdx: 30 + i }));
  // 15 rows without the classification, 25 rows without the day of the offence: ACTIVE rows, no limitation to compute.
  excelOrder.slice(45, 60).forEach((e) => Object.assign(e, { noSeverity: true }));
  excelOrder.slice(60, 85).forEach((e) => Object.assign(e, { noOccurred: true }));
  const caseManualOrder = R.shuffle(caseManual);
  caseManualOrder.slice(0, 20).forEach((e, i) => Object.assign(e, { fate: 'MOVE', archive: i < 5 }));
  incDoor.slice(0, 10).forEach((e) => Object.assign(e, { archive: true }));

  // 2. the alert level of every entry that has a limitation --------------------------------------------------------
  const leveled = entries.filter((e) => e.register === 'SUSPENSION' && !e.noSeverity && !e.noOccurred);
  const active = R.shuffle(leveled.filter((e) => e.fate === 'ACTIVE' || e.fate === 'MERGE_TARGET'));
  const boundaries = ['GREEN_FROM', 'YELLOW_FROM', 'RED_FROM', 'RED_LAST', 'EXPIRED_FIRST'];
  const BOUNDARY_LEVEL = { GREEN_FROM: 'GREEN', YELLOW_FROM: 'YELLOW', RED_FROM: 'RED', RED_LAST: 'RED', EXPIRED_FIRST: 'EXPIRED' };
  active.slice(0, 5).forEach((e, i) => Object.assign(e, { boundary: boundaries[i], level: BOUNDARY_LEVEL[boundaries[i]] }));
  const rest = active.slice(5);
  const share = { NONE: 0.4, GREEN: 0.15, YELLOW: 0.12, RED: 0.13, EXPIRED: 0.2 };
  let at = 0;
  for (const level of LEVELS) {
    const count = level === 'NONE' ? 0 : Math.floor(rest.length * share[level]);
    for (let i = 0; i < count; i += 1) rest[at++].level = level;
  }
  while (at < rest.length) rest[at++].level = 'NONE';
  for (const e of leveled) {
    if (e.fate === 'EXPIRE' || e.fate === 'MOVE') e.level = 'EXPIRED';
    // An entry that ends in a way other than the limitation: any day, kept in the future so that nothing else ends it.
    else if (e.level === null) e.level = R.pick(['NONE', 'GREEN']);
  }

  // 3. the days: D, the offence, the receipt, the decision ----------------------------------------------------------
  for (const e of entries) {
    if (e.noSeverity || e.noOccurred || e.register === 'DISCONTINUATION') {
      // No limitation date to arrange: a day of the offence (or none) and a classification (or none).
      e.severity = e.noSeverity ? null : R.pick(SEVERITIES);
      const back = R.int(30, 6000);
      e.occurredOn = e.noOccurred ? null : addDays(today, -back);
      continue;
    }
    for (let tries = 0; tries < 50; tries += 1) {
      const D = dayForLevel(today, e.level, rnd, e.boundary);
      const severity = R.pick(SEVERITIES);
      const occurredOn = occurrenceFor(D, severity);
      if (occurredOn === null || occurredOn > today || (e.fate !== 'EXPIRE' && e.fate !== 'MOVE' && e.level !== 'EXPIRED' && occurredOn < '1985-01-01')) continue;
      Object.assign(e, { D: addYears(occurredOn, SEVERITY_YEARS[severity]), severity, occurredOn });
      break;
    }
    if (e.D === null) throw new Error(`no limitation date for ${e.id} (${e.level}) on ${today}`);
    if (alertLevel(today, e.D) !== e.level && !e.boundary) throw new Error(`level disagrees for ${e.id}`);
    if (e.boundary) e.level = alertLevel(today, e.D);
  }

  // 4. reviews and the day of the decision ---------------------------------------------------------------------------
  // Overdue entries: exactly 12 of the ACTIVE ones of the suspension register; every other ACTIVE one has a review of
  // the last 4 weeks or a decision of the last 4 weeks.
  const stays = (e) => e.register === 'SUSPENSION' && (e.fate === 'ACTIVE' || e.fate === 'MERGE_TARGET');
  const staying = R.shuffle(entries.filter(stays));
  // An overdue entry needs a decision older than 70 days: an offence at least 200 days old (or none given).
  const old = (e) => e.occurredOn === null || e.occurredOn <= addDays(today, -200);
  const candidates = staying.filter(old);
  const overdueK = candidates.slice(0, 6);
  const overdueNone = candidates.slice(6, 12);
  const freshCount = Math.max(30, Math.round(staying.length * 0.08));
  const fresh = staying.filter((e) => !overdueK.includes(e) && !overdueNone.includes(e)).slice(0, freshCount);
  overdueK.forEach((e) => Object.assign(e, { overdue: true }));
  overdueNone.forEach((e) => Object.assign(e, { overdue: true }));
  fresh.forEach((e) => Object.assign(e, { fresh: true }));
  // The entries about cases that are to be restored carry a recent decision: should a restoration be refused, they stay in
  // force without adding to the entries overdue for a review (the count of SPEC 7.3 is of the ACTIVE ones).
  entries.filter((e) => e.group === 'CASE_DOOR' && e.fate === 'RESTORE').forEach((e) => Object.assign(e, { fresh: true }));

  const KCOUNTS = [1, 2, 3, 4, 5, 6, 7, 8];
  const KWEIGHTS = [20, 20, 15, 12, 10, 8, 5, 5];
  let first8 = true;
  entries.forEach((e, idx) => {
    if (e.register === 'DISCONTINUATION') {
      // The discontinuation register has no review flag; the entry only needs a decision.
      const lo = e.occurredOn && e.occurredOn > earliest ? e.occurredOn : earliest;
      e.decisionDate = addDays(lo, R.int(0, Math.max(0, Math.min(2000, daysBetween(lo, today)))));
      return;
    }
    const floor = (day) => (day < earliest ? earliest : day);
    // Receipt: a few days after the offence (the sheet of the Excel file has no receipt column, so none there).
    const hasReceipt = e.source !== 'EXCEL' && e.occurredOn !== null;
    e.receivedOn = hasReceipt ? addDays(e.occurredOn, R.int(0, 60)) : null;
    if (e.receivedOn !== null && e.receivedOn > today) e.receivedOn = e.occurredOn;
    const lowest = floor(e.receivedOn ?? e.occurredOn ?? earliest);
    const latestPossible = today;
    if (e.fresh) {
      const from = addDays(today, -26);
      e.decisionDate = lowest > from ? lowest : addDays(from, R.int(0, 26));
    } else if (e.overdue) {
      const to = addDays(today, overdueNone.includes(e) ? -45 : -70);
      const span = Math.max(0, daysBetween(lowest, to));
      e.decisionDate = span === 0 ? lowest : addDays(lowest, R.int(0, span));
      if (e.decisionDate > to) e.decisionDate = lowest;
    } else {
      e.decisionDate = addDays(lowest, R.int(0, Math.max(0, daysBetween(lowest, latestPossible))));
    }
    if (e.decisionDate > today) e.decisionDate = today;
    if (e.decisionDate < lowest) e.decisionDate = lowest;

    // Reviews of the suspension register: dates from the decision to today, oldest first.
    let k;
    if (e.fresh || overdueNone.includes(e)) k = 0;
    else if (first8) { k = 8; first8 = false; }
    else k = R.weighted(KCOUNTS, KWEIGHTS);
    if (mode === '5000' && idx >= 660) k = Math.min(k, 1);
    if (!stays(e) && e.fate !== 'RESTORE' && R.int(0, 9) === 0) k = 0;
    const dates = [];
    for (let i = 0; i < k; i += 1) dates.push(addDays(e.decisionDate, R.int(0, Math.max(0, daysBetween(e.decisionDate, today)))));
    dates.sort();
    if (k > 0) {
      // The latest review decides the flag: inside the last 4 weeks, or (an overdue entry) clearly before them.
      if (e.overdue) {
        const to = addDays(today, -40);
        dates[k - 1] = e.decisionDate > to ? e.decisionDate : addDays(e.decisionDate, R.int(0, daysBetween(e.decisionDate, to)));
        // Every review of an overdue entry lies before the window: the sort below must not put a later one last.
        for (let i = 0; i < k; i += 1) if (dates[i] > to) dates[i] = e.decisionDate > to ? e.decisionDate : to;
      } else if (stays(e)) {
        const from = addDays(today, -26);
        dates[k - 1] = addDays(e.decisionDate > from ? e.decisionDate : from, R.int(0, daysBetween(e.decisionDate > from ? e.decisionDate : from, today)));
      }
      dates.sort();
    }
    e.reviews = dates;
    e.overdue = stays(e) && reviewOverdue(today, dates[dates.length - 1] ?? e.decisionDate);
  });
  // The first three entries that end by their limitation get the earliest decision years of the sample (SPEC: from 1999).
  const oldest = entries.filter((e) => e.fate === 'EXPIRE' || e.fate === 'MOVE').slice(0, 3);
  oldest.forEach((e, i) => {
    const decision = `${1999 + i}-0${3 + i}-1${i + 1}`;
    // The offence must precede the decision: move it back (the classification and D stay as they were found).
    if (e.occurredOn > decision) {
      const years = SEVERITY_YEARS[e.severity];
      const occ = addDays(decision, -400);
      e.occurredOn = occ;
      e.D = addYears(occ, years);
    }
    e.receivedOn = e.source === 'EXCEL' ? null : addDays(e.occurredOn, 5);
    e.decisionDate = decision;
    e.reviews = e.reviews.filter((d) => d >= decision);
  });
  // Expired ones must still be expired after the move.
  for (const e of entries) if ((e.fate === 'EXPIRE' || e.fate === 'MOVE') && !(e.D < today)) throw new Error(`${e.id} should have run out`);

  // 5. numbers, texts, accused ----------------------------------------------------------------------------------------
  const longEvery = 25;
  entries.forEach((e, idx) => {
    decisionSeq += 1;
    const suffix = { INC: 'QĐ-TĐC', CASE: 'QĐ-TĐC-VA', DC: 'QĐ-ĐC' }[e.register === 'DISCONTINUATION' ? 'DC' : e.kind === 'CASE' ? 'CASE' : 'INC'];
    e.decisionNumber = `${decisionSeq}/${suffix}`;
    const topic = R.pick(TOPICS);
    const ward = R.pick(WARDS);
    e.content = `${e.id}: ${topic} tại phường ${ward}`;
    if (e.source !== 'FROM_INCIDENT' && e.source !== 'FROM_CASE' && idx % longEvery === 3) e.content = textOfLength(EXPECTED.contentLength);
    e.note = idx % 40 === 5 ? `Ghi chú mẫu ${e.id}` : null;
  });
  // The example of SPEC 7.3 "số QĐ dạng 1949A/QĐ-ĐTTH": the first manual incident entry carries it.
  const exampleHolder = incManual[0] ?? excel[0];
  exampleHolder.decisionNumber = EXPECTED.decisionNumberExample;

  // Accused of the cases: 0 to 6 each, 10 entries of the suspension register of cases with none (SPEC 7.3).
  const caseEntries = entries.filter((e) => e.register === 'SUSPENSION' && e.kind === 'CASE');
  const noAccused = new Set(R.shuffle(caseEntries).slice(0, EXPECTED.caseWithoutAccused).map((e) => e.id));
  let name60 = 0;
  const personOf = (e, i) => {
    const long = name60 < 6 && i === 0 && e.id.endsWith('7');
    if (long) name60 += 1;
    const fullName = long ? nameOfLength(rnd, EXPECTED.accusedNameLength) : `${R.pick(FAMILY)} ${R.pick(MIDDLE)} ${R.pick(GIVEN)}`;
    const birthYear = R.int(1950, thisYear - 18);
    const prosecuted = addDays(e.decisionDate, -R.int(1, 30));
    return {
      fullName, birthYear,
      prosecutionDecisionNumber: `${R.int(1, 999)}/QĐ-KTBC`,
      prosecutionDecisionDate: prosecuted < earliest ? e.decisionDate : prosecuted,
    };
  };
  for (const e of entries.filter((x) => x.kind === 'CASE')) {
    if (e.register === 'SUSPENSION' && noAccused.has(e.id)) continue;
    const n = e.register === 'DISCONTINUATION' ? R.int(1, 3) : R.weighted([1, 2, 3, 4, 5, 6], [30, 25, 18, 12, 8, 7]);
    e.accused = Array.from({ length: n }, (_, i) => personOf(e, i));
  }
  // At least one entry with the six accused, and one name of exactly 60 characters, whatever the draw gave.
  const sixth = caseEntries.find((e) => !noAccused.has(e.id));
  while (sixth.accused.length < 6) sixth.accused.push(personOf(sixth, 1));
  if (!entries.some((e) => e.accused.some((a) => Array.from(a.fullName).length === EXPECTED.accusedNameLength)))
    sixth.accused[0].fullName = nameOfLength(rnd, EXPECTED.accusedNameLength);

  // 6. the records (the door entries are about them) ------------------------------------------------------------------
  const incidents = Array.from({ length: EXPECTED.incidents }, (_, i) => {
    const door = incDoor[i] ?? null;
    const team = door ? door.team : teamOf();
    return {
      idx: i, team, officer: door ? door.officer : R.pick(OFFICERS_OF[team]),
      name: `Vụ việc mẫu M73-${pad(i + 1)} ${door ? door.content.replace(/^E\d+: /, '') : R.pick(TOPICS)}`,
      door: door ? door.id : null,
      // Statuses of the incidents that are not suspended: those the API reaches from "Tiếp nhận" with no further decision typed.
      // (DA_PHAN_CONG and KHONG_KHOI_TO ask for a decision or a reason; a case moved to DINH_CHI makes an entry of the Sổ ĐC.)
      finalStatus: door ? null : ['TIEP_NHAN', 'DANG_XAC_MINH', 'DANG_XAC_MINH', 'DANG_XAC_MINH', 'DA_GIAI_QUYET', 'DA_GIAI_QUYET', 'CHUYEN_XPHC'][(i - sizes.incDoor) % 7],
    };
  });
  const cases = Array.from({ length: EXPECTED.cases }, (_, i) => {
    const door = caseDoor[i] ?? null;
    const team = door ? door.team : teamOf();
    return {
      idx: i, team, officer: door ? door.officer : R.pick(OFFICERS_OF[team]),
      name: `Vụ án mẫu M73-${pad(i + 1)} ${door ? door.content.replace(/^E\d+: /, '') : R.pick(TOPICS)}`,
      door: door ? door.id : null,
      restricted: [3, 9, 14, 22, 31, 36].includes(i),
      finalStatus: door ? null : ['DANG_DIEU_TRA', 'DA_KET_LUAN', 'DANG_TRUY_TO', 'DANG_XET_XU', 'DANG_DIEU_TRA', 'DA_KET_LUAN'][(i - sizes.caseDoor) % 6],
    };
  });

  // 7. the rows of the Excel files --------------------------------------------------------------------------------------
  const rowOf = (e) => ({
    id: e.id, article: e.article, content: e.content, occurredOn: e.noOccurred ? null : e.occurredOn, severity: e.noSeverity ? null : e.severity,
    decisionNumber: e.decisionNumber, decisionDate: e.decisionDate, team: e.team, officer: e.officer, D: e.D, note: e.note, legalBasisClause: e.legalBasisClause,
  });
  const cleanRows = excel.map(rowOf);
  const extraRow = (n, tag) => {
    const team = teamOf();
    const severity = R.pick(SEVERITIES);
    const occurredOn = addDays(today, -R.int(400, 4000));
    const decisionDate = addDays(occurredOn, R.int(10, 300));
    return {
      id: `${tag}${pad(n)}`, article: articleOf(), content: `${tag}${pad(n)}: ${R.pick(TOPICS)} tại phường ${R.pick(WARDS)}`, occurredOn, severity,
      decisionNumber: `${tag}${n}/QĐ-TĐC`, decisionDate: decisionDate > today ? today : decisionDate, team, officer: R.pick(OFFICERS_OF[team]),
      D: addYears(occurredOn, SEVERITY_YEARS[severity]), note: null, legalBasisClause: R.pick(CLAUSES),
    };
  };
  // 300 rows: 290 sound, 4 with a fault each (blocking), 6 that repeat an earlier row of the file (duplicate, blocking).
  const faultRows = Array.from({ length: 300 }, (_, i) => extraRow(i + 1, 'F'));
  faultRows[50] = { ...faultRows[50], decisionDate: null, fault: 'DECISION_DATE_MISSING' };
  faultRows[120] = { ...faultRows[120], content: null, fault: 'CONTENT_MISSING' };
  faultRows[200] = { ...faultRows[200], team: null, fault: 'TEAM_MISSING' };
  faultRows[270] = { ...faultRows[270], article: 99999, fault: 'CRIME_UNKNOWN' };
  for (let i = 0; i < 6; i += 1) faultRows[100 + i * 2] = { ...faultRows[10 + i], id: `${faultRows[100 + i * 2].id}`, fault: 'DUPLICATE_IN_FILE', duplicateOf: faultRows[10 + i].id };
  const rows2000 = Array.from({ length: 2000 }, (_, i) => extraRow(i + 1, 'G'));

  return {
    today, seed, mode, sizes, incidents, cases, entries,
    excel: { clean: cleanRows, faults: faultRows, rows2000 },
    expected: EXPECTED,
  };
}

module.exports = {
  SEED, EXPECTED, ARTICLES, SEVERITY_YEARS, SEVERITIES, THRESHOLDS, LEVELS, TEAM_KEYS, OFFICERS_OF,
  mulberry32, randoms, addDays, addMonths, addYears, daysBetween, todayVn, alertLevel, reviewOverdue,
  textOfLength, nameOfLength, dayForLevel, occurrenceFor, groupSizes, buildPlan,
};
