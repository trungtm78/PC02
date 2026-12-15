import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import type { ArgumentsHost } from '@nestjs/common';
import { GlobalExceptionFilter } from '../common/filters/http-exception.filter';
import { STAY_ERROR, STAY_ERROR_STATUS } from './stay-register.codes';
import { StayRuleError } from './stay-errors';

/** What the client receives for an exception, through the real global filter (the HTTP boundary). */
function sent(exception: unknown): {
  status: number;
  body: Record<string, unknown>;
} {
  let status = 0;
  let body: Record<string, unknown> = {};
  const response = {
    status: (code: number) => {
      status = code;
      return {
        json: (sentBody: Record<string, unknown>) => {
          body = sentBody;
        },
      };
    },
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ url: '/api/v1/stay-register/entries' }),
    }),
  } as unknown as ArgumentsHost;
  new GlobalExceptionFilter().catch(exception, host);
  return { status, body };
}

describe('the table of error codes of the stay registers', () => {
  const codes = Object.values(STAY_ERROR);

  it('holds no code twice and every code is in the STAY_ namespace the screen translates', () => {
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^STAY_[A-Z0-9_]+$/);
  });

  it('maps every code to an HTTP status: 400 refused input, 403 refused person, 404 missing record, 409 refused state', () => {
    expect(Object.keys(STAY_ERROR_STATUS).sort()).toEqual([...codes].sort());
    for (const code of codes)
      expect([400, 403, 404, 409]).toContain(STAY_ERROR_STATUS[code]);
    expect(STAY_ERROR_STATUS[STAY_ERROR.RECORD_NOT_FOUND]).toBe(404);
    expect(STAY_ERROR_STATUS[STAY_ERROR.RESTORE_LIMITATION_UNREADABLE]).toBe(
      403,
    );
  });
});

describe('a broken rule of the stay registers at the HTTP boundary', () => {
  it('carries the code and, field by field, what it concerns', () => {
    const { status, body } = sent(
      new StayRuleError(
        STAY_ERROR.REQUIRED_FIELD_MISSING,
        { field: 'content' },
        { field: 'decisionDate' },
      ),
    );
    expect(status).toBe(400);
    expect(JSON.stringify(body)).toContain(STAY_ERROR.REQUIRED_FIELD_MISSING);
    expect(body).toMatchObject({
      error: { details: [{ field: 'content' }, { field: 'decisionDate' }] },
    });
  });

  it('a refused state is a conflict, not a bad request', () => {
    const { status } = sent(
      new StayRuleError(STAY_ERROR.TRANSITION_NOT_ALLOWED, {
        status: 'RESTORED',
      }),
    );
    expect(status).toBe(409);
  });

  it('keeps the code on the exception for the callers that branch on it', () => {
    const error = new StayRuleError(STAY_ERROR.DATE_INVALID, {
      field: 'receivedOn',
    });
    expect(error.code).toBe(STAY_ERROR.DATE_INVALID);
    expect(error.message).toBe(STAY_ERROR.DATE_INVALID);
    expect(error.getResponse()).toEqual({
      code: STAY_ERROR.DATE_INVALID,
      details: [{ field: 'receivedOn' }],
    });
  });

  it('a code without details has an empty list, never a missing one', () => {
    expect(new StayRuleError(STAY_ERROR.NOT_ARCHIVED).getResponse()).toEqual({
      code: STAY_ERROR.NOT_ARCHIVED,
      details: [],
    });
  });
});

// ── GATE: every code has exactly one throw site ─────────────────────────────────────────────────────────────────

/**
 * A "throw site" is `new StayRuleError(STAY_ERROR.KEY, …)`. One code, one place: the screen shows one sentence per
 * code, so two places raising it would let the two drift apart in what they check. The gate reads the code the way the
 * compiler does (an alias of the import, a destructured table, an element access, the table handed on or re-exported
 * all count as offences), and it does not pass when it finds nothing.
 *
 * A code nobody throws is dead weight the screen would still have to translate, so zero sites is an offence too: a later
 * task adds its codes to the table together with the one place that raises each.
 *
 * What cannot hide: every `new StayRuleError(...)` must be given `STAY_ERROR.<KEY>` as its first argument, so a string
 * literal ('STAY_NOT_ARCHIVED') or a variable (both type-check, the code type being a literal union) is an offence, and
 * so is using the class other than by `new` (a subclass, a reference handed on).
 *
 * SCOPE: this gate reads `backend/src/stay-register/**` only. A later task that throws `StayRuleError` from another
 * folder must either put that code under `stay-register` or extend this gate to its folder in the same change.
 */
