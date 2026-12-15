import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

/**
 * The read-policy gate of the registers (Task 118; AC-75, AC-76, AC-96, BR-34, BR-35): every query that READS the table
 * of the entries (`stayEntry.findMany / findFirst / findFirstOrThrow / count / groupBy / aggregate`, and a raw `SELECT`
 * on `stay_entries`) in `src/stay-register/` goes through THE read policy, `stayReadWhere`, or is on `EXEMPT` below with
 * the reason it may look at entries the person cannot read.
 *
 * It reads the SOURCE. For each query it takes the text of the call and follows the variables it names, inside the
 * function that holds the query, back to where they were made: the query is policed when what it filters by comes from
 * `stayReadWhere` (or from a function that is itself the policy, `POLICY_SOURCES`). A query that does not is red unless it
 * is named in `EXEMPT`, which is read in review: adding to it is a decision, not a way round the gate.
 *
 * The gate is not green by being empty: `scan` is run on source text written here with and without the policy (the
 * seeded faults at the bottom), and the real scan must find the queries it is known to find; an `EXEMPT` entry that
 * matches no query any more is red too (a stale exemption would hide the next query that takes its name).
 *
 * What the policy DECIDES is not tested here but in `stay-read-policy.database.spec.ts`, on PostgreSQL.
 */
const ROOT = __dirname;

const QUERY_METHODS = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'count',
  'groupBy',
  'aggregate',
]);

/** A name whose result is the policy, or is made by it: a filter built from one of these is a policed filter. */
const POLICY_SOURCES =
  /\b(stayReadWhere|listCondition|listWhere|exportPlan|readableEntryIds)\b/;

interface Site {
  file: string;
  /** `Class.method` or the function's name, of the outermost function that holds the query. */
  fn: string;
  line: number;
  kind: 'prisma' | 'raw';
  /** The text of the call. */
  text: string;
  policed: boolean;
}

/** The identifiers a piece of source mentions. */
const identifiersOf = (text: string): string[] =>
  [...text.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]);

/** A raw statement that only READS the table (a lock or a write of it is not a read of what the person may see). */
const rawReadsEntries = (text: string): boolean =>
  /stay_entries/.test(text) &&
  !/\bFOR\s+(NO\s+KEY\s+)?UPDATE\b|\bUPDATE\s+"?stay_entries|\bINSERT\b|\bDELETE\b/i.test(
    text,
  );

