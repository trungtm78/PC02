import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

/**
 * No controller of the module answers with a stay entry as it is stored (BR-18, AC-111; review lanes 4, C1).
 *
 * A stored entry carries copies of what other entries and records hold (`mergeSnapshot` names the entry merged into,
 * its record, its cells and the people copied; `recordSnapshot` and `endSnapshot` likewise), search shadows of its cells
 * and the server's own bookkeeping. The case policy does not blank them for an entry it hides nothing of, so every reply
 * goes through the public projection (`publicStayEntry`).
 *
 * The gate asks the TYPE CHECKER what each route answers with and walks that type, so a route added tomorrow is judged
 * without being listed here. What it cannot see through is refused: a route typed `any` or `unknown` is red.
 */

const BACKEND = path.resolve(__dirname, '../..');
const SEEDED = path.join(__dirname, '__seeded__.controller.ts');
const HTTP_DECORATORS = new Set([
  'Get',
  'Post',
  'Put',
  'Patch',
  'Delete',
  'All',
]);

/**
 * Places typed `unknown` by design: each carries the value of ONE cell or a detail of a refusal, never an entry. The
 * history rows are projected by `presentHistoryRow` (`stay-history.spec.ts`); the comparison gives the cells of the form
 * only (`ENTRY_FIELDS`), blank where the case hides them. A new one is red until it is judged and listed here.
 */
const CELL_VALUES: readonly string[] = [
  'StayBulkController.deleteMany answer.refused[].details[][key]',
  'StayBulkController.archiveMany answer.refused[].details[][key]',
  'StayBulkController.unarchiveMany answer.refused[].details[][key]',
  'StayReviewBulkController.recordMany answer.refused[].details[][key]',
  'StayLinkController.comparison answer.cells[].source',
  'StayLinkController.comparison answer.cells[].target',
  'StayRegisterController.entryHistory answer.items[].oldValue',
  'StayRegisterController.entryHistory answer.items[].newValue',
];

/** Columns only a stored entry has: a type that carries one of them is (part of) an entry as stored. */
const ENTRY_ONLY = [
  'mergeSnapshot',
  'recordSnapshot',
  'endSnapshot',
  'contentBd',
  'noteBd',
  'decisionNumberBd',
  'timKiemBd',
  'fullNameBd',
];
/** Bookkeeping of the server: told apart from the columns of other models by `register` + `recordKind`. */
const BOOKKEEPING = ['requestKey', 'alertGeneration', 'alertedLevel'];

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [full]
      : [];
  });
}

const controllerFiles = filesUnder(__dirname).filter((file) =>
  /@Controller\(/.test(fs.readFileSync(file, 'utf8')),
);

const posix = (file: string) => path.resolve(file).replace(/\\/g, '/');

/** A program over the controllers, plus `virtual` files that exist only for the checker. */
function programOf(roots: string[], virtual: Record<string, string>) {
  const config = ts.readConfigFile(
    path.join(BACKEND, 'tsconfig.json'),
    (file) => ts.sys.readFile(file),
  );
  const { options } = ts.parseJsonConfigFileContent(
    {
      compilerOptions: (config.config as { compilerOptions: object })
        .compilerOptions,
      files: [],
    },
    ts.sys,
    BACKEND,
  );
  const settings = { ...options, noEmit: true, incremental: false };
  const host = ts.createCompilerHost(settings);
  const seeded = new Map(
    Object.entries(virtual).map(([file, text]) => [posix(file), text]),
  );
  // A second host, to be asked for what is not virtual.
  const disk = ts.createCompilerHost(settings);
  host.getSourceFile = (file, language, onError, shouldCreate) => {
    const text = seeded.get(posix(file));
    return text === undefined
      ? disk.getSourceFile(file, language, onError, shouldCreate)
      : ts.createSourceFile(file, text, language, true);
  };
  host.fileExists = (file) => seeded.has(posix(file)) || disk.fileExists(file);
  return ts.createProgram([...roots, ...Object.keys(virtual)], settings, host);
}

const decoratorName = (decorator: ts.Decorator): string | null => {
  const call = decorator.expression;
  return ts.isCallExpression(call) && ts.isIdentifier(call.expression)
    ? call.expression.text
    : null;
};

const decorated = (node: ts.Node, names: ReadonlySet<string>): boolean =>
  ts.canHaveDecorators(node) &&
  (ts.getDecorators(node) ?? []).some((decorator) =>
    names.has(decoratorName(decorator) ?? ''),
  );

/** The route handlers of the controllers of one file. */
function handlersOf(source: ts.SourceFile) {
  const found: { route: string; method: ts.MethodDeclaration }[] = [];
  for (const statement of source.statements) {
    if (!ts.isClassDeclaration(statement)) continue;
    if (!decorated(statement, new Set(['Controller']))) continue;
    for (const member of statement.members) {
      if (ts.isMethodDeclaration(member) && decorated(member, HTTP_DECORATORS))
        found.push({
          route: `${statement.name?.text}.${member.name.getText(source)}`,
          method: member,
        });
    }
  }
  return found;
}

/** Where in the answer of one handler a stored entry, or a type nothing can be said of, travels. */
function leaksOf(checker: ts.TypeChecker, method: ts.MethodDeclaration) {
  const signature = checker.getSignatureFromDeclaration(method)!;
  const returned = checker.getReturnTypeOfSignature(signature);
  const answered = checker.getAwaitedType(returned) ?? returned;
  const leaks: string[] = [];
  const seen = new Set<ts.Type>();

  const visit = (type: ts.Type, at: string, depth: number) => {
    if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
      leaks.push(`${at}: any or unknown, nothing can be said of it`);
      return;
    }
    if (seen.has(type) || depth > 8) return;
    seen.add(type);
    if (type.isUnion()) {
      for (const part of type.types) visit(part, at, depth);
      return;
    }
    if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)))
      return;
    if (type.getCallSignatures().length > 0) return;
    if (type.getSymbol()?.getName() === 'Date') return;
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      for (const item of checker.getTypeArguments(type as ts.TypeReference))
        visit(item, `${at}[]`, depth + 1);
      return;
    }
    const properties = checker.getPropertiesOfType(type);
    const names = new Set(properties.map((property) => property.getName()));
    const stored = [
      ...ENTRY_ONLY.filter((name) => names.has(name)),
      ...(names.has('register') && names.has('recordKind')
        ? BOOKKEEPING.filter((name) => names.has(name))
        : []),
    ];
    if (stored.length > 0) {
      leaks.push(`${at}: a stored entry (${stored.join(', ')})`);
      return;
    }
    for (const property of properties)
      visit(
        checker.getTypeOfSymbolAtLocation(property, method),
        `${at}.${property.getName()}`,
        depth + 1,
      );
    const index = type.getStringIndexType();
    if (index) visit(index, `${at}[key]`, depth + 1);
  };

  visit(answered, 'answer', 0);
  return leaks;
}

