import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { PETITION_SCOPE_SELECT } from './precise-scope';

/**
 * GATE: a petition loaded to be checked is loaded with ALL the columns its scope is measured on.
 *
 * The parameter types of the scope helpers already make the compiler refuse a petition that lacks a unit. What they
 * cannot see is a query whose result reaches a check through `any` or a cast: there a missing unit reads as "no unit"
 * and the petition is quietly refused, or quietly given to nobody. A `select` of a petition that takes the assigned
 * unit AND the person who entered it is such a query, so it must take the two other units as well: spread
 * `PETITION_SCOPE_SELECT` (`precise-scope.ts`), or name all four columns.
 */
const SRC = path.resolve(__dirname, '../..');
const COLUMNS = Object.keys(PETITION_SCOPE_SELECT);

const nameOf = (node: ts.ObjectLiteralElementLike): string =>
  node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
    ? node.name.text
    : '';

/** Whether a `select` literal belongs to a petition: the argument of `x.petition.find…()`, or `petition: { select }`. */
function selectsPetition(select: ts.PropertyAssignment): boolean {
  const owner = select.parent.parent;
  if (ts.isPropertyAssignment(owner)) return nameOf(owner) === 'petition';
  return (
    ts.isCallExpression(owner) &&
    ts.isPropertyAccessExpression(owner.expression) &&
    ts.isPropertyAccessExpression(owner.expression.expression) &&
    owner.expression.expression.name.text === 'petition'
  );
}

function shortSelects(
  file: string,
  text: string,
): { found: number; short: string[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const short: string[] = [];
  let found = 0;
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      nameOf(node) === 'select' &&
      selectsPetition(node)
    ) {
      found += 1;
      const list: ts.ObjectLiteralElementLike[] = ts.isObjectLiteralExpression(
        node.initializer,
      )
        ? [...node.initializer.properties]
        : [];
      const names = new Set(list.map(nameOf));
      const spread = list.some(
        (p) =>
          ts.isSpreadAssignment(p) &&
          p.expression.getText(source) === 'PETITION_SCOPE_SELECT',
      );
      if (
        !spread &&
        names.has('assignedTeamId') &&
        names.has('enteredById') &&
        !COLUMNS.every((column) => names.has(column))
      )
        short.push(
          `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`,
        );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { found, short };
}

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [full]
      : [];
  });
}

describe('GATE: a petition is checked on all of its units', () => {
  it('no query of a petition takes the assigned unit and the person who entered it without the two other units', () => {
    const results = sources(SRC).map((file) =>
      shortSelects(
        path.relative(SRC, file).replace(/\\/g, '/'),
        fs.readFileSync(file, 'utf8'),
      ),
    );
    // A scan that found no petition query would be green for the wrong reason.
    expect(results.reduce((n, r) => n + r.found, 0)).toBeGreaterThan(15);
    expect(results.flatMap((r) => r.short)).toEqual([]);
  });

  it('negative control: the scan sees both shapes of query, and accepts the constant and the four columns', () => {
    const scan = (body: string) => shortSelects('x.ts', body).short.length;
    const pair = 'assignedTeamId: true, enteredById: true';
    expect(scan(`db.petition.findFirst({ where, select: { ${pair} } })`)).toBe(
      1,
    );
    expect(
      scan(
        `db.document.findMany({ include: { petition: { select: { ${pair} } } } })`,
      ),
    ).toBe(1);
    expect(
      scan('db.petition.findFirst({ select: { ...PETITION_SCOPE_SELECT } })'),
    ).toBe(0);
    expect(
      scan(
        `db.petition.findFirst({ select: { ${pair}, processingTeamId: true, createdTeamId: true } })`,
      ),
    ).toBe(0);
    // Another table with the same two columns is not a petition.
    expect(scan(`db.wardAssignment.findUnique({ select: { ${pair} } })`)).toBe(
      0,
    );
  });
});
