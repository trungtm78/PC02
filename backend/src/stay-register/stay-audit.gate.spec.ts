import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

/**
 * The audit gate of the register (AC-78, BR-24): every command of the services of `src/stay-register/` leaves one audit
 * line AND one row of the history of the entry it changes, or says in this file why it leaves one only.
 *
 * It reads the SOURCE, not the behaviour: a command is a public method of a class below; from it the gate follows every
 * call to a method or a function of this module and looks for the two writes (`audit.log(` and `stayEntryChange.create`
 * or `createMany`). A new public method that is in neither list below makes the gate red, so a command cannot be added
 * without somebody saying which it is; a command in the list whose body no longer reaches both writes is red too.
 * A CLASS the lists do not name is not invisible either: every `*.service.ts` of the module is read, and a class that opens a
 * transaction or writes an audit line without being listed (or explained in `NOT_COMMAND_SERVICES`) is red.
 *
 * What an audit line may CONTAIN is a different question (AC-78: person, time, record code, kind of operation; never a
 * case text nor a name): the database spec `stay-history.database.spec.ts` scans the rows the commands wrote.
 */
const ROOT = __dirname;

/** The classes whose public methods are commands or reads, file by file. */
const CLASSES: Record<
  string,
  { class: string; commands: string[]; reads: string[] }
> = {
  'stay-entry-command.service.ts': {
    class: 'StayEntryCommandService',
    commands: [
      'create',
      'update',
      'restore',
      'restoreCase',
      'recogniseExpiry',
      'adjustLimitation',
      'remove',
    ],
    reads: ['deletionImpact'],
  },
  'stay-lifecycle.service.ts': {
    class: 'StayLifecycleService',
    commands: [
      'archive',
      'unarchive',
      'archiveMany',
      'unarchiveMany',
      'deleteWithData',
    ],
    reads: ['deletionWithDataImpact'],
  },
  'stay-limitation.service.ts': {
    class: 'StayLimitationService',
    commands: [
      'adjust',
      'saveSettings',
      'syncFromParent',
      'pushToRecord',
      'giveBackRecordColumns',
    ],
    reads: [
      'recordColumnsOf',
      'readSettings',
      'settingsImpact',
      'previewLimitation',
      'limitationFor',
      'lockRecordOf',
      'previousManualLimitation',
      'openingSuggestions',
    ],
  },
  'stay-register.service.ts': {
    class: 'StayRegisterService',
    commands: [
      'suspendIncident',
      'restoreIncident',
      'openForCase',
      'recordExpiryForCase',
      'recordExpiryForIncident',
      'recordExpiryOfUnlinked',
      'discontinueCaseByExpiry',
      'moveToDiscontinuation',
      'closeForCase',
      'undoIncidentEnding',
      'undoUnlinkedExpiry',
    ],
    reads: ['checkExpiryRecordable'],
  },
  'stay-link.service.ts': {
    class: 'StayLinkService',
    commands: ['attach', 'merge', 'restoreWithNewRecord', 'unmerge'],
    reads: ['attachableRecords', 'compare'],
  },
  'stay-undo.service.ts': {
    class: 'StayUndoService',
    commands: ['undoRestore', 'undoExpiry'],
    reads: [],
  },
  'stay-reconcile.service.ts': {
    class: 'StayReconcileService',
    commands: ['reconcile'],
    reads: [],
  },
  'stay-review.service.ts': {
    class: 'StayReviewService',
    commands: ['record', 'recordMany', 'correct'],
    reads: ['history'],
  },
  'stay-bulk.service.ts': {
    class: 'StayBulkService',
    commands: ['deleteMany'],
    reads: [],
  },
  'stay-import/stay-import.confirm.ts': {
    class: 'StayImportConfirmService',
    commands: ['confirm'],
    reads: [],
  },
};

/**
 * The commands that write one of the two for a reason the SPEC gives. Each says which and why; adding one here is a
 * decision that is read in review, not a way round the gate.
 */
const EXEMPT: Record<string, { audit?: true; change?: true; why: string }> = {
  'StayEntryCommandService.remove': {
    change: true,
    why: 'The entry is deleted with its history (cascade): the audit line is what is left of it (BR-24).',
  },
  'StayLifecycleService.deleteWithData': {
    change: true,
    why: 'The entry is deleted with its history (cascade): the audit line is what is left of it (BR-24).',
  },
  'StayBulkService.deleteMany': {
    change: true,
    why: 'It calls StayEntryCommandService.remove once per row (which audits it): the entry is deleted with its history.',
  },
  'StayEntryCommandService.restoreCase': {
    audit: true,
    change: true,
    why: 'The case is edited (or the legal action drafted) by the case module, which audits it and moves the entry through the register door; this command writes nothing of its own.',
  },
  'StayLimitationService.pushToRecord': {
    change: true,
    why: 'A helper of update / adjust, which write the history of the entry; it writes the audit line of the RECORD it changes.',
  },
  'StayLimitationService.giveBackRecordColumns': {
    change: true,
    why: 'A step of StayLinkService.unmerge, which writes the history rows of both entries; it writes the audit line of the RECORD it changes.',
  },
};