function scan(file: string, source: string): Site[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const sites: Site[] = [];

  const isFunctionLike = (n: ts.Node): n is ts.FunctionLikeDeclaration =>
    ts.isFunctionDeclaration(n) ||
    ts.isMethodDeclaration(n) ||
    ts.isArrowFunction(n) ||
    ts.isFunctionExpression(n);

  /** The outermost function that holds a node, and the name it is known by. */
  const outermost = (node: ts.Node): { scope: ts.Node; name: string } => {
    let scope: ts.Node = sf;
    let name = '<top level>';
    for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
      if (!isFunctionLike(n)) continue;
      scope = n;
      if (ts.isMethodDeclaration(n) && ts.isClassDeclaration(n.parent)) {
        name = `${n.parent.name?.text ?? '<class>'}.${n.name.getText(sf)}`;
      } else if (ts.isFunctionDeclaration(n) && n.name) {
        name = n.name.text;
      } else if (
        ts.isVariableDeclaration(n.parent) &&
        ts.isIdentifier(n.parent.name)
      ) {
        name = n.parent.name.text;
      } else if (name === '<top level>') {
        name = '<anonymous>';
      }
    }
    return { scope, name };
  };

  /** Every variable declared in a scope, with the text it is initialised from (a parameter has none). */
  const declarationsIn = (scope: ts.Node): Map<string, string> => {
    const found = new Map<string, string>();
    const add = (binding: ts.BindingName, init: string) => {
      if (ts.isIdentifier(binding))
        found.set(binding.text, `${found.get(binding.text) ?? ''}\n${init}`);
      else
        for (const el of binding.elements)
          if (ts.isBindingElement(el)) add(el.name, init);
    };
    const visit = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n))
        add(n.name, n.initializer ? n.initializer.getText(sf) : '');
      if (ts.isParameter(n)) add(n.name, '');
      // `readable.set(key, await stayReadWhere(...))`, `parts.push(policy)`: what is put into a variable counts too.
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        ts.isIdentifier(n.expression.expression) &&
        ['set', 'push', 'add', 'unshift'].includes(n.expression.name.text)
      )
        found.set(
          n.expression.expression.text,
          `${found.get(n.expression.expression.text) ?? ''}\n${n.arguments.map((a) => a.getText(sf)).join(', ')}`,
        );
      // `where = { AND: [policy] }`
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(n.left)
      )
        found.set(
          n.left.text,
          `${found.get(n.left.text) ?? ''}\n${n.right.getText(sf)}`,
        );
      ts.forEachChild(n, visit);
    };
    visit(scope);
    return found;
  };

  const policedText = (
    text: string,
    declared: Map<string, string>,
    seen: Set<string>,
    depth: number,
  ): boolean => {
    if (POLICY_SOURCES.test(text)) return true;
    if (depth > 6) return false;
    for (const id of new Set(identifiersOf(text))) {
      if (seen.has(id) || !declared.has(id)) continue;
      seen.add(id);
      if (policedText(declared.get(id)!, declared, seen, depth + 1))
        return true;
    }
    return false;
  };

  const record = (node: ts.Node, kind: Site['kind'], text: string) => {
    const { scope, name } = outermost(node);
    const declared = declarationsIn(scope);
    sites.push({
      file,
      fn: name,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      kind,
      text,
      policed: policedText(text, declared, new Set(), 0),
    });
  };

  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const callee = node.expression;
      const target = callee.expression;
      if (
        QUERY_METHODS.has(callee.name.text) &&
        ts.isPropertyAccessExpression(target) &&
        target.name.text === 'stayEntry'
      )
        record(node, 'prisma', node.getText(sf));
      else if (
        /^\$queryRaw(Unsafe)?$/.test(callee.name.text) &&
        rawReadsEntries(node.getText(sf))
      )
        record(node, 'raw', node.getText(sf));
    }
    if (
      ts.isTaggedTemplateExpression(node) &&
      /\$queryRaw(Unsafe)?$/.test(node.tag.getText(sf)) &&
      rawReadsEntries(node.getText(sf))
    )
      record(node, 'raw', node.getText(sf));
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return sites;
}

function sourceFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? sourceFiles(path.join(dir, entry.name))
        : entry.name.endsWith('.ts') &&
            !entry.name.endsWith('.spec.ts') &&
            !entry.name.endsWith('.d.ts')
          ? [path.join(dir, entry.name)]
          : [],
    );
}

const relative = (file: string) =>
  path.relative(ROOT, file).split(path.sep).join('/');

const realSites = (): Site[] =>
  sourceFiles(ROOT).flatMap((file) =>
    scan(relative(file), fs.readFileSync(file, 'utf8')),
  );

/**
 * The queries that read entries WITHOUT the read policy, and why they may. The key is `file::function`. Each reason says
 * who runs the query and why what it looks at is not "what the person may read". A reader-facing path is never here:
 * those go through `stayReadWhere` (the database spec names every one of them).
 */