const SEEDED_SOURCE = `
import type { StayEntry } from '@prisma/client';
import { publicStayEntry } from './stay-case-mask';
declare const entry: StayEntry;
declare const mask: { apply<E extends { caseId: string | null }>(e: E): E };
declare function Controller(path?: string): ClassDecorator;
declare function Get(path?: string): MethodDecorator;

@Controller('seeded')
export class Seeded {
  @Get() raw() { return entry; }
  @Get() masked() { return mask.apply(entry); }
  @Get() async nested() { return { done: [{ target: entry }] }; }
  @Get() spread() { const { id, ...rest } = entry; return { ...rest, id, extra: 1 }; }
  @Get() anything(): any { return entry; }
  @Get() accused() { return { people: [{ fullName: 'x', fullNameBd: 'x' }] }; }
  @Get() shown() { return publicStayEntry(mask.apply(entry)); }
  @Get() listRow() { return { id: entry.id, code: entry.code }; }
}
`;

describe('no route of the stay register answers with an entry as stored (C1, BR-18)', () => {
  jest.setTimeout(180_000);
  let checker: ts.TypeChecker;
  let program: ts.Program;

  beforeAll(() => {
    program = programOf(controllerFiles, { [SEEDED]: SEEDED_SOURCE });
    checker = program.getTypeChecker();
  });

  const routes = () =>
    controllerFiles.flatMap((file) =>
      handlersOf(program.getSourceFile(posix(file))!),
    );

  it('the detector sees a stored entry however it is wrapped, and passes the projection (seeded faults)', () => {
    const verdicts = Object.fromEntries(
      handlersOf(program.getSourceFile(posix(SEEDED))!).map(
        ({ route, method }) => [route, leaksOf(checker, method).length > 0],
      ),
    );
    expect(verdicts).toEqual({
      'Seeded.raw': true,
      'Seeded.masked': true,
      'Seeded.nested': true,
      'Seeded.spread': true,
      'Seeded.anything': true,
      'Seeded.accused': true,
      'Seeded.shown': false,
      'Seeded.listRow': false,
    });
  });

  it('reads every route the controllers declare (none skipped by the reader)', () => {
    const declared = controllerFiles.reduce(
      (total, file) =>
        total +
        (fs
          .readFileSync(file, 'utf8')
          .match(/^\s*@(Get|Post|Put|Patch|Delete|All)\(/gm)?.length ?? 0),
      0,
    );
    expect(declared).toBeGreaterThan(30);
    expect(routes()).toHaveLength(declared);
  });

  const found = () =>
    routes().flatMap(({ route, method }) =>
      leaksOf(checker, method).map((leak) => {
        const [at, ...why] = leak.split(': ');
        return { at: `${route} ${at}`, why: why.join(': ') };
      }),
    );

  it('no route answers with a stored entry, nor with a type nothing can be said of', () => {
    const red = found()
      .filter(
        ({ at, why }) =>
          !(why.startsWith('any or unknown') && CELL_VALUES.includes(at)),
      )
      .map(({ at, why }) => `${at}: ${why}`);
    expect(red).toEqual([]);
  });

  it('lists no place as a cell value that no route has any more', () => {
    const places = new Set(found().map(({ at }) => at));
    expect(CELL_VALUES.filter((at) => !places.has(at))).toEqual([]);
  });
});
