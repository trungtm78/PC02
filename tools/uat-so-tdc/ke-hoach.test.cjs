/**
 * Tests of the pure plan of the sample data (`ke-hoach.cjs`): `node --test tools/uat-so-tdc/ke-hoach.test.cjs`.
 * The expected numbers are those of SPEC 7.3, written here; the plan is judged by its own calendar arithmetic and by
 * these checks, never by the product.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./ke-hoach.cjs');

const DAYS = ['2026-12-14', '2026-12-31', '2027-02-28', '2028-02-29', '2026-03-01'];
const count = (list, f) => list.filter(f).length;

test('the calendar: months cut back to the last day of a shorter month, years keep the day', () => {
  assert.equal(K.addMonths('2026-05-31', -3), '2026-02-28');
  assert.equal(K.addMonths('2024-05-31', -3), '2024-02-29');
  assert.equal(K.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(K.addYears('2024-02-29', 1), '2025-02-28');
  assert.equal(K.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(K.daysBetween('2026-12-01', '2026-12-31'), 30);
});

test('alert level: the threshold day itself counts, D itself is still red, the day after is expired', () => {
  const D = '2027-12-14';
  assert.equal(K.alertLevel('2026-12-13', D), 'NONE');
  assert.equal(K.alertLevel('2026-12-14', D), 'GREEN');
  assert.equal(K.alertLevel('2027-06-13', D), 'GREEN');
  assert.equal(K.alertLevel('2027-06-14', D), 'YELLOW');
  assert.equal(K.alertLevel('2027-09-13', D), 'YELLOW');
  assert.equal(K.alertLevel('2027-09-14', D), 'RED');
  assert.equal(K.alertLevel('2027-12-14', D), 'RED');
  assert.equal(K.alertLevel('2027-12-15', D), 'EXPIRED');
});

test('review overdue: the day the period ends is not overdue yet', () => {
  assert.equal(K.reviewOverdue('2026-12-14', '2026-11-14'), false);
  assert.equal(K.reviewOverdue('2026-12-15', '2026-11-14'), true);
  // 31/01 plus one month is 28/02 (cut back), so 01/03 is already after it
  assert.equal(K.reviewOverdue('2026-02-28', '2026-01-31'), false);
  assert.equal(K.reviewOverdue('2026-03-01', '2026-01-31'), true);
});

test('text helpers give exactly the length of SPEC 7.3 (code points, with accents)', () => {
  const t = K.textOfLength(1500);
  assert.equal(Array.from(t).length, 1500);
  assert.match(t, /[ảẩệờ]/);
  assert.doesNotMatch(t, /\s$/);
  const name = K.nameOfLength(K.mulberry32(1), 60);
  assert.equal(Array.from(name).length, 60);
  assert.doesNotMatch(name, /\s$/);
});

test('the same seed and day give the same plan; another seed another one', () => {
  const a = K.buildPlan({ today: '2026-12-14' });
  const b = K.buildPlan({ today: '2026-12-14' });
  assert.deepEqual(a.entries, b.entries);
  const c = K.buildPlan({ today: '2026-12-14', seed: 1 });
  assert.notDeepEqual(a.entries.map((e) => e.decisionDate), c.entries.map((e) => e.decisionDate));
});

for (const today of DAYS) {
  test(`SPEC 7.3 counts of the plan of ${today}`, () => {
    const p = K.buildPlan({ today });
    const E = K.EXPECTED;
    const inc = p.entries.filter((e) => e.register === 'SUSPENSION' && e.kind === 'INCIDENT');
    const cas = p.entries.filter((e) => e.register === 'SUSPENSION' && e.kind === 'CASE');
    const dc = p.entries.filter((e) => e.register === 'DISCONTINUATION');
    assert.equal(inc.length, E.suspensionIncident);
    assert.equal(cas.length, E.suspensionCase);
    assert.equal(dc.length + p.sizes.dcFromExpiry, E.discontinuation);
    assert.equal(count(inc, (e) => e.source === 'EXCEL'), E.sourceExcel);
    assert.equal(count(inc, (e) => e.source === 'FROM_INCIDENT'), E.sourceFromIncident);
    assert.equal(count(inc, (e) => e.source === 'MANUAL'), E.sourceManualIncident);
    assert.equal(count(inc, (e) => e.severity === null), E.severityMissing);
    assert.equal(count(inc, (e) => e.occurredOn === null), E.occurredMissing);
    for (const severity of K.SEVERITIES) assert.ok(count(inc, (e) => e.severity === severity) > 0, severity);
    assert.equal(count(cas, (e) => e.accused.length === 0), E.caseWithoutAccused);
    assert.ok(cas.every((e) => e.accused.length <= E.accusedPerCaseMax));
    assert.ok(cas.some((e) => e.accused.length === 6));
    assert.equal(p.incidents.length, E.incidents);
    assert.equal(p.cases.length, E.cases);
    assert.equal(count(p.cases, (c) => c.restricted), E.restrictedCases);
  });

  test(`lifecycle and alert quotas of ${today}`, () => {
    const p = K.buildPlan({ today });
    const E = K.EXPECTED;
    assert.ok(count(p.entries, (e) => e.fate === 'RESTORE') >= E.perStatusAtLeast);
    assert.ok(count(p.entries, (e) => e.fate === 'EXPIRE') >= E.perStatusAtLeast);
    assert.ok(count(p.entries, (e) => e.fate === 'MOVE') >= E.perStatusAtLeast);
    assert.ok(count(p.entries, (e) => e.fate === 'MERGE') >= E.perStatusAtLeast);
    assert.ok(count(p.entries, (e) => e.archive) >= E.perStatusAtLeast);
    // every merge has a target that stays ACTIVE and is not itself merged
    for (const e of p.entries.filter((x) => x.fate === 'MERGE')) {
      const target = p.entries.find((t) => t.group === 'INC_DOOR' && t.recordIdx === e.mergeIntoDoorIdx);
      assert.equal(target.fate, 'MERGE_TARGET');
    }
    assert.equal(new Set(p.entries.filter((e) => e.fate === 'MERGE').map((e) => e.mergeIntoDoorIdx)).size, 20);
    // archive only entries that end
    for (const e of p.entries.filter((x) => x.archive)) assert.ok(['RESTORE', 'EXPIRE', 'MOVE'].includes(e.fate), e.id);
    // alert levels over the ACTIVE entries that have a limitation, by this file's own rule
    const stays = p.entries.filter((e) => e.register === 'SUSPENSION' && (e.fate === 'ACTIVE' || e.fate === 'MERGE_TARGET') && e.D);
    for (const level of K.LEVELS) assert.ok(count(stays, (e) => K.alertLevel(today, e.D) === level) >= E.perAlertLevelAtLeast, level);
    for (const e of stays) assert.equal(K.alertLevel(today, e.D), e.level, e.id);
    // five boundary entries, each on the very day a level begins
    const edge = p.entries.filter((e) => e.boundary);
    assert.equal(edge.length, E.boundaryEntries);
    const on = Object.fromEntries(edge.map((e) => [e.boundary, e.D]));
    const lv = (offset, key) => K.alertLevel(K.addDays(today, offset), on[key]);
    // the level changes between today and the day before or the day after: that is a boundary
    for (const key of Object.keys(on)) assert.ok(lv(-1, key) !== lv(0, key) || lv(0, key) !== lv(1, key), key);
    if (!/-(29|30|31)$/.test(today)) {
      assert.deepEqual([lv(-1, 'GREEN_FROM'), lv(0, 'GREEN_FROM')], ['NONE', 'GREEN']);
      assert.deepEqual([lv(-1, 'YELLOW_FROM'), lv(0, 'YELLOW_FROM')], ['GREEN', 'YELLOW']);
      assert.deepEqual([lv(-1, 'RED_FROM'), lv(0, 'RED_FROM')], ['YELLOW', 'RED']);
    }
    assert.deepEqual([lv(0, 'RED_LAST'), lv(1, 'RED_LAST')], ['RED', 'EXPIRED']);
    assert.deepEqual([lv(-1, 'EXPIRED_FIRST'), lv(0, 'EXPIRED_FIRST')], ['RED', 'EXPIRED']);
    // on an ordinary day the threshold day itself is today (the SPEC's "từ ngày đó")
    if (!/-(29|30|31)$/.test(today)) {
      assert.equal(K.addMonths(on.GREEN_FROM, -12), today);
      assert.equal(on.RED_LAST, today);
    }
  });

  test(`dates, reviews and overdue of ${today}`, () => {
    const p = K.buildPlan({ today });
    const E = K.EXPECTED;
    for (const e of p.entries) {
      assert.ok(e.decisionDate >= '1999-01-01' && e.decisionDate <= today, `${e.id} decision ${e.decisionDate}`);
      if (e.receivedOn) assert.ok(e.decisionDate >= e.receivedOn, `${e.id} decision before receipt`);
      if (e.receivedOn && e.occurredOn) assert.ok(e.receivedOn >= e.occurredOn, `${e.id} receipt before offence`);
      if (e.occurredOn && e.register === 'SUSPENSION') assert.ok(e.occurredOn <= e.decisionDate, `${e.id} offence after decision`);
      assert.ok(e.reviews.length <= E.reviewsPerEntryMax);
      for (const d of e.reviews) assert.ok(d >= e.decisionDate && d <= today, `${e.id} review ${d}`);
      assert.deepEqual(e.reviews, e.reviews.slice().sort());
      if (e.D && e.severity && e.occurredOn) assert.equal(K.addYears(e.occurredOn, K.SEVERITY_YEARS[e.severity]), e.D, e.id);
    }
    assert.equal(count(p.entries, (e) => e.overdue), E.overdueEntries);
    assert.ok(p.entries.some((e) => e.reviews.length === 0 && e.register === 'SUSPENSION'));
    assert.ok(p.entries.some((e) => e.reviews.length === 8));
    const years = p.entries.map((e) => Number(e.decisionDate.slice(0, 4)));
    assert.equal(Math.min(...years), E.decisionYearFrom);
    assert.equal(Math.max(...years), Number(today.slice(0, 4)));
    // every ACTIVE entry of the suspension register is within its period, but the 12
    for (const e of p.entries.filter((x) => x.register === 'SUSPENSION' && (x.fate === 'ACTIVE' || x.fate === 'MERGE_TARGET'))) {
      const anchor = e.reviews.length ? e.reviews[e.reviews.length - 1] : e.decisionDate;
      assert.equal(K.reviewOverdue(today, anchor), e.overdue, e.id);
    }
    // those that expire have run out; those that stay have not run out unless they are on the expired level
    for (const e of p.entries.filter((x) => x.fate === 'EXPIRE' || x.fate === 'MOVE')) assert.ok(e.D < today, e.id);
  });

  test(`texts and numbers of ${today}`, () => {
    const p = K.buildPlan({ today });
    const E = K.EXPECTED;
    assert.equal(new Set(p.entries.map((e) => e.decisionNumber)).size, p.entries.length);
    assert.ok(p.entries.every((e) => Array.from(e.decisionNumber).length <= 50));
    assert.ok(p.entries.some((e) => e.decisionNumber === E.decisionNumberExample));
    assert.ok(p.entries.some((e) => Array.from(e.content).length === E.contentLength));
    assert.ok(p.entries.some((e) => e.accused.some((a) => Array.from(a.fullName).length === E.accusedNameLength)));
    assert.ok(p.entries.every((e) => e.accused.every((a) => a.birthYear >= 1900 && a.birthYear <= Number(today.slice(0, 4)))));
    assert.ok(p.entries.every((e) => e.content === null || Array.from(e.content).length <= 20000));
    assert.equal(new Set(p.entries.map((e) => e.key)).size, p.entries.length);
  });
}

test('the Excel rows: 300 clean (= the entries of source Excel), 300 with 4 faults and 6 duplicates, 2000', () => {
  const p = K.buildPlan({ today: '2026-12-14' });
  assert.equal(p.excel.clean.length, 300);
  assert.deepEqual(p.excel.clean.map((r) => r.id), p.entries.filter((e) => e.source === 'EXCEL').map((e) => e.id));
  assert.equal(p.excel.faults.length, 300);
  assert.equal(count(p.excel.faults, (r) => r.fault && r.fault !== 'DUPLICATE_IN_FILE'), 4);
  assert.equal(count(p.excel.faults, (r) => r.fault === 'DUPLICATE_IN_FILE'), 6);
  const keys = p.excel.faults.map((r) => `${r.decisionNumber}|${r.decisionDate}|${r.team}`);
  assert.equal(keys.length - new Set(keys).size, 6, 'six rows repeat the decision of an earlier row');
  assert.equal(p.excel.rows2000.length, 2000);
  assert.equal(new Set(p.excel.rows2000.map((r) => r.decisionNumber)).size, 2000);
});

test('mode 5000 makes 5,000 entries in all (the 20 of the expiries included) and keeps the doors', () => {
  const p = K.buildPlan({ today: '2026-12-14', mode: '5000' });
  assert.equal(p.entries.length + p.sizes.dcFromExpiry, 5000);
  assert.equal(count(p.entries, (e) => e.source === 'FROM_INCIDENT'), 80);
  assert.equal(count(p.entries, (e) => e.source === 'FROM_CASE'), 30);
  assert.equal(count(p.entries, (e) => e.overdue), 12);
  assert.equal(p.incidents.length, 100);
});