const EXEMPT: Record<string, string> = {
  // ---- The system, not a reader: nobody is told anything by these. ----
  'stay-alerts/stay-alert.calculator.ts::readCandidates':
    'The pass of the alert levels runs as the system over every entry in force of the suspension register and writes a level and a generation; it names nobody. WHO is told is decided later, per recipient, by `stayReadWhere` at send time (stay-alert.recipients.ts).',
  'stay-alerts/stay-alert.recipients.ts::readEntries':
    'Reads the entries a pass changed to find their candidate recipients; each candidate is then checked with `stayReadWhere` in the same transaction before any bell is addressed (the second query of `recipientsOf`).',
  'stay-alerts/stay-alert.dispatch.ts::StayAlertDispatchService.runAfterRecordCommand':
    'Reads only the ids of the entries in force of the record the command that just ran changed, to run the pass of the alert levels over them; the ids reach nobody, and WHO is told is decided later, per recipient, by `stayReadWhere` at send time.',
  'stay-alerts/stay-alert.dispatch.ts::namedEntries':
    "Reads only the code and the record kind of entries whose bells have already been addressed to a recipient who passed `stayReadWhere` at send time; the code goes into that recipient's own notice, the kind chooses the tab its link opens.",
  'stay-backfill.ts::*':
    "The operator's one-off load of the registers from the records (Task 114): a command-line tool run by whoever holds the database, with no reader and no route. It reports and writes; nothing it reads is sent to a person.",
  'stay-legacy-entry.ts::*':
    "Opens the entry of a record that was suspended before the registers existed, inside the transaction of the command that needed it (or the operator's load); a write path that looks for its own duplicate, and answers no read.",
  // ---- Write paths that look for an entry to protect a rule, and say a code, never the entry. ----
  'stay-entry-command.service.ts::assertNoEntryLinks':
    'The guard of a delete: it counts the entries that point at the one being deleted (merged into it, continued from it) and refuses with a code. The person already reads the entry (the command reads it under `stayReadWhere` first); the answer names no other entry.',
  'stay-entry-query.service.ts::sameDecisionEntries':
    'Candidates for the "same decision" rule. Its callers either re-filter the ids through `stayReadWhere` before telling a person (`duplicatesOf`) or are the write-time duplicate check, which answers with a refusal code (the entry command).',
  'stay-entry-query.service.ts::StayEntryQueryService.lastReviewPeriodIds':
    'Answers a list of ids that is only ever used as `{ id: { in: ids } }` inside `whereWithin`, ANDed with the read policy; it is cut to the register and kind asked and is never returned to a client.',
  'stay-import/stay-import.bulk.ts::keysInRegister':
    'The write-time duplicate check of an import confirmation (BR-15: every status counts, whoever reads it): it decides whether a row is added, and answers with counts. What the person is TOLD about a duplicate is made in the preview (`markEntries`), under the policy.',
  'stay-import/stay-import.confirm.ts::StayImportConfirmService.entriesStillThere':
    'Checks that the entries the preview named (it never names one that is out of reach) still exist before a skipped row is counted; it answers a set of ids to the write path and nothing to a client.',
  'stay-import/stay-import.duplicates.ts::markEntries':
    'The preview of an import: it reads every candidate of the register ON PURPOSE and then tells a row only what the person may see of them: the second query keeps the ids that pass `stayReadWhere`, the rest become "OUT_OF_REACH" with nothing of the entry (BR-35). The database spec `stay-read-policy.database.spec.ts` holds this one.',
  // ---- Limitation: commands that recompute, and the settings' impact. ----
  'stay-limitation.service.ts::recomputeAutoLimitations':
    "Reads back, inside the settings command, the entries whose confirmed expiry the recomputation moved, to take the confirmation off; a write path of the administrator's `write:Setting`, which answers counts.",
  'stay-limitation.service.ts::staySettingsImpact':
    'The count of what a changed setting would recompute, for the administrator who holds `write:Setting`: a number per register, never an entry.',
  'stay-limitation.service.ts::StayLimitationService.syncFromParent':
    "Record to register (BR-34): the record's own command, run by a person who writes the RECORD, recomputes the limitation of the entries in force of that record; a write path that answers no entry.",
  'stay-limitation.service.ts::StayLimitationService.previousManualLimitation':
    'Finds the entry of the time before; its only caller, `openingSuggestions`, tells it to the person only when that entry passes `stayReadWhere` (found by Task 118: it used to tell it without the check).',
  'stay-link.service.ts::StayLinkService.writeAttachment':
    'Looks for a second entry in force on the record the entry is attached to, to refuse (BR-02); a write path; the refusal names the holder only to a person who may read it (`stayReadWhere`, Task 118).',
  'stay-link.service.ts::StayLinkService.compare':
    'Reads the names behind the unit, officer and crime of the two entries the comparison has just read under `reachableEntry`; the name of a target cell the person may not read is left out.',
  'stay-link.service.ts::StayLinkService.merge':
    'Finds the entry in force the merge folds into, to lock it; the target is then read with `reachableEntry` (the read policy and the reach of the change) before anything is done or said.',
  'stay-link.service.ts::StayLinkService.targetOf':
    'Finds the entry in force of the record and reads it with `reachableEntry` (the read policy and the reach of the change); "not found" otherwise.',
  // ---- The rows of the page are the policy\'s already; these look further only to judge them. ----
  'stay-list-rows.ts::stayRowReader':
    'Finds the entries that point at the rows of a page that the policy already cut, to say whether a row may be deleted; the answer is a boolean per row, not an entry.',
  'stay-entry-chain.ts::chainReader':
    'Finds the other entries of the chain of an entry. The command reads each through `reachableEntry` (the policy) before anything of it is told; the list only answers a boolean per row.',
  'stay-entry-command.service.ts::assertChainOrder':
    'Reads only the decision day of the entry an edited entry continues, or of what continues it, inside the edit the person already reads and may change (`reachableEntry`); it answers a refusal code, never the other entry, and compares nothing when the person may not read the decision day (the case mask).',
  'stay-record-restore-block.ts::recordRestoreBlock':
    'The screen of a record asks why "Phục hồi" is not offered: it reads the entry in force of THAT record, which the person reached through the record\'s own read (`getById`, scope and restriction included), and answers only a reason code; a case that hides its limitation from the person gets "unreadable" and no date (BR-18).',
  'stay-entry-command.service.ts::assertNothingMergedInto':
    'Counts the entries merged into those a delete with data already admitted through `reachableEntry`, to refuse it; nothing of them is told.',
  'stay-undo-verdict.ts::undoOffers':
    'Judges whether the rows of a page that the policy already cut can be un-done (their snapshot, the stamp of the entry they were merged into); the answer is a set of booleans per row.',
  'stay-previous-manual-limitation.ts::previousManualLimitationFor':
    'The first query only finds the latest entry of the record; the second applies `stayReadWhere` to its id and the case mask follows, before a word of it is said (it answers null for "not readable" as for "none").',
  'stay-record-delete-guard.ts::activeEntriesOfRecords':
    'The first query finds the entries in force of the records; each is then re-read under `stayReadWhere` of its register, and a record whose entry the person may not read is told as "in a register" with no entry named.',
  // ---- Write paths of the register service: idempotent replay, locks, the holder of a record. ----
  'stay-register.service.ts::restoreReplayOf':
    'Finds the entry a request key was already used for, in the same transaction, to answer a replay of the same command; the person replaying is the one who wrote it.',
  'stay-register.service.ts::expiryReplayOf':
    'The same replay check for "Ghi nhận hết thời hiệu".',
  'stay-register.service.ts::activeHolderOf':
    'Finds the entry in force of a record, for the rules BR-02 (one in force per record per register); a write path.',
  'stay-register.service.ts::lockedEntry':
    "Reads the entry a command on a record is about, to lock it; the command is the record's own.",
  'stay-register.service.ts::StayRegisterService.suspendIncident':
    'Counts the entries the incident had, to say whether this is its first suspension; a number inside the command.',
  'stay-register.service.ts::StayRegisterService.writeCaseOpening':
    'Counts the entries the case had, to say whether this is its first; a number inside the command.',
  'stay-register.service.ts::writeRecordDecision':
    "Reads the entry in force of a record inside the record's own command (its decision is written to the entry).",
};

