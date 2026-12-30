import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import * as ts from 'typescript';
import { PETITION_RESULT_COLUMNS } from './petition-result.service';

/**
 * GATE (SPEC BR-08, BR-10): `PetitionResultService` is the only writer of the two columns that mirror the history of a
 * petition's result. A write elsewhere would show a result that no entry records.
 *
 * Looking for the name of the column is not enough: the import from the old system wrote it through `...data`. So every
 * write of a petition must hand Prisma data this gate can read to the end: literals, conditional literals, functions of
 * this repository whose objects it can read in turn. Whatever it cannot read goes through `withoutPetitionResult(...)`.
 */
const BACKEND = resolve(__dirname, '../../..');
const OWNER = 'src/petitions/results/petition-result.service.ts';
const SAFE_CALL = 'withoutPetitionResult';
const COLUMNS: readonly string[] = PETITION_RESULT_COLUMNS;
const WRITES = new Set([
  'create',
  'update',
  'upsert',
  'createMany',
  'updateMany',
  'createManyAndReturn',
  'updateManyAndReturn',
]);
const NESTED_WRITES = new Set([
  'create',
  'update',
  'upsert',
  'connectOrCreate',
]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ['node_modules', 'dist', 'testing', 'migrations'].includes(
        entry.name,
      )
        ? []
        : sources(path);
    return /\.ts$/.test(entry.name) && !/\.(spec|d)\.ts$/.test(entry.name)
      ? [path]
      : [];
  });
}

const parse = (path: string, text = readFileSync(path, 'utf8')) =>
  ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

const nameOf = (name: ts.PropertyName): string | null =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : null;

/** The function `name` of this file, or of the file of this repository it is imported from. */
function functionNamed(
  name: string,
  file: ts.SourceFile,
): ts.FunctionLikeDeclaration | null {
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
      return statement;
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text.startsWith('.') &&
      statement.importClause?.namedBindings &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some(
        (e) => e.name.text === name && !e.propertyName,
      )
    )
      return functionNamed(
        name,
        parse(
          `${resolve(dirname(file.fileName), statement.moduleSpecifier.text)}.ts`,
        ),
      );
  }
  return null;
}

/** Why the data may carry the result, or null when it was read to the end and does not. */
function carries(node: ts.Expression, file: ts.SourceFile): string | null {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAwaitExpression(node)
  )
    return carries(node.expression, file);
  if (
    ts.isNumericLiteral(node) ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(node) && node.text === 'undefined')
  )
    return null;
  if (ts.isConditionalExpression(node))
    return carries(node.whenTrue, file) ?? carries(node.whenFalse, file);
  if (ts.isBinaryExpression(node)) {
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
      return carries(node.right, file);
    return carries(node.left, file) ?? carries(node.right, file);
  }
  if (ts.isObjectLiteralExpression(node)) {
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        const reason = carries(property.expression, file);
        if (reason) return reason;
        continue;
      }
      const name = property.name && nameOf(property.name);
      if (!name) return `computed key ${property.name?.getText()}`;
      if (COLUMNS.includes(name)) return `writes ${name}`;
    }
    return null;
  }
  if (ts.isCallExpression(node)) return callCarries(node, file);
  if (ts.isIdentifier(node)) return variableCarries(node, file);
  return `cannot read ${node.getText(file).slice(0, 60)}`;
}

function callCarries(
  node: ts.CallExpression,
  file: ts.SourceFile,
): string | null {
  const callee = node.expression;
  let target: ts.FunctionLikeDeclaration | null = null;
  if (ts.isIdentifier(callee)) {
    if (callee.text === SAFE_CALL) return null;
    target = functionNamed(callee.text, file);
  } else if (
    ts.isPropertyAccessExpression(callee) &&
    callee.expression.kind === ts.SyntaxKind.ThisKeyword
  ) {
    const visit = (n: ts.Node): void => {
      if (
        ts.isMethodDeclaration(n) &&
        n.body &&
        nameOf(n.name) === callee.name.text
      )
        target = n;
      else ts.forEachChild(n, visit);
    };
    visit(file);
  }
  const body = target?.body;
  if (!body) return `cannot read the call ${callee.getText(file)}(...)`;
  const home = body.getSourceFile();
  let reason: string | null = null;
  const visit = (n: ts.Node): void => {
    if (reason || (n !== body && ts.isFunctionLike(n))) return;
    if (ts.isReturnStatement(n) && n.expression)
      reason = carries(n.expression, home);
    else ts.forEachChild(n, visit);
  };
  visit(body);
  return reason;
}

function variableCarries(
  node: ts.Identifier,
  file: ts.SourceFile,
): string | null {
  // The nearest scope around the use that declares the name.
  let scope: ts.Node = node;
  let declared: ts.VariableDeclaration | undefined;
  while (scope.parent && !declared) {
    scope = scope.parent;
    if (
      ts.isFunctionLike(scope) &&
      scope.parameters.some((p) => p.name.getText(file) === node.text)
    )
      return `cannot read the parameter ${node.text}`;
    if (ts.isBlock(scope) || ts.isSourceFile(scope))
      for (const statement of scope.statements)
        if (ts.isVariableStatement(statement))
          declared ??= statement.declarationList.declarations.find(
            (d) => ts.isIdentifier(d.name) && d.name.text === node.text,
          );
  }
  if (!declared?.initializer) return `cannot read ${node.text}`;
  let reason = carries(declared.initializer, file);
  // What is put into it afterwards counts too: `data.x = …` by its name, anything else is not readable.
  const visit = (n: ts.Node): void => {
    if (reason) return;
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const left = n.left;
      if (ts.isIdentifier(left) && left.text === node.text)
        reason = carries(n.right, file);
      if (
        ts.isElementAccessExpression(left) &&
        left.expression.getText(file) === node.text
      )
        reason = `computed key ${left.getText(file)}`;
      if (
        ts.isPropertyAccessExpression(left) &&
        left.expression.getText(file) === node.text &&
        COLUMNS.includes(left.name.text)
      )
        reason = `writes ${left.name.text}`;
    }
    if (
      ts.isCallExpression(n) &&
      n.arguments.some((a) => ts.isIdentifier(a) && a.text === node.text)
    )
      reason = `${node.text} is handed to ${n.expression.getText(file)}`;
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(scope, visit);
  return reason;
}