/**
 * The classes of the module that open a transaction or write an audit line and are not commands on the entries of the
 * register, each with why. Not a way round the gate: a command class belongs in `CLASSES`.
 */
const NOT_COMMAND_SERVICES: Record<string, string> = {
  StayExportService:
    'It changes no entry: it writes the audit line of an export (who exported which register), and nothing else (AC-78).',
};

const AUDIT_WRITE = /\baudit\s*\.\s*log\s*\(|\bauditOf\s*\(/;
const CHANGE_WRITE =
  /\bstayEntryChange\s*\.\s*(create|createMany)\s*\(|\bwriteHistory\s*\(/;

interface Body {
  text: string;
  calls: Set<string>;
}

/**
 * Whether `callee` is a call the gate follows: a function of the module (`record(tx)`), a method of the class
 * (`this.record()`), or a method of a service the class holds (`this.commands.remove()`, `door.restoreIncident()`). A call on anything else (a
 * transaction, an array, a map, a string) is not followed: `tx.stayEntry.update()`, `rows.push()` and `ids.has()` share
 * their names with methods of this module, and following them would call almost everything an audited command.
 */
function followed(callee: ts.Expression): string | null {
  if (ts.isIdentifier(callee)) return callee.text;
  if (!ts.isPropertyAccessExpression(callee)) return null;
  const receiver = callee.expression;
  // `const door = this.stayDoor`: the register door the command service is handed (the one alias that is followed).
  if (ts.isIdentifier(receiver) && receiver.text === 'door')
    return callee.name.text;
  if (receiver.kind === ts.SyntaxKind.ThisKeyword) return callee.name.text;
  if (
    ts.isPropertyAccessExpression(receiver) &&
    receiver.expression.kind === ts.SyntaxKind.ThisKeyword &&
    !/^(prisma|db|client|tx|logger|audit)$/.test(receiver.name.text)
  )
    return callee.name.text;
  return null;
}

/** Every method and top-level function of the sources, by name (the same name twice is merged: more calls, not fewer). */
function bodiesOf(sources: Record<string, string>): Map<string, Body> {
  const bodies = new Map<string, Body>();
  const add = (name: string, node: ts.Node, sf: ts.SourceFile) => {
    const text = node.getText(sf);
    const body = bodies.get(name) ?? { text: '', calls: new Set<string>() };
    body.text += `\n${text}`;
    const visit = (child: ts.Node) => {
      if (ts.isCallExpression(child)) {
        const called = followed(child.expression);
        if (called !== null) body.calls.add(called);
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    bodies.set(name, body);
  };
  for (const [file, source] of Object.entries(sources)) {
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    // Top level only: a function declared inside a method is part of that method's text, not a name of its own that
    // another call could be taken for.
    const declare = (node: ts.Node) => {
      if (ts.isMethodDeclaration(node) && node.body)
        add(node.name.getText(sf), node, sf);
      else if (ts.isFunctionDeclaration(node) && node.name && node.body)
        add(node.name.text, node, sf);
      else if (ts.isVariableStatement(node)) {
        for (const declaration of node.declarationList.declarations)
          if (
            ts.isIdentifier(declaration.name) &&
            declaration.initializer &&
            (ts.isArrowFunction(declaration.initializer) ||
              ts.isFunctionExpression(declaration.initializer))
          )
            add(declaration.name.text, declaration.initializer, sf);
      } else if (ts.isClassDeclaration(node)) node.members.forEach(declare);
    };
    sf.statements.forEach(declare);
  }
  return bodies;
}

/** Whether `start` reaches a text matching `pattern` through the calls of the module. */
function reaches(
  bodies: Map<string, Body>,
  start: string,
  pattern: RegExp,
): boolean {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const name = stack.pop() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    const body = bodies.get(name);
    if (!body) continue;
    if (pattern.test(body.text)) return true;
    for (const called of body.calls) stack.push(called);
  }
  return false;
}

/** The public methods of a class, by name. */
function publicMethodsOf(source: string, className: string): string[] {
  const sf = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  sf.forEachChild((node) => {
    if (ts.isClassDeclaration(node) && node.name?.text === className)
      for (const member of node.members)
        if (
          ts.isMethodDeclaration(member) &&
          !member.modifiers?.some(
            (m) =>
              m.kind === ts.SyntaxKind.PrivateKeyword ||
              m.kind === ts.SyntaxKind.ProtectedKeyword,
          )
        )
          names.push(member.name.getText(sf));
  });
  return names;
}

/** A class of a `*.service.ts` that opens a transaction or writes an audit line: what makes it a command class. */
const WRITES = /\$transaction\b|\baudit\s*\.\s*log\s*\(|\bauditOf\s*\(/;

/** The classes of the `*.service.ts` files that write (`file:Class`), whether the lists know them or not. */
function writingClassesOf(sources: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    if (!/\.service\.ts$/.test(file)) continue;
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    sf.forEachChild((node) => {
      if (
        ts.isClassDeclaration(node) &&
        node.name &&
        WRITES.test(node.getText(sf))
      )
        found.push(`${file}:${node.name.text}`);
    });
  }
  return found;
}

interface Verdict {
  unlisted: string[];
  unclassified: string[];
  withoutAudit: string[];
  withoutChange: string[];
  staleExemptions: string[];
}

/** The gate itself, on any set of sources: the real ones below, and a made-up one that proves it can be red. */
function judge(
  sources: Record<string, string>,
  classes: typeof CLASSES,
  exempt: typeof EXEMPT,
  notCommands: Record<string, string> = NOT_COMMAND_SERVICES,
): Verdict {
  const bodies = bodiesOf(sources);
  const verdict: Verdict = {
    unlisted: [],
    unclassified: [],
    withoutAudit: [],
    withoutChange: [],
    staleExemptions: [],
  };
  const listed = new Set(
    Object.entries(classes).map(([file, spec]) => `${file}:${spec.class}`),
  );
  for (const writer of writingClassesOf(sources)) {
    const name = writer.split(':')[1];
    if (!listed.has(writer) && !(name in notCommands))
      verdict.unlisted.push(writer);
  }
  for (const [file, spec] of Object.entries(classes)) {
    const known = new Set([...spec.commands, ...spec.reads]);
    for (const method of publicMethodsOf(sources[file], spec.class))
      if (!known.has(method))
        verdict.unclassified.push(`${spec.class}.${method}`);
    for (const command of spec.commands) {
      const key = `${spec.class}.${command}`;
      const skip = exempt[key];
      const audits = reaches(bodies, command, AUDIT_WRITE);
      const changes = reaches(bodies, command, CHANGE_WRITE);
      if (!audits && !skip?.audit) verdict.withoutAudit.push(key);
      if (!changes && !skip?.change) verdict.withoutChange.push(key);
      // An exemption for a write the command does make is stale: the reason it gives no longer holds.
      if (skip?.audit && audits) verdict.staleExemptions.push(`${key} (audit)`);
      if (skip?.change && changes)
        verdict.staleExemptions.push(`${key} (change)`);
    }
  }
  return verdict;
}

const CLEAN: Verdict = {
  unlisted: [],
  unclassified: [],
  withoutAudit: [],
  withoutChange: [],
  staleExemptions: [],
};

describe('the audit gate of the register (AC-78, BR-24)', () => {
  const sources = Object.fromEntries(
    // Every file of the module: a command reaches helpers in other files (`stay-legacy-entry.ts`, the limitation service).
    (function listing(dir: string): string[] {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .flatMap((entry) =>
          entry.isDirectory()
            ? listing(path.join(dir, entry.name))
            : /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)
              ? [path.join(dir, entry.name)]
              : [],
        );
    })(ROOT).map((file) => [
      path.relative(ROOT, file).split(path.sep).join('/'),
      fs.readFileSync(file, 'utf8'),
    ]),
  );

  it('every public method of the command services is a command or a read, and every command audits and writes its history', () => {
    expect(judge(sources, CLASSES, EXEMPT)).toEqual(CLEAN);
  });

  it('finds every class it is asked about (a renamed class would otherwise pass for having no methods)', () => {
    for (const [file, spec] of Object.entries(CLASSES))
      expect(publicMethodsOf(sources[file], spec.class).length).toBeGreaterThan(
        0,
      );
  });

  it('is red on the real source with the audit line of "archive" taken out', () => {
    const line =
      'await this.auditOf(tx, actor, STAY_AUDIT.ENTRY_ARCHIVED, entry);';
    const file = 'stay-lifecycle.service.ts';
    expect(sources[file]).toContain(line);
    const verdict = judge(
      { ...sources, [file]: sources[file].replace(line, () => '') },
      CLASSES,
      EXEMPT,
    );
    expect(verdict.withoutAudit).toEqual([
      'StayLifecycleService.archive',
      'StayLifecycleService.archiveMany',
    ]);
  });

  describe('a class the lists do not name (I-4)', () => {
    it('finds StayLinkService among the services that write: the lists name it, and the first test above judges every other', () => {
      expect(writingClassesOf(sources)).toEqual(
        expect.arrayContaining(['stay-link.service.ts:StayLinkService']),
      );
    });

    it('is red on the real source when StayLinkService is taken out of the lists', () => {
      const { 'stay-link.service.ts': _link, ...without } = CLASSES;
      expect(_link.commands).toEqual(
        expect.arrayContaining(['attach', 'merge', 'restoreWithNewRecord']),
      );
      const verdict = judge(sources, without, EXEMPT);
      expect(verdict.unlisted).toContain(
        'stay-link.service.ts:StayLinkService',
      );
    });

    it('is red on the real source when StayLinkService gets a public method nobody classified', () => {
      const file = 'stay-link.service.ts';
      const head = 'export class StayLinkService {';
      expect(sources[file]).toContain(head);
      const verdict = judge(
        {
          ...sources,
          [file]: sources[file].replace(
            head,
            () =>
              `${head}\n  async sneaky(tx) { await tx.stayEntry.update({}); }`,
          ),
        },
        CLASSES,
        EXEMPT,
      );
      expect(verdict.unclassified).toContain('StayLinkService.sneaky');
    });

    it('is red on a new service that opens a transaction, and clean once it is listed or explained', () => {
      const FILE = 'new-thing.service.ts';
      const source = {
        ...sources,
        [FILE]:
          'export class NewThing { run() { return this.prisma.$transaction(async () => 1); } }',
      };
      expect(judge(source, CLASSES, EXEMPT).unlisted).toContain(
        `${FILE}:NewThing`,
      );
      expect(
        judge(source, CLASSES, EXEMPT, { NewThing: 'a read in a transaction' })
          .unlisted,
      ).not.toContain(`${FILE}:NewThing`);
      expect(
        judge(
          source,
          {
            ...CLASSES,
            [FILE]: { class: 'NewThing', commands: [], reads: ['run'] },
          },
          EXEMPT,
        ).unlisted,
      ).not.toContain(`${FILE}:NewThing`);
    });

    it('is red on a new service that only writes an audit line', () => {
      const FILE = 'quiet.service.ts';
      const verdict = judge(
        {
          ...sources,
          [FILE]: 'export class Quiet { run() { return this.audit.log({}); } }',
        },
        CLASSES,
        EXEMPT,
      );
      expect(verdict.unlisted).toContain(`${FILE}:Quiet`);
    });
  });

  describe('it can be red', () => {
    const FILE = 'made-up.service.ts';
    const classes = {
      [FILE]: { class: 'Made', commands: ['audited', 'silent'], reads: [] },
    };
    const source = (silent: string) => `
      export class Made {
        async audited(tx) {
          await tx.stayEntryChange.create({ data: {} });
          await this.audit.log({}, tx);
        }
        async silent(tx) { ${silent} }
      }`;

    it('a command that writes no audit line is reported', () => {
      const verdict = judge(
        { [FILE]: source('await tx.stayEntryChange.create({ data: {} });') },
        classes,
        {},
      );
      expect(verdict).toEqual({ ...CLEAN, withoutAudit: ['Made.silent'] });
    });

    it('a command that writes no history row is reported', () => {
      const verdict = judge(
        { [FILE]: source('await this.audit.log({}, tx);') },
        classes,
        {},
      );
      expect(verdict).toEqual({ ...CLEAN, withoutChange: ['Made.silent'] });
    });

    it('a command that reaches both writes through a helper of another file is clean', () => {
      const verdict = judge(
        {
          [FILE]: source('await record(tx);'),
          'helper.ts': `export async function record(tx) {
            await tx.stayEntryChange.createMany({ data: [] });
            await audit.log({}, tx);
          }`,
        },
        classes,
        {},
      );
      expect(verdict).toEqual(CLEAN);
    });

    it('a new public method nobody classified is reported', () => {
      const verdict = judge(
        {
          [FILE]: `export class Made {
            async audited(tx) { await tx.stayEntryChange.create({}); await this.audit.log({}, tx); }
            async silent(tx) { await tx.stayEntryChange.create({}); await this.audit.log({}, tx); }
            async sneaky(tx) { await tx.stayEntry.update({}); }
          }`,
        },
        classes,
        {},
      );
      expect(verdict).toEqual({ ...CLEAN, unclassified: ['Made.sneaky'] });
    });

    it('an exemption for a write the command does make is reported as stale', () => {
      const verdict = judge(
        {
          [FILE]: source(
            'await tx.stayEntryChange.create({}); await this.audit.log({}, tx);',
          ),
        },
        classes,
        { 'Made.silent': { audit: true, why: 'no longer true' } },
      );
      expect(verdict).toEqual({
        ...CLEAN,
        staleExemptions: ['Made.silent (audit)'],
      });
    });
  });
});