const key = (site: Site) => `${site.file}::${site.fn}`;
/** The exemption that covers a site: its function, or the whole file (`file::*`). */
const exemptionKeyOf = (site: Site): string | undefined =>
  [key(site), `${site.file}::*`].find((candidate) => candidate in EXEMPT);

/**
 * THE one way to say "the record already has an entry in force" (BR-02 refused, BR-18, AC-111): `refuseSecondActive`,
 * which names the holder entry only to a person who may READ it. A command that raised the code by hand would name the
 * holder to anybody, and a call whose promise is not awaited would not refuse at all.
 */
interface RefusalFault {
  file: string;
  line: number;
  fault: string;
}
const REFUSAL_HELPER = 'refuseSecondActive';
const REFUSAL_CODE = 'RECORD_ALREADY_IN_REGISTER';
const REFUSAL_WIRE = 'STAY_RECORD_ALREADY_IN_REGISTER';

function scanRefusals(
  file: string,
  source: string,
): { calls: number; definitions: number; faults: RefusalFault[] } {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const lineOf = (node: ts.Node) =>
    sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const faults: RefusalFault[] = [];
  let calls = 0;
  let definitions = 0;
  const insideHelper = (node: ts.Node): boolean => {
    for (let n: ts.Node | undefined = node.parent; n; n = n.parent)
      if (ts.isFunctionDeclaration(n) && n.name?.text === REFUSAL_HELPER)
        return true;
    return false;
  };
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === REFUSAL_HELPER) {
      definitions += 1;
      if (!/\bstayReadWhere\b/.test(node.getText(sf)))
        faults.push({
          file,
          line: lineOf(node),
          fault: 'the helper does not ask the read policy',
        });
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === REFUSAL_HELPER
    ) {
      calls += 1;
      if (
        !ts.isAwaitExpression(node.parent) &&
        !ts.isReturnStatement(node.parent)
      )
        faults.push({
          file,
          line: lineOf(node),
          fault: 'the refusal is not awaited, so it would not refuse',
        });
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === REFUSAL_CODE &&
      !insideHelper(node)
    )
      faults.push({
        file,
        line: lineOf(node),
        fault: 'raises the code by hand instead of through the helper',
      });
    if (ts.isStringLiteralLike(node) && node.text === REFUSAL_WIRE)
      faults.push({
        file,
        line: lineOf(node),
        fault: 'spells the wire code by hand',
      });
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { calls, definitions, faults };
}