interface Finding {
  file: string;
  line: number;
  why: string | null;
}

/** Every write of a petition in one file, with what is wrong with it. */
function petitionWrites(file: ts.SourceFile): Finding[] {
  const found: Finding[] = [];
  const add = (node: ts.Node, why: string | null) =>
    found.push({
      file: relative(BACKEND, file.fileName).replace(/\\/g, '/'),
      line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
      why,
    });
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      WRITES.has(node.expression.name.text) &&
      ts.isPropertyAccessExpression(node.expression.expression)
    ) {
      const model = node.expression.expression.name.text;
      if (model === 'petitionResultEntry') add(node, 'writes an entry');
      if (model === 'petition') {
        const [argument] = node.arguments;
        if (!argument || !ts.isObjectLiteralExpression(argument))
          add(node, 'cannot read the argument');
        else
          for (const property of argument.properties) {
            const name = property.name && nameOf(property.name);
            if (!name || !['data', 'create', 'update'].includes(name)) continue;
            add(
              property,
              ts.isPropertyAssignment(property)
                ? carries(property.initializer, file)
                : ts.isShorthandPropertyAssignment(property)
                  ? variableCarries(property.name, file)
                  : 'cannot read the data',
            );
          }
      }
    }
    // A petition written through the record it hangs off.
    if (
      ts.isPropertyAssignment(node) &&
      ['linkedPetition', 'petitions', 'petition'].includes(
        nameOf(node.name) ?? '',
      ) &&
      ts.isObjectLiteralExpression(node.initializer) &&
      node.initializer.properties.some((p) =>
        NESTED_WRITES.has((p.name && nameOf(p.name)) ?? ''),
      )
    )
      add(node, 'writes a petition through a relation');
    if (
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      /(UPDATE|INSERT\s+INTO)\s+"?petitions"?\b/i.test(node.getText(file)) &&
      COLUMNS.some((c) => node.getText(file).includes(c))
    )
      add(node, 'raw SQL on the columns');
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const wrongIn = (code: string) =>
  petitionWrites(parse(join(BACKEND, 'src/petitions/probe.ts'), code))
    .map((f) => f.why)
    .filter((why) => why !== null);

describe('the result of a petition has one writer', () => {
  const all = ['src', 'prisma', 'scripts'].flatMap((dir) =>
    sources(join(BACKEND, dir)).flatMap((path) => petitionWrites(parse(path))),
  );

  it('finds the writes of petitions there are', () => {
    expect(all.length).toBeGreaterThan(20);
    for (const file of [
      'src/petitions/petitions.service.ts',
      'src/cases/cases.service.ts',
      'src/legacy-migration/legacy-migration.service.ts',
      OWNER,
    ])
      expect(all.map((f) => f.file)).toContain(file);
  });

  it('no other file writes it, or hides from this gate what it writes', () => {
    expect(all.filter((f) => f.why && f.file !== OWNER)).toEqual([]);
  });

  it.each([
    ['by name', 'tx.petition.update({ data: { ketQuaXuLyKhac: "x" } })'],
    ['the time alone', 'tx.petition.update({ data: { ketQuaBaoCaoLuc: at } })'],
    [
      'conditionally',
      'tx.petition.update({ data: { ...(dto.x && { ketQuaXuLyKhac: dto.x }) } })',
    ],
    [
      'spread of a parameter',
      'function f(row: R) { return tx.petition.create({ data: { ...row } }); }',
    ],
    [
      'spread through variables',
      'async function f(row: R) { const a = { ...row }; const b = { ...a, stt: 1 }; await tx.petition.create({ data: b }); }',
    ],
    [
      'set later',
      'async function f() { const data: D = {}; data.ketQuaXuLyKhac = "x"; await tx.petition.update({ data }); }',
    ],
    [
      'set by a computed key',
      'async function f() { const data: D = {}; data[column] = 1; await tx.petition.update({ data }); }',
    ],
    [
      'from a local function',
      'function build(d: D) { return { ...d }; } tx.petition.create({ data: build(d) })',
    ],
    ['whole argument', 'tx.petition.update(args)'],
    [
      'through a relation',
      'tx.case.create({ data: { linkedPetition: { create: { stt } } } })',
    ],
    [
      'raw SQL',
      'tx.$executeRaw`UPDATE "petitions" SET "ketQuaXuLyKhac" = ${x}`',
    ],
    ['an entry', 'tx.petitionResultEntry.create({ data: { content } })'],
  ])('sees a write %s', (_how, code) => {
    expect(wrongIn(code)).toHaveLength(1);
  });

  it('accepts data that goes through withoutPetitionResult, and plain literals', () => {
    expect(
      wrongIn(
        'function f(row: R) { tx.petition.create({ data: { stt: 1, ...withoutPetitionResult(row) } }); tx.petition.update({ data: { deletedAt: null } }); }',
      ),
    ).toEqual([]);
  });
});