const SELF_DIR = __dirname;
const CODES_FILE = path.join(SELF_DIR, 'stay-register.codes.ts');

interface Scan {
  /** Code values found at throw sites, one entry per site. */
  sites: string[];
  offences: string[];
}

export function scanSource(fileName: string, text: string): Scan {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const scan: Scan = { sites: [], offences: [] };
  const lineOf = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  /** Local names bound to the table and to the error class. */
  const tableNames = new Set<string>();
  const errorNames = new Set<string>();

  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    )
      continue;
    const from = statement.moduleSpecifier.text;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings) continue;
    if (
      ts.isNamespaceImport(bindings) &&
      (from.endsWith('stay-register.codes') || from.endsWith('stay-errors'))
    ) {
      scan.offences.push(
        `line ${lineOf(statement)}: a namespace import hides which code is thrown where`,
      );
      continue;
    }
    if (!ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const original = (element.propertyName ?? element.name).text;
      if (from.endsWith('stay-register.codes') && original === 'STAY_ERROR')
        tableNames.add(element.name.text);
      if (from.endsWith('stay-errors') && original === 'StayRuleError')
        errorNames.add(element.name.text);
    }
  }
  if (tableNames.size === 0 && errorNames.size === 0) return scan;

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      errorNames.has(node.expression.text)
    ) {
      const first = node.arguments?.[0];
      const named =
        first !== undefined &&
        ts.isPropertyAccessExpression(first) &&
        ts.isIdentifier(first.expression) &&
        tableNames.has(first.expression.text);
      if (!named)
        scan.offences.push(
          `line ${lineOf(node)}: new StayRuleError(...) must be given STAY_ERROR.<KEY> as its first argument`,
        );
    }
    if (ts.isIdentifier(node) && errorNames.has(node.text)) {
      const parent = node.parent;
      if (!(ts.isNewExpression(parent) && parent.expression === node))
        scan.offences.push(
          `line ${lineOf(node)}: StayRuleError is used other than by new`,
        );
    }
    if (ts.isIdentifier(node) && tableNames.has(node.text)) {
      const access = node.parent;
      const isKeyAccess =
        ts.isPropertyAccessExpression(access) && access.expression === node;
      const isOtherName =
        (ts.isPropertyAccessExpression(access) && access.name === node) ||
        (ts.isPropertyAssignment(access) && access.name === node) ||
        (ts.isMethodDeclaration(access) && access.name === node);
      if (isOtherName) {
        // `x.STAY_ERROR`: a property that merely has the same name
      } else if (isKeyAccess) {
        const call = access.parent;
        const throws =
          ts.isNewExpression(call) &&
          call.arguments?.[0] === access &&
          ts.isIdentifier(call.expression) &&
          errorNames.has(call.expression.text);
        if (throws) scan.sites.push(access.name.text);
        else
          scan.offences.push(
            `line ${lineOf(node)}: STAY_ERROR.${access.name.text} is used other than as the first argument of new StayRuleError(...)`,
          );
      } else {
        scan.offences.push(
          `line ${lineOf(node)}: the table of codes is used other than by naming a key`,
        );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return scan;
}

function productionFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return productionFiles(full);
    if (
      !entry.name.endsWith('.ts') ||
      entry.name.endsWith('.spec.ts') ||
      entry.name.endsWith('.d.ts')
    )
      return [];
    return full === CODES_FILE ? [] : [full];
  });
}