describe('the refusal of BR-02 goes through the one helper that reads the policy (Lane W, BR-18, AC-111)', () => {
  const real = sourceFiles(ROOT)
    // The table of the codes defines the code; it is the one place that may spell it.
    .filter((file) => relative(file) !== 'stay-register.codes.ts')
    .map((file) => ({
      file: relative(file),
      ...scanRefusals(relative(file), fs.readFileSync(file, 'utf8')),
    }));

  it('finds the helper and every command that refuses with it (the gate is not green by being empty)', () => {
    expect(real.reduce((sum, r) => sum + r.definitions, 0)).toBe(1);
    // Suspend an incident, the race after the check, open for case, undo an ending, move to the other register, attach.
    expect(real.reduce((sum, r) => sum + r.calls, 0)).toBeGreaterThanOrEqual(6);
    expect(
      real.find((r) => r.file === 'stay-link.service.ts')?.calls,
    ).toBeGreaterThanOrEqual(1);
  });

  it('no command raises the code by hand, none forgets to await the refusal, and the helper asks the policy', () => {
    expect(real.flatMap((r) => r.faults)).toEqual([]);
  });

  describe('seeded faults', () => {
    const helper = (body: string) =>
      `export async function refuseSecondActive(tx: any) { ${body} }`;
    const faultsOf = (source: string) =>
      scanRefusals('fixture.ts', source).faults.map((f) => f.fault);

    it('a command that throws the code by hand is red', () => {
      expect(
        faultsOf(
          `function f(active: any) { throw new StayRuleError(STAY_ERROR.RECORD_ALREADY_IN_REGISTER, { entryId: active.id }); }`,
        ),
      ).toEqual(['raises the code by hand instead of through the helper']);
    });

    it('the wire code spelled by hand is red', () => {
      expect(
        faultsOf(`const code = 'STAY_RECORD_ALREADY_IN_REGISTER';`),
      ).toEqual(['spells the wire code by hand']);
    });

    it('a call that is not awaited is red', () => {
      expect(
        faultsOf(
          `${helper('await stayReadWhere(tx); throw new Error(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);')}
           async function f(tx: any, h: any) { refuseSecondActive(tx, h); }`,
        ),
      ).toEqual(['the refusal is not awaited, so it would not refuse']);
    });

    it('a helper that does not ask the read policy is red', () => {
      expect(
        faultsOf(
          helper('throw new Error(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);'),
        ),
      ).toEqual(['the helper does not ask the read policy']);
    });

    it('the helper that asks the policy and a command that awaits it are green', () => {
      expect(
        faultsOf(
          `${helper('await stayReadWhere(tx); throw new Error(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);')}
           async function f(tx: any, h: any) { await refuseSecondActive(tx, h); }
           async function g(tx: any, h: any) { return refuseSecondActive(tx, h); }`,
        ),
      ).toEqual([]);
    });
  });
});

describe('the read-policy gate (Task 118)', () => {
  const sites = realSites();

  it('finds the queries of the module (the gate is not green by being empty)', () => {
    expect(sites.length).toBeGreaterThan(40);
    expect(sites.filter((s) => s.kind === 'raw').length).toBeGreaterThan(0);
    // The queries that are known to be reader-facing are among those it found, and they are policed.
    const policedIn = (file: string) =>
      sites.filter((s) => s.file === file && s.policed).length;
    expect(policedIn('stay-entry-query.service.ts')).toBeGreaterThan(5);
    expect(policedIn('stay-export.service.ts')).toBeGreaterThanOrEqual(3);
    expect(policedIn('stay-import/stay-import.duplicates.ts')).toBeGreaterThan(
      0,
    );
  });

  it('every query that reads entries goes through the read policy or is exempted with a reason', () => {
    const open = sites
      .filter((s) => !s.policed && exemptionKeyOf(s) === undefined)
      .map((s) => `${s.file}:${s.line} ${s.fn}`);
    expect(open).toEqual([]);
  });

  it('every exemption names a query that exists, still unpoliced, and gives a reason', () => {
    const unpoliced = new Set(
      sites.filter((s) => !s.policed).map((s) => exemptionKeyOf(s) ?? key(s)),
    );
    for (const [name, why] of Object.entries(EXEMPT)) {
      expect({ name, found: unpoliced.has(name) }).toEqual({
        name,
        found: true,
      });
      expect(why.length).toBeGreaterThan(40);
    }
  });

  describe('seeded faults: the gate is red on a query that skips the policy', () => {
    const wrap = (body: string) => `
      import { stayReadWhere } from './stay-entry-query.service';
      export class Svc {
        constructor(private readonly prisma: any) {}
        async run(reader: any) {
          ${body}
        }
      }`;
    const policedAt = (source: string) =>
      scan('fixture.ts', source).map((s) => s.policed);

    it('a query with the policy in its filter is policed', () => {
      expect(
        policedAt(
          wrap(`const readable = await stayReadWhere(this.prisma, reader, 'SUSPENSION');
                return this.prisma.stayEntry.findMany({ where: { AND: [{ id: 'x' }, readable] } });`),
        ),
      ).toEqual([true]);
    });

    it('a query whose filter is made from the policy through two variables is policed', () => {
      expect(
        policedAt(
          wrap(`const readable = await stayReadWhere(this.prisma, reader, 'SUSPENSION');
                const base = { AND: [readable] };
                const where = { AND: [base, { id: 'x' }] };
                return this.prisma.stayEntry.count({ where });`),
        ),
      ).toEqual([true]);
    });

    it('a query with no policy is NOT policed (findMany, findFirst, count, groupBy, aggregate)', () => {
      for (const method of [
        'findMany',
        'findFirst',
        'findFirstOrThrow',
        'count',
        'groupBy',
        'aggregate',
      ])
        expect({
          method,
          policed: policedAt(
            wrap(
              `return this.prisma.stayEntry.${method}({ where: { code: { contains: 'x' } } });`,
            ),
          ),
        }).toEqual({ method, policed: [false] });
    });

    it('a policy that is computed and then not used is NOT policed', () => {
      expect(
        policedAt(
          wrap(`const readable = await stayReadWhere(this.prisma, reader, 'SUSPENSION');
                void readable;
                return this.prisma.stayEntry.findMany({ where: { register: 'SUSPENSION' } });`),
        ),
      ).toEqual([false]);
    });

    it('a policy used by ANOTHER query of the same function does not police this one', () => {
      expect(
        policedAt(
          wrap(`const readable = await stayReadWhere(this.prisma, reader, 'SUSPENSION');
                const a = await this.prisma.stayEntry.findMany({ where: readable });
                const b = await this.prisma.stayEntry.findMany({ where: { register: 'SUSPENSION' } });
                return [a, b];`),
        ),
      ).toEqual([true, false]);
    });

    it('a raw SELECT of the table is found, and not policed unless the policy is in it', () => {
      const raw = (clause: string) =>
        wrap(`${clause}
              return this.prisma.$queryRaw\`SELECT id FROM "stay_entries" WHERE register = 'SUSPENSION'\`;`);
      expect(
        scan('fixture.ts', raw('')).map((s) => [s.kind, s.policed]),
      ).toEqual([['raw', false]]);
    });

    it('a lock or a write of the table is not a read of it', () => {
      expect(
        scan(
          'fixture.ts',
          wrap(`await this.prisma.$queryRaw\`SELECT id FROM "stay_entries" WHERE id = \${id} FOR UPDATE\`;
                await this.prisma.$queryRaw\`UPDATE "stay_entries" SET note = 'x'\`;`),
        ),
      ).toEqual([]);
    });
  });
});