describe('GATE: every error code of the stay registers has exactly one throw site', () => {
  const header = [
    `import { STAY_ERROR } from './stay-register.codes';`,
    `import { StayRuleError } from './stay-errors';`,
  ].join('\n');

  it('the production code of the module raises each code in exactly one place', () => {
    const files = productionFiles(SELF_DIR);
    expect(files.length).toBeGreaterThan(1);
    const sites: string[] = [];
    const offences: string[] = [];
    for (const file of files) {
      const found = scanSource(file, fs.readFileSync(file, 'utf8'));
      sites.push(...found.sites);
      offences.push(
        ...found.offences.map((o) => `${path.basename(file)} ${o}`),
      );
    }
    expect(offences).toEqual([]);
    const perCode = new Map<string, number>();
    for (const key of sites) perCode.set(key, (perCode.get(key) ?? 0) + 1);
    const wrong = Object.keys(STAY_ERROR)
      .map((key) => ({ key, sites: perCode.get(key) ?? 0 }))
      .filter((c) => c.sites !== 1);
    expect(wrong).toEqual([]);
    // Nothing thrown that the table does not have.
    expect([...perCode.keys()].filter((key) => !(key in STAY_ERROR))).toEqual(
      [],
    );
  });

  it('seeded fault: a second place raising the same code is counted twice', () => {
    const text = `${header}\nexport function a() { throw new StayRuleError(STAY_ERROR.NOT_ARCHIVED); }\nexport function b() { throw new StayRuleError(STAY_ERROR.NOT_ARCHIVED, { x: 1 }); }`;
    const { sites, offences } = scanSource('x.ts', text);
    expect(offences).toEqual([]);
    expect(sites.filter((s) => s === 'NOT_ARCHIVED')).toHaveLength(2);
  });

  it('seeded fault: a code used other than at a throw site is an offence', () => {
    const text = `${header}\nexport const where = STAY_ERROR.NOT_ARCHIVED;\nexport const e2 = new Error(STAY_ERROR.ALREADY_ARCHIVED);`;
    const { sites, offences } = scanSource('x.ts', text);
    expect(sites).toEqual([]);
    expect(offences).toHaveLength(2);
  });

  it('seeded fault: the table handed on, destructured, re-read by key or re-exported is an offence', () => {
    for (const body of [
      'export const table = STAY_ERROR;',
      'export const { NOT_ARCHIVED } = STAY_ERROR;',
      `export const code = STAY_ERROR['NOT_ARCHIVED'];`,
      'export { STAY_ERROR };',
      'export function pass(f: (t: unknown) => void) { f(STAY_ERROR); }',
    ]) {
      expect(scanSource('x.ts', `${header}\n${body}`).offences).toHaveLength(1);
    }
  });

  it('seeded fault: a string literal for the code is an offence (it type-checks, so only the gate can stop it)', () => {
    const text = `${header}\nexport function a() { throw new StayRuleError('STAY_NOT_ARCHIVED'); }`;
    const { sites, offences } = scanSource('x.ts', text);
    expect(sites).toEqual([]);
    expect(offences).toHaveLength(1);
  });

  it('seeded fault: a variable for the code, a spread, or no argument is an offence', () => {
    for (const body of [
      `export function a(code: 'STAY_NOT_ARCHIVED') { throw new StayRuleError(code); }`,
      `export const c = 'STAY_NOT_ARCHIVED' as const;\nexport function a() { throw new StayRuleError(c); }`,
      `export function a(...args: [never]) { throw new StayRuleError(...args); }`,
      `export function a() { throw new StayRuleError(); }`,
      `export function a() { throw new StayRuleError(other.NOT_ARCHIVED); }`,
    ]) {
      const { sites, offences } = scanSource('x.ts', `${header}\n${body}`);
      expect(sites).toEqual([]);
      expect(offences.length).toBeGreaterThan(0);
    }
  });

  it('seeded fault: a file that imports only the error class cannot throw without naming the table', () => {
    const text = `import { StayRuleError } from './stay-errors';\nexport function a() { throw new StayRuleError('STAY_X' as never); }`;
    expect(scanSource('x.ts', text).offences).toHaveLength(1);
  });

  it('seeded fault: the error class used other than by new (subclassed, handed on) is an offence', () => {
    for (const body of [
      'export class Mine extends StayRuleError {}',
      'export const make = StayRuleError;',
    ]) {
      expect(
        scanSource('x.ts', `${header}\n${body}`).offences.length,
      ).toBeGreaterThan(0);
    }
  });

  it('seeded fault: a namespace import cannot hide a throw site', () => {
    const text = `import * as codes from './stay-register.codes';\nexport const x = codes.STAY_ERROR.NOT_ARCHIVED;`;
    expect(scanSource('x.ts', text).offences).toHaveLength(1);
  });

  it('an alias of the imports is followed; an unrelated property named like the table is not mistaken for it', () => {
    const text = `import { STAY_ERROR as E } from './stay-register.codes';\nimport { StayRuleError as R } from './stay-errors';\nexport function a() { throw new R(E.NOT_ARCHIVED); }\nexport const o = { E: 1 }; export const p = o.E;`;
    const { sites, offences } = scanSource('x.ts', text);
    expect(offences).toEqual([]);
    expect(sites).toEqual(['NOT_ARCHIVED']);
  });

  it('a file that does not import the table has nothing to report', () => {
    expect(scanSource('x.ts', 'export const a = 1;')).toEqual({
      sites: [],
      offences: [],
    });
  });
});
