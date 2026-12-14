import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';
import { IncidentStatus } from '@prisma/client';
import { machMocGiaiQuyet } from '../common/trang-thai/trang-thai-ket-thuc';
import { PHASE_STATUSES } from '../incidents/incidents.constants';
import {
  CASE_DOOR_CALLERS,
  NEW_RECORD_CALLERS,
  CASE_REGISTER_COLUMNS,
  CASE_WRITERS,
  GATE_STAGES,
  INCIDENT_REGISTER_COLUMNS,
  INCIDENT_WRITERS,
  STAY_DOOR_FILE,
  SUSPENSION_EXCEPTIONS,
  type GateStage,
  type StatusWriterEntry,
  type WriteCounts,
} from './stay-status-writers.allowlist';
import {
  caseDiscontinuationColumns,
  caseSuspensionColumns,
  incidentSuspensionColumns,
} from './stay-record-columns';

/**
 * GATE: one door into and out of Tạm đình chỉ (SPEC BR-03, BR-40, BR-41, AC-116).
 *
 * The register and the record stay in step only if nothing but the register's door writes a record into or out of the
 * suspension phase, or writes the columns the register keeps on it (K-02, BR-21). A new path that writes `status`
 * straight would leave a suspended incident without its entry, with no error anywhere. So this gate reads every `.ts`
 * file under `backend/src` (outside `*.spec.ts`) with the TypeScript compiler, finds every write of an incident's
 * `status` or register columns, and compares them, by file, function and count, with `stay-status-writers.allowlist.ts`.
 *
 * Red when: a write site is not on the list, or a listed count differs (one more, one fewer); a listed function no
 * longer writes (a stale entry); a site that may write a status of the suspension phase, a register column or data the
 * gate cannot read sits on an entry marked `none`; an entry marked `door` is outside the door's file; the legacy status
 * door no longer calls the door's commands; and when the scan finds no writer at all (a gate that sees nothing proves
 * nothing). Each of these is shown red on a seeded fault below.
 *
 * What a write site is (parsed, so comments and strings never count; Task 108's method, without the type checker, which
 * would cost ~20 s and ~1.7 GB on every run):
 * - a call `X.create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert(...)` whose receiver
 *   is the model's delegate: `….incident`, `…['incident']`, or a variable holding one;
 * - its `data` (an upsert: `create` and `update`) is followed: object literals, spreads, `cond && {...}`, ternaries,
 *   `.map(x => ({...}))`, `Object.assign`, a call that takes object literals (they are passed through), a variable of
 *   the same function (its initializer, `v.key = …`, `v[key] = …`, `Object.assign(v, …)`, re-assignments);
 * - a value the gate cannot read whole (a parameter, a property of another object, a dynamic key, a call without
 *   object literals) makes the site `opaque`: it may write anything, so it needs a listed reason;
 * - a nested relation write (`incident: { update: … }`) is opaque too;
 * - raw SQL that updates or inserts rows of the table (`UPDATE "incidents"`, `INSERT INTO incidents`) counts as a write.
 * A `status` value is read when it is a string literal, `Enum.MEMBER`, or a ternary of those; anything else may be any
 * status, so it counts as one of the suspension phase.
 */

const SRC = path.resolve(__dirname, '..');

const WRITE_METHODS = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
]);
const NESTED_WRITE_KEYS = new Set([
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'connectOrCreate',
]);

/** Tạm đình chỉ, Phục hồi nguồn tin and the two expiry statuses: the phase the register owns (one list, the source's). */
const SUSPENSION_PHASE: ReadonlySet<string> = new Set(
  PHASE_STATUSES['tam-dinh-chi'],
);

/** One write site found in the code. */
export interface WriteSite {
  file: string;
  fn: string;
  line: number;
  /** The `status` values written: `null` when the site has no `status` key; `'unknown'` when not all are literals. */
  status: readonly string[] | 'unknown' | null;
  /** The register columns written. */
  columns: readonly string[];
  /** Why the data is not read whole (empty when it is). */
  opaque: readonly string[];
  rawSql: boolean;
}

interface Shape {
  /** Every key written, with the expressions of its values. */
  keys: Map<string, ts.Expression[]>;
  opaque: string[];
}

const emptyShape = (): Shape => ({ keys: new Map(), opaque: [] });

function merge(into: Shape, from: Shape): Shape {
  for (const [key, values] of from.keys) {
    into.keys.set(key, [...(into.keys.get(key) ?? []), ...values]);
  }
  into.opaque.push(...from.opaque);
  return into;
}

function unwrap(expr: ts.Expression): ts.Expression {
  let current = expr;
  for (;;) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isTypeAssertionExpression(current)
    ) {
      current = current.expression;
    } else {
      return current;
    }
  }
}

function propertyName(name: ts.PropertyName): string | null {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.text;
  }
  if (ts.isComputedPropertyName(name)) {
    const inner = unwrap(name.expression);
    if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner))
      return inner.text;
  }
  return null;
}

/** The function the node sits in, named as the allow-list names it. Anonymous callbacks are looked through. */
function enclosingFunction(node: ts.Node): string {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (
      (ts.isMethodDeclaration(at) ||
        ts.isGetAccessorDeclaration(at) ||
        ts.isConstructorDeclaration(at)) &&
      ts.isClassLike(at.parent)
    ) {
      const className = at.parent.name?.text ?? '<class>';
      const name = ts.isConstructorDeclaration(at)
        ? 'constructor'
        : (propertyName(at.name) ?? '<computed>');
      return `${className}.${name}`;
    }
    if (ts.isFunctionDeclaration(at) && at.name) return at.name.text;
    if (
      (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) &&
      ts.isVariableDeclaration(at.parent) &&
      ts.isIdentifier(at.parent.name)
    ) {
      return at.parent.name.text;
    }
    // A constant of the module (an SQL text kept in a `const`): named by the constant.
    if (
      ts.isVariableDeclaration(at) &&
      ts.isIdentifier(at.name) &&
      ts.isSourceFile(at.parent.parent.parent)
    ) {
      return at.name.text;
    }
  }
  return '<module>';
}

/**
 * Helpers whose returned object the gate knows (a call of an unknown function is unread data). Each is checked by a
 * test below against the real helper, so the knowledge cannot go stale.
 */
const KNOWN_RETURNS: Readonly<Record<string, readonly string[]>> = {
  /** The resolution date, closed or reopened with the status (`common/trang-thai/trang-thai-ket-thuc.ts`). */
  machMocGiaiQuyet: ['ngayGiaiQuyet'],
  /** The legacy columns of the cells of an entry (`stay-register/stay-record-columns.ts`). */
  incidentSuspensionColumns: [
    'soQuyetDinhTamDinhChiVV',
    'ngayTamDinhChiVV',
    'lyDoTamDinhChiVuViec',
    'canCuTamDinhChi',
  ],
  caseSuspensionColumns: [
    'soQuyetDinhTamDinhChi',
    'ngayTamDinhChi',
    'lyDoTamDinhChiVuAn',
    'canCuTamDinhChiVuAn',
  ],
  caseDiscontinuationColumns: ['soQDDinhChiVuAn', 'ngayDinhChiVuAn'],
};

/** The body a variable is looked up in: the nearest function, else the file. */
function scopeOf(node: ts.Node): ts.Node {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isFunctionLike(at) && !ts.isArrowFunction(at)) return at;
    if (ts.isArrowFunction(at) && ts.isBlock(at.body)) return at;
    if (ts.isSourceFile(at)) return at;
  }
  return node.getSourceFile();
}

function forEachDescendant(root: ts.Node, visit: (node: ts.Node) => void) {
  const walk = (node: ts.Node) => {
    visit(node);
    ts.forEachChild(node, walk);
  };
  ts.forEachChild(root, walk);
}

class FileScanner {
  readonly sites: WriteSite[] = [];

  constructor(
    private readonly file: string,
    private readonly source: ts.SourceFile,
    private readonly stage: GateStage,
    private readonly columns: ReadonlySet<string>,
  ) {}

  scan(): WriteSite[] {
    forEachDescendant(this.source, (node) => {
      if (ts.isCallExpression(node)) this.visitCall(node);
      if (ts.isPropertyAssignment(node)) this.visitNestedWrite(node);
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node)
      ) {
        this.visitSql(node);
      }
    });
    return this.sites;
  }

  private visitCall(call: ts.CallExpression) {
    const callee = unwrap(call.expression);
    if (
      !ts.isPropertyAccessExpression(callee) ||
      !WRITE_METHODS.has(callee.name.text)
    ) {
      return;
    }
    if (this.isDynamicDelegate(callee.expression)) {
      this.record(call, {
        keys: new Map(),
        opaque: [`dynamic delegate ${callee.expression.getText(this.source)}`],
      });
      return;
    }
    if (!this.isDelegate(callee.expression, new Set())) return;
    const shape = this.argumentsShape(call, callee.name.text);
    this.record(call, shape);
  }

  /** `incident: { update: … }` inside the data of another model: a write of the model nobody can read here. */
  private visitNestedWrite(node: ts.PropertyAssignment) {
    if (propertyName(node.name) !== this.stage.delegate) return;
    const value = unwrap(node.initializer);
    if (!ts.isObjectLiteralExpression(value)) return;
    const writes = value.properties.some((p) => {
      const key = p.name ? propertyName(p.name) : null;
      return key !== null && NESTED_WRITE_KEYS.has(key);
    });
    if (!writes) return;
    this.record(node, {
      keys: new Map(),
      opaque: [`nested relation write of ${this.stage.delegate}`],
    });
  }

  private visitSql(node: ts.Node) {
    const text = node.getText(this.source);
    const table = this.stage.table;
    const pattern = new RegExp(
      `\\b(UPDATE|INSERT\\s+INTO)\\s+(public\\.)?"?${table}"?(\\s|\\(|$)`,
      'i',
    );
    if (!pattern.test(text)) return;
    // The text of a template inside a raw call is found once, by the literal: not again by the call.
    this.sites.push({
      file: this.file,
      fn: enclosingFunction(node),
      line: this.line(node),
      status: null,
      columns: [],
      opaque: [],
      rawSql: true,
    });
  }

  private line(node: ts.Node): number {
    return (
      this.source.getLineAndCharacterOfPosition(node.getStart(this.source))
        .line + 1
    );
  }

  private record(node: ts.Node, shape: Shape) {
    const statusExprs = shape.keys.get('status');
    let status: WriteSite['status'] = null;
    if (statusExprs) {
      const values = statusExprs.map((expr) => literalValues(expr));
      status = values.some((v) => v === 'unknown')
        ? 'unknown'
        : [...new Set(values.flat())].sort();
    }
    const columns = [...shape.keys.keys()]
      .filter((key) => this.columns.has(key))
      .sort();
    if (status === null && columns.length === 0 && shape.opaque.length === 0)
      return;
    this.sites.push({
      file: this.file,
      fn: enclosingFunction(node),
      line: this.line(node),
      status,
      columns,
      opaque: [...new Set(shape.opaque)],
      rawSql: false,
    });
  }

  /** The model's delegate: `….incident`, `…['incident']`, or a variable holding one (any scope of the file). */
  private isDelegate(expr: ts.Expression, seen: Set<string>): boolean {
    const target = unwrap(expr);
    if (ts.isPropertyAccessExpression(target))
      return target.name.text === this.stage.delegate;
    if (ts.isElementAccessExpression(target)) {
      const arg = unwrap(target.argumentExpression);
      return (
        (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) &&
        arg.text === this.stage.delegate
      );
    }
    if (ts.isIdentifier(target) && !seen.has(target.text)) {
      seen.add(target.text);
      const delegateType = `${this.stage.delegate === 'incident' ? 'Incident' : 'Case'}Delegate`;
      let found = false;
      forEachDescendant(this.source, (node) => {
        if (found) return;
        // `const incidents = tx.incident`
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === target.text &&
          node.initializer
        ) {
          found = this.isDelegate(node.initializer, seen);
        }
        // `const { incident } = tx`, `const { incident: rows } = tx`, `({ incident }) => …`
        if (
          ts.isBindingElement(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === target.text
        ) {
          const property = node.propertyName ?? node.name;
          found =
            ts.isIdentifier(property) && property.text === this.stage.delegate;
        }
        // A delegate handed over as a parameter: named after the model, or typed as its delegate.
        if (
          ts.isParameter(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === target.text
        ) {
          found =
            node.name.text === this.stage.delegate ||
            (node.type?.getText(this.source).includes(delegateType) ?? false);
        }
      });
      return found;
    }
    return false;
  }

  /** `tx[model].update(…)`: a delegate picked at run time may be this model's. */
  private isDynamicDelegate(expr: ts.Expression): boolean {
    const target = unwrap(expr);
    if (!ts.isElementAccessExpression(target)) return false;
    const arg = unwrap(target.argumentExpression);
    return !(
      ts.isStringLiteral(arg) ||
      ts.isNoSubstitutionTemplateLiteral(arg) ||
      ts.isNumericLiteral(arg)
    );
  }

  private argumentsShape(call: ts.CallExpression, method: string): Shape {
    const [first] = call.arguments;
    if (!first) return { keys: new Map(), opaque: ['no arguments'] };
    const args = this.resolveObject(first, new Set());
    if (!args) {
      return {
        keys: new Map(),
        opaque: [`arguments ${first.getText(this.source)}`],
      };
    }
    const shape = emptyShape();
    const wanted = method === 'upsert' ? ['create', 'update'] : ['data'];
    for (const prop of args.properties) {
      if (ts.isSpreadAssignment(prop)) {
        shape.opaque.push(`spread arguments ${prop.getText(this.source)}`);
        continue;
      }
      const key = prop.name ? propertyName(prop.name) : null;
      if (key === null || !wanted.includes(key)) continue;
      const value = ts.isPropertyAssignment(prop)
        ? prop.initializer
        : ts.isShorthandPropertyAssignment(prop)
          ? prop.name
          : null;
      if (value) merge(shape, this.data(value, 0, new Set()));
    }
    return shape;
  }

  /** The object literal an argument is, directly or through a variable of the same scope. */
  private resolveObject(
    expr: ts.Expression,
    seen: Set<ts.Node>,
  ): ts.ObjectLiteralExpression | null {
    const target = unwrap(expr);
    if (ts.isObjectLiteralExpression(target)) return target;
    if (ts.isIdentifier(target)) {
      const declaration = this.declarationOf(target);
      if (
        declaration?.initializer &&
        !seen.has(declaration) &&
        ts.isVariableDeclaration(declaration)
      ) {
        seen.add(declaration);
        return this.resolveObject(declaration.initializer, seen);
      }
    }
    return null;
  }

  /** The declaration of an identifier in its scope or an enclosing one (variable or parameter). */
  private declarationOf(
    id: ts.Identifier,
  ): ts.VariableDeclaration | ts.ParameterDeclaration | null {
    for (let scope: ts.Node = scopeOf(id); ; scope = scopeOf(scope)) {
      let found: ts.VariableDeclaration | ts.ParameterDeclaration | null = null;
      if (ts.isFunctionLike(scope)) {
        for (const parameter of scope.parameters) {
          if (
            ts.isIdentifier(parameter.name) &&
            parameter.name.text === id.text
          )
            found = parameter;
        }
      }
      if (!found) {
        forEachDescendant(scope, (node) => {
          if (
            !found &&
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.name.text === id.text &&
            node.pos <= id.pos
          ) {
            found = node;
          }
        });
      }
      if (found) return found;
      if (ts.isSourceFile(scope)) return null;
    }
  }

  /** What `expr`, used as the data of a write, writes. */
  private data(expr: ts.Expression, depth: number, seen: Set<ts.Node>): Shape {
    const target = unwrap(expr);
    if (depth > 12) return { keys: new Map(), opaque: ['too deep'] };
    const next = depth + 1;
    if (ts.isObjectLiteralExpression(target))
      return this.objectLiteral(target, next, seen);
    if (ts.isConditionalExpression(target)) {
      return merge(
        this.data(target.whenTrue, next, seen),
        this.data(target.whenFalse, next, seen),
      );
    }
    if (ts.isBinaryExpression(target)) {
      const op = target.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken)
        return this.data(target.right, next, seen);
      if (
        op === ts.SyntaxKind.BarBarToken ||
        op === ts.SyntaxKind.QuestionQuestionToken
      ) {
        return merge(
          this.data(target.left, next, seen),
          this.data(target.right, next, seen),
        );
      }
    }
    if (ts.isArrayLiteralExpression(target)) {
      const shape = emptyShape();
      for (const element of target.elements) {
        merge(
          shape,
          this.data(
            ts.isSpreadElement(element) ? element.expression : element,
            next,
            seen,
          ),
        );
      }
      return shape;
    }
    if (ts.isCallExpression(target)) return this.callData(target, next, seen);
    if (ts.isIdentifier(target)) return this.variableData(target, next, seen);
    // A property of another object, an element, ...: the gate cannot say what is in it.
    return {
      keys: new Map(),
      opaque: [`value ${target.getText(this.source)}`],
    };
  }

  private objectLiteral(
    object: ts.ObjectLiteralExpression,
    depth: number,
    seen: Set<ts.Node>,
  ): Shape {
    const shape = emptyShape();
    for (const prop of object.properties) {
      if (ts.isSpreadAssignment(prop)) {
        merge(shape, this.data(prop.expression, depth, seen));
        continue;
      }
      if (ts.isPropertyAssignment(prop)) {
        const key = propertyName(prop.name);
        if (key === null) {
          shape.opaque.push(`dynamic key ${prop.name.getText(this.source)}`);
        } else {
          shape.keys.set(key, [
            ...(shape.keys.get(key) ?? []),
            prop.initializer,
          ]);
        }
        continue;
      }
      if (ts.isShorthandPropertyAssignment(prop)) {
        shape.keys.set(prop.name.text, [
          ...(shape.keys.get(prop.name.text) ?? []),
          prop.name,
        ]);
      }
    }
    return shape;
  }

  private callData(
    call: ts.CallExpression,
    depth: number,
    seen: Set<ts.Node>,
  ): Shape {
    const callee = unwrap(call.expression);
    // `rows.map((row) => ({ ... }))`: what the callback returns.
    if (
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === 'map' &&
      call.arguments[0] &&
      (ts.isArrowFunction(call.arguments[0]) ||
        ts.isFunctionExpression(call.arguments[0]))
    ) {
      return this.returned(call.arguments[0], depth, seen);
    }
    if (ts.isIdentifier(callee) && callee.text in KNOWN_RETURNS) {
      return {
        keys: new Map(KNOWN_RETURNS[callee.text].map((key) => [key, [call]])),
        opaque: [],
      };
    }
    // A call that takes object literals passes them through (`context.prepare({ ... })`, `Object.assign({}, a, b)`).
    const shape = emptyShape();
    let literals = 0;
    for (const arg of call.arguments) {
      const inner = unwrap(arg);
      if (
        ts.isObjectLiteralExpression(inner) ||
        (ts.isPropertyAccessExpression(callee) &&
          callee.name.text === 'assign' &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === 'Object')
      ) {
        literals += 1;
        merge(shape, this.data(inner, depth, seen));
      }
    }
    if (literals === 0)
      shape.opaque.push(`call ${callee.getText(this.source)}(…)`);
    return shape;
  }

  private returned(
    fn: ts.ArrowFunction | ts.FunctionExpression,
    depth: number,
    seen: Set<ts.Node>,
  ): Shape {
    if (!ts.isBlock(fn.body)) return this.data(fn.body, depth, seen);
    const shape = emptyShape();
    forEachDescendant(fn.body, (node) => {
      if (ts.isReturnStatement(node) && node.expression)
        merge(shape, this.data(node.expression, depth, seen));
    });
    return shape;
  }

  /** A variable used as data: its initializer and every later `v.key = …`, `v[key] = …`, `Object.assign(v, …)`, `v = …`. */
  private variableData(
    id: ts.Identifier,
    depth: number,
    seen: Set<ts.Node>,
  ): Shape {
    if (id.text === 'undefined') return emptyShape();
    const declaration = this.declarationOf(id);
    if (!declaration) {
      return { keys: new Map(), opaque: [`unknown variable ${id.text}`] };
    }
    if (ts.isParameter(declaration)) {
      return { keys: new Map(), opaque: [`parameter ${id.text}`] };
    }
    if (seen.has(declaration)) return emptyShape();
    seen.add(declaration);
    const shape = declaration.initializer
      ? this.data(declaration.initializer, depth, seen)
      : emptyShape();
    const scope = scopeOf(declaration);
    forEachDescendant(scope, (node) => {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ) {
        const left = unwrap(node.left);
        if (ts.isIdentifier(left) && left.text === id.text) {
          merge(shape, this.data(node.right, depth, seen));
        } else if (
          ts.isPropertyAccessExpression(left) &&
          ts.isIdentifier(unwrap(left.expression)) &&
          (unwrap(left.expression) as ts.Identifier).text === id.text
        ) {
          shape.keys.set(left.name.text, [
            ...(shape.keys.get(left.name.text) ?? []),
            node.right,
          ]);
        } else if (
          ts.isElementAccessExpression(left) &&
          ts.isIdentifier(unwrap(left.expression)) &&
          (unwrap(left.expression) as ts.Identifier).text === id.text
        ) {
          const key = unwrap(left.argumentExpression);
          if (
            ts.isStringLiteral(key) ||
            ts.isNoSubstitutionTemplateLiteral(key)
          ) {
            shape.keys.set(key.text, [
              ...(shape.keys.get(key.text) ?? []),
              node.right,
            ]);
          } else {
            shape.opaque.push(`dynamic key ${left.getText(this.source)}`);
          }
        }
      }
      if (ts.isCallExpression(node)) {
        const callee = unwrap(node.expression);
        const [first, ...rest] = node.arguments;
        if (
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === 'assign' &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === 'Object' &&
          first &&
          ts.isIdentifier(unwrap(first)) &&
          (unwrap(first) as ts.Identifier).text === id.text
        ) {
          for (const arg of rest) merge(shape, this.data(arg, depth, seen));
        }
      }
    });
    return shape;
  }
}

/** The literal values of a status expression, or `'unknown'`. */
function literalValues(expr: ts.Expression): string[] | 'unknown' {
  const target = unwrap(expr);
  if (
    ts.isStringLiteral(target) ||
    ts.isNoSubstitutionTemplateLiteral(target)
  ) {
    return [target.text];
  }
  if (
    ts.isPropertyAccessExpression(target) &&
    /^[A-Z][A-Z0-9_]*$/.test(target.name.text)
  ) {
    return [target.name.text];
  }
  if (ts.isConditionalExpression(target)) {
    const a = literalValues(target.whenTrue);
    const b = literalValues(target.whenFalse);
    return a === 'unknown' || b === 'unknown' ? 'unknown' : [...a, ...b];
  }
  return 'unknown';
}

/** The write sites of one source text (exported to the seeded-fault tests through `scanText`). */
function scanText(
  file: string,
  text: string,
  stage: GateStage,
  columns: ReadonlySet<string>,
): WriteSite[] {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  return new FileScanner(file, source, stage, columns).scan();
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === 'node_modules' ? [] : sourceFiles(full);
    return entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.spec.ts') &&
      !entry.name.endsWith('.d.ts')
      ? [full]
      : [];
  });
}

const relative = (file: string): string =>
  path.relative(SRC, file).split(path.sep).join('/');

function scanTree(
  stage: GateStage,
  columns: ReadonlySet<string>,
): { sites: WriteSite[]; texts: Map<string, string> } {
  const texts = new Map<string, string>();
  const sites = sourceFiles(SRC).flatMap((full) => {
    const text = fs.readFileSync(full, 'utf8');
    const file = relative(full);
    texts.set(file, text);
    return scanText(file, text, stage, columns);
  });
  return { sites, texts };
}

const KINDS = ['status', 'registerColumns', 'opaque', 'rawSql'] as const;

function countsOf(sites: readonly WriteSite[]): Required<WriteCounts> {
  return {
    status: sites.filter((s) => s.status !== null).length,
    registerColumns: sites.filter((s) => s.columns.length > 0).length,
    opaque: sites.filter((s) => s.opaque.length > 0).length,
    rawSql: sites.filter((s) => s.rawSql).length,
  };
}

/** Says on every run what was counted (SDC-08-21): the `status` write sites found and the number pinned. */
function reportStatusWrites(
  table: string,
  sites: readonly WriteSite[],
  entries: readonly StatusWriterEntry[],
): void {
  const pinned = entries.reduce((n, e) => n + (e.writes.status ?? 0), 0);
  process.stdout.write(
    `status write sites of ${table}: ${countsOf(sites).status} found, ${pinned} pinned\n`,
  );
}

/** Whether a site may move a record into or out of the suspension phase, or write what the register keeps. */
function touchesSuspension(site: WriteSite): boolean {
  const status =
    site.status === 'unknown' ||
    (site.status !== null &&
      site.status.some((value) => SUSPENSION_PHASE.has(value)));
  return (
    status || site.columns.length > 0 || site.opaque.length > 0 || site.rawSql
  );
}

/** Whether the text of a file calls `.<command>(` (parsed: a comment or a string never counts). */
function routesToDoor(
  file: string,
  text: string,
  fn: string,
  command: string,
): number | null {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const [className, methodName] = fn.split('.');
  const methods = new Map<string, ts.Node>();
  forEachDescendant(source, (node) => {
    if (
      ts.isMethodDeclaration(node) &&
      ts.isClassLike(node.parent) &&
      node.parent.name?.text === className &&
      node.body
    ) {
      methods.set(propertyName(node.name) ?? '', node.body);
    }
  });
  /** Whether a body calls `.command(` itself, or through methods of the same class it calls on `this`. */
  const reaches = (body: ts.Node, seen: Set<string>): boolean => {
    let found = false;
    forEachDescendant(body, (node) => {
      if (found || !ts.isCallExpression(node)) return;
      const callee = unwrap(node.expression);
      if (!ts.isPropertyAccessExpression(callee)) return;
      if (callee.name.text === command) found = true;
      else if (
        callee.expression.kind === ts.SyntaxKind.ThisKeyword &&
        methods.has(callee.name.text) &&
        !seen.has(callee.name.text)
      ) {
        seen.add(callee.name.text);
        found = reaches(methods.get(callee.name.text)!, seen);
      }
    });
    return found;
  };
  const body = methods.get(methodName);
  if (!body) return null;
  // The first call of the function that leads to the command: its line.
  let line: number | null = null;
  forEachDescendant(body, (node) => {
    if (line !== null || !ts.isCallExpression(node)) return;
    const callee = unwrap(node.expression);
    if (!ts.isPropertyAccessExpression(callee)) return;
    const direct = callee.name.text === command;
    const viaThis =
      callee.expression.kind === ts.SyntaxKind.ThisKeyword &&
      methods.has(callee.name.text) &&
      reaches(methods.get(callee.name.text)!, new Set([methodName]));
    if (direct || viaThis) {
      line =
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    }
  });
  return line;
}

/** The door's commands for a case. */
const CASE_DOOR_COMMANDS: ReadonlySet<string> = new Set([
  'openForCase',
  'closeForCase',
  'moveToDiscontinuation',
]);

/** The files, the door's own aside, that call one of the door's commands for a case (parsed, as `routesToDoor`). */
function caseDoorCallers(texts: ReadonlyMap<string, string>): string[] {
  return [...texts]
    .filter(([file, text]) => {
      if (file === STAY_DOOR_FILE) return false;
      const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
      );
      let calls = false;
      forEachDescendant(source, (node) => {
        if (calls || !ts.isCallExpression(node)) return;
        const callee = unwrap(node.expression);
        calls =
          ts.isPropertyAccessExpression(callee) &&
          CASE_DOOR_COMMANDS.has(callee.name.text);
      });
      return calls;
    })
    .map(([file]) => file)
    .sort();
}

/** The creations that make a record already in Tạm đình chỉ or Đình chỉ (BR-17). */
const NEW_RECORD_COMMAND = 'createForStayEntry';

/** The files that call `createForStayEntry` (parsed: a mention in a comment or a string is not a call); the creations' own files are not exempt. */
function newRecordCallers(texts: ReadonlyMap<string, string>): string[] {
  return [...texts]
    .filter(([file, text]) => {
      const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
      );
      let calls = false;
      forEachDescendant(source, (node) => {
        if (calls || !ts.isCallExpression(node)) return;
        const callee = unwrap(node.expression);
        calls =
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === NEW_RECORD_COMMAND;
      });
      return calls;
    })
    .map(([file]) => file)
    .sort();
}

/** Every reason the found sites and the allow-list disagree; empty when the gate is green. */
function verdict(
  sites: readonly WriteSite[],
  entries: readonly StatusWriterEntry[],
  texts: ReadonlyMap<string, string>,
): string[] {
  const problems: string[] = [];
  if (sites.length === 0)
    problems.push('the scan found no writer at all: the gate sees nothing');

  const groups = new Map<string, WriteSite[]>();
  for (const site of sites) {
    const key = `${site.file} ${site.fn}`;
    groups.set(key, [...(groups.get(key) ?? []), site]);
  }
  const listed = new Map(entries.map((e) => [`${e.file} ${e.fn}`, e]));
  const where = (group: readonly WriteSite[]) =>
    group
      .map(
        (s) =>
          `:${s.line}${s.opaque.length > 0 ? ` (unread: ${s.opaque.join('; ')})` : ''}`,
      )
      .join(' ');

  for (const [key, group] of groups) {
    const entry = listed.get(key);
    const found = countsOf(group);
    if (!entry) {
      problems.push(
        `${key} ${where(group)} writes ${JSON.stringify(found)} and is not on the allow-list`,
      );
      continue;
    }
    for (const kind of KINDS) {
      const pinned = entry.writes[kind] ?? 0;
      if (found[kind] !== pinned) {
        problems.push(
          `${key}: ${found[kind]} ${kind} write site(s) found ${where(group)}, ${pinned} pinned`,
        );
      }
    }
    if (entry.suspension === 'none') {
      for (const site of group.filter(touchesSuspension)) {
        problems.push(
          `${key}:${site.line} may write a status of the suspension phase, a register column or unread data (${JSON.stringify(site)}), but is marked "none"`,
        );
      }
    }
  }
  for (const entry of entries) {
    const key = `${entry.file} ${entry.fn}`;
    if (!groups.has(key))
      problems.push(
        `${key} is on the allow-list but writes nothing: remove it`,
      );
    if (entry.suspension === 'door' && entry.file !== STAY_DOOR_FILE) {
      problems.push(
        `${key} is marked "door" outside ${STAY_DOOR_FILE}: only the register's door moves a record into or out of Tạm đình chỉ`,
      );
    }
    if (entry.file === STAY_DOOR_FILE && entry.suspension !== 'door')
      problems.push(`${key} is in the door's file but not marked "door"`);
    if (
      entry.suspension !== 'door' &&
      entry.suspension !== 'none' &&
      !(entry.suspension in SUSPENSION_EXCEPTIONS)
    ) {
      problems.push(`${key} names an unknown exception ${entry.suspension}`);
    }
    if (entry.reason.trim().length < 20)
      problems.push(`${key} has no real reason`);
    const firstWrite = Math.min(
      ...(groups.get(key) ?? []).map((site) => site.line),
    );
    for (const command of entry.callsDoor ?? []) {
      const routed = routesToDoor(
        entry.file,
        texts.get(entry.file) ?? '',
        entry.fn,
        command,
      );
      if (routed === null) {
        problems.push(
          `${key} must route through the door's ${command}, and no longer calls it (itself or through a method of its class)`,
        );
      } else if (routed > firstWrite && !entry.doorAfterWrite) {
        problems.push(
          `${key} routes to the door's ${command} at :${routed}, after its own write at :${firstWrite}`,
        );
      }
    }
  }
  return problems;
}

const COLUMNS: Record<'Incident' | 'Case', ReadonlySet<string>> = {
  Incident: new Set(INCIDENT_REGISTER_COLUMNS),
  Case: new Set(CASE_REGISTER_COLUMNS),
};

describe('One door into and out of Tạm đình chỉ: every writer of the status is on the allow-list (BR-41, AC-116)', () => {
  describe('stage 1: incidents (Vụ việc)', () => {
    const stage = GATE_STAGES.Incident;
    const { sites, texts } = scanTree(stage, COLUMNS.Incident);

    it('is enabled', () => {
      expect(stage.enabled).toBe(true);
    });

    it('what the gate knows a helper returns is what it returns (KNOWN_RETURNS cannot go stale)', () => {
      const statuses = Object.values(IncidentStatus);
      const keys = new Set<string>();
      for (const from of statuses) {
        for (const to of statuses) {
          for (const current of [null, new Date('2026-01-01T00:00:00Z')]) {
            for (const key of Object.keys(
              machMocGiaiQuyet('incident', from, to, current),
            )) {
              keys.add(key);
            }
          }
        }
      }
      expect([...keys]).toEqual([...KNOWN_RETURNS.machMocGiaiQuyet]);
      const cells = {
        decisionNumber: null,
        decisionDate: null,
        reasonCodes: [],
        basisText: null,
      };
      for (const [name, helper] of Object.entries({
        incidentSuspensionColumns,
        caseSuspensionColumns,
        caseDiscontinuationColumns,
      })) {
        expect([name, Object.keys(helper(cells))]).toEqual([
          name,
          KNOWN_RETURNS[name],
        ]);
        expect(Object.keys(helper({}))).toEqual([]);
      }
    });

    it('sees the writers at all: the legacy status door, the register door and the creation of an incident', () => {
      const status = sites.filter((s) => s.status !== null);
      expect(status.length).toBeGreaterThan(0);
      expect(status.map((s) => `${s.file} ${s.fn}`)).toEqual(
        expect.arrayContaining([
          'incidents/incidents.service.ts IncidentsService.updateStatus',
          'incidents/incidents.service.ts IncidentsService.create',
          `${STAY_DOOR_FILE} StayRegisterService.suspendIncident`,
          `${STAY_DOOR_FILE} StayRegisterService.restoreIncident`,
        ]),
      );
    });

    it('every write site is listed with its pinned count, every listed writer still writes, and the suspension rules hold', () => {
      reportStatusWrites(stage.table, sites, INCIDENT_WRITERS);
      expect(verdict(sites, INCIDENT_WRITERS, texts)).toEqual([]);
    });

    it('only the door writes Tạm đình chỉ or Phục hồi nguồn tin by name: every other literal writer is an exception of the SPEC', () => {
      const byName = sites.filter(
        (s) =>
          Array.isArray(s.status) &&
          s.status.some(
            (v) => v === 'TAM_DINH_CHI' || v === 'PHUC_HOI_NGUON_TIN',
          ),
      );
      const outside = byName.filter((s) => s.file !== STAY_DOOR_FILE);
      const listed = new Map(
        INCIDENT_WRITERS.map((e) => [`${e.file} ${e.fn}`, e.suspension]),
      );
      expect(
        outside
          .filter(
            (s) =>
              !['LEGACY_MIGRATION', 'TEST_FIXTURE', 'STAY_NEW_RECORD'].includes(
                listed.get(`${s.file} ${s.fn}`) ?? '',
              ),
          )
          .map((s) => `${s.file}:${s.line}`),
      ).toEqual([]);
    });
  });

  describe('stage 2: cases (Vụ án), enabled by Task 113', () => {
    const stage = GATE_STAGES.Case;
    const { sites, texts } = scanTree(stage, COLUMNS.Case);

    it('is enabled, and names the task that enabled it', () => {
      expect(stage.enabled).toBe(true);
      expect(stage.by).toBe('Task 113');
      expect(CASE_WRITERS.length).toBeGreaterThan(0);
    });

    it('sees the writers at all: the update of a case, the legal action, the register door and the creation of a case', () => {
      const status = sites.filter((s) => s.status !== null);
      expect(status.length).toBeGreaterThan(0);
      expect(status.map((s) => `${s.file} ${s.fn}`)).toEqual(
        expect.arrayContaining([
          'cases/cases.service.ts CasesService.update',
          'cases/cases.service.ts CasesService.create',
          'cases/governance/legal-workflow.service.ts LegalWorkflowService.execute',
        ]),
      );
    });

    it('every write site is listed with its pinned count, every listed writer still writes, and the suspension rules hold', () => {
      reportStatusWrites(stage.table, sites, CASE_WRITERS);
      expect(verdict(sites, CASE_WRITERS, texts)).toEqual([]);
    });

    it('the two columns of a case the register does not write are not register columns', () => {
      expect(CASE_REGISTER_COLUMNS).not.toContain('tdcKhacPhucLyDoBienPhap');
      expect(CASE_REGISTER_COLUMNS).not.toContain('tdcKhacPhucBienBan');
    });

    it('only the door moves a case into or out of Tạm đình chỉ or Đình chỉ by name: every other literal writer is a creation, a legal action or a migration exception', () => {
      const byName = sites.filter(
        (s) =>
          Array.isArray(s.status) &&
          s.status.some((v) => v === 'TAM_DINH_CHI' || v === 'DINH_CHI'),
      );
      const listed = new Map(
        CASE_WRITERS.map((e) => [`${e.file} ${e.fn}`, e.suspension]),
      );
      expect(
        byName
          .filter(
            (s) =>
              s.file !== STAY_DOOR_FILE &&
              !['LEGACY_MIGRATION', 'TEST_FIXTURE', 'STAY_NEW_RECORD'].includes(
                listed.get(`${s.file} ${s.fn}`) ?? '',
              ),
          )
          .map((s) => `${s.file}:${s.line}`),
      ).toEqual([]);
    });

    it("only the listed files call the door's commands for a case, and each listed one does", () => {
      const { texts } = scanTree(stage, COLUMNS.Case);
      expect(caseDoorCallers(texts)).toEqual([...CASE_DOOR_CALLERS].sort());
    });

    it('only the listed files call createForStayEntry of the incidents or of the cases, and each listed one does (M-8)', () => {
      const { texts } = scanTree(stage, COLUMNS.Case);
      expect(newRecordCallers(texts)).toEqual([...NEW_RECORD_CALLERS].sort());
    });

    it('a new caller of createForStayEntry is seen; a mention in a comment or a string is not', () => {
      const found = newRecordCallers(
        new Map([
          [
            'rogue/a.ts',
            'export const a = (s: any) => s.cases.createForStayEntry(tx, seed, 1);',
          ],
          [
            'rogue/b.ts',
            "// cases.createForStayEntry()\nexport const b = 'createForStayEntry()';",
          ],
        ]),
      );
      expect(found).toEqual(['rogue/a.ts']);
    });

    it('a new caller of a case command of the door is seen; a mention in a comment or a string is not', () => {
      const found = caseDoorCallers(
        new Map([
          ['rogue/a.ts', 'export const a = (s: any) => s.door.openForCase(1);'],
          [
            'rogue/b.ts',
            "// door.closeForCase()\nexport const b = 'closeForCase()';",
          ],
        ]),
      );
      expect(found).toEqual(['rogue/a.ts']);
    });
  });

  describe('seeded faults on cases (Vụ án): the gate turns red', () => {
    const stage = GATE_STAGES.Case;
    const columns = COLUMNS.Case;
    const ROGUE = 'rogue/rogue-case.service.ts';
    const scanOne = (text: string, file = ROGUE) =>
      scanText(file, text, stage, columns);
    /**
     * The real tree plus one fake file (or one real file with a changed text), judged by the problems that name `about`
     * only: a writer another change has added to the tree meanwhile is the business of that change's own test.
     */
    const withFake = (text: string, about: string, file = ROGUE) => {
      const { sites, texts } = scanTree(stage, columns);
      const kept = sites.filter((s) => s.file !== file);
      return verdict(
        [...kept, ...scanOne(text, file)],
        CASE_WRITERS,
        new Map([...texts, [file, text]]),
      ).filter((problem) => problem.includes(about));
    };

    it('a rogue write of a case status in a new file', () => {
      const problems = withFake(
        `
        export class Rogue {
          async suspend(id: string) {
            await this.prisma.case.update({ where: { id }, data: { status: CaseStatus.TAM_DINH_CHI } });
          }
        }`,
        ROGUE,
      );
      expect(problems).toEqual([
        expect.stringContaining(`${ROGUE} Rogue.suspend :4 writes`),
      ]);
    });

    it('a rogue write of a register column of a case in a new file', () => {
      const problems = withFake(
        `
        export async function stamp(tx: any, id: string) {
          await tx.case.update({ where: { id }, data: { ngayTamDinhChi: new Date(), soLanTamDinhChi: 2 } });
        }`,
        ROGUE,
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('is not on the allow-list');
    });

    it('a new writing method in a listed file is red', () => {
      const file = 'cases/cases.service.ts';
      const { texts } = scanTree(stage, columns);
      const text = texts.get(file)!;
      const marker = 'private async lockCase(';
      expect(text).toContain(marker);
      const extra = text.replace(
        marker,
        `async extraWriter() { await this.prisma.case.update({ where: { id: 'x' }, data: { status: CaseStatus.DINH_CHI } }); }\n  ${marker}`,
      );
      expect(withFake(extra, 'CasesService.extraWriter', file)).toEqual([
        expect.stringContaining(
          'cases/cases.service.ts CasesService.extraWriter',
        ),
      ]);
    });

    it('one more write site in a listed function breaks the pinned count', () => {
      const { sites, texts } = scanTree(stage, columns);
      const listed = CASE_WRITERS.find(
        (e) => e.file === 'cases/cases.service.ts' && e.fn.endsWith('.update'),
      )!;
      const one = sites.find(
        (s) => s.file === listed.file && s.fn === listed.fn,
      )!;
      expect(
        verdict([...sites, { ...one, line: 99999 }], CASE_WRITERS, texts),
      ).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${listed.file} ${listed.fn}: `),
        ]),
      );
    });

    it('a writer that no longer writes is a stale entry', () => {
      const { sites, texts } = scanTree(stage, columns);
      const listed = CASE_WRITERS.find(
        (e) => e.file === 'cases/governance/legal-workflow.service.ts',
      )!;
      const without = sites.filter(
        (s) => !(s.file === listed.file && s.fn === listed.fn),
      );
      expect(verdict(without, CASE_WRITERS, texts)).toEqual(
        expect.arrayContaining([
          `${listed.file} ${listed.fn} is on the allow-list but writes nothing: remove it`,
        ]),
      );
    });

    it('the scan finding zero writers is red, never green', () => {
      expect(verdict([], CASE_WRITERS, new Map())).toEqual(
        expect.arrayContaining([
          'the scan found no writer at all: the gate sees nothing',
        ]),
      );
    });

    it('the direct edit that stops routing to the door is red', () => {
      const file = 'cases/cases.service.ts';
      const { sites, texts } = scanTree(stage, columns);
      const text = texts.get(file)!;
      const cut = text
        .split('this.applyStayMove(')
        .join('this.applyStayMoveNot(');
      expect(cut).not.toEqual(text);
      expect(
        verdict(sites, CASE_WRITERS, new Map([...texts, [file, cut]])),
      ).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            "CasesService.update must route through the door's",
          ),
        ]),
      );
    });

    it('the legal action that stops calling the door before it moves the case is red', () => {
      const file = 'cases/governance/legal-workflow.service.ts';
      const { sites, texts } = scanTree(stage, columns);
      const text = texts.get(file)!;
      const cut = text
        .split('this.applyStayRegister(')
        .join('this.applyStayRegisterNot(');
      expect(cut).not.toEqual(text);
      expect(
        verdict(sites, CASE_WRITERS, new Map([...texts, [file, cut]])),
      ).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            "LegalWorkflowService.execute must route through the door's",
          ),
        ]),
      );
    });

    it('an incident write is not a case write: the stage reads its own delegate only', () => {
      expect(
        scanOne(
          `async function f(tx: any) { await tx.incident.update({ where: {}, data: { status: 'TAM_DINH_CHI' } }); }`,
        ),
      ).toEqual([]);
    });
  });

  describe('seeded faults: the gate turns red', () => {
    const stage = GATE_STAGES.Incident;
    const columns = COLUMNS.Incident;
    const ROGUE = 'rogue/rogue.service.ts';
    const scanOne = (text: string, file = ROGUE) =>
      scanText(file, text, stage, columns);
    /** The real tree plus one fake file. */
    const withFake = (text: string, file = ROGUE) => {
      const { sites, texts } = scanTree(stage, columns);
      const kept = sites.filter((s) => s.file !== file);
      const fake = scanOne(text, file);
      return verdict(
        [...kept, ...fake],
        INCIDENT_WRITERS,
        new Map([...texts, [file, text]]),
      );
    };

    it('a rogue write of Tạm đình chỉ in a new file', () => {
      const problems = withFake(`
        export class Rogue {
          async suspend(id: string) {
            await this.prisma.incident.update({ where: { id }, data: { status: IncidentStatus.TAM_DINH_CHI } });
          }
        }`);
      expect(problems).toEqual([
        expect.stringContaining(`${ROGUE} Rogue.suspend :4 writes`),
      ]);
    });

    it('a rogue write of an ordinary status is red too: every writer is listed', () => {
      const problems = withFake(`
        export async function verify(tx: any, id: string) {
          await tx.incident.updateMany({ where: { id }, data: { status: 'DANG_XAC_MINH' } });
        }`);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('is not on the allow-list');
    });

    it('a new writing method in a listed file is red', () => {
      const file = 'incidents/incidents.service.ts';
      const { texts } = scanTree(stage, columns);
      const text = texts.get(file)!;
      const marker = 'async extendDeadline(';
      expect(text).toContain(marker);
      const extra = text.replace(
        marker,
        `async extraWriter() { await this.prisma.incident.update({ where: { id: 'x' }, data: { status: IncidentStatus.DANG_XAC_MINH } }); }\n  ${marker}`,
      );
      expect(withFake(extra, file)).toEqual([
        expect.stringContaining(
          'incidents/incidents.service.ts IncidentsService.extraWriter',
        ),
      ]);
    });

    it('one more write site in a listed function breaks the pinned count', () => {
      const { sites, texts } = scanTree(stage, columns);
      const listed = INCIDENT_WRITERS.find((e) => e.file !== STAY_DOOR_FILE)!;
      const one = sites.find(
        (s) => s.file === listed.file && s.fn === listed.fn,
      )!;
      expect(
        verdict([...sites, { ...one, line: 99999 }], INCIDENT_WRITERS, texts),
      ).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${listed.file} ${listed.fn}: `),
        ]),
      );
    });

    it('one write site fewer in a listed function breaks the pinned count, and a function that no longer writes is a stale entry', () => {
      const listed = INCIDENT_WRITERS.find(
        (e) => (e.writes.status ?? 0) > 0 && e.file !== STAY_DOOR_FILE,
      )!;
      const { sites, texts } = scanTree(stage, columns);
      const without = sites.filter(
        (s) => !(s.file === listed.file && s.fn === listed.fn),
      );
      expect(verdict(without, INCIDENT_WRITERS, texts)).toEqual(
        expect.arrayContaining([
          `${listed.file} ${listed.fn} is on the allow-list but writes nothing: remove it`,
        ]),
      );
      const oneMore = INCIDENT_WRITERS.map((e) =>
        e === listed
          ? {
              ...e,
              writes: { ...e.writes, status: (e.writes.status ?? 0) + 1 },
            }
          : e,
      );
      expect(verdict(sites, oneMore, texts)).toEqual([
        expect.stringContaining(`${listed.file} ${listed.fn}: `),
      ]);
    });

    it('the scan finding zero writers is red, never green', () => {
      expect(verdict([], INCIDENT_WRITERS, new Map())).toEqual(
        expect.arrayContaining([
          'the scan found no writer at all: the gate sees nothing',
        ]),
      );
      expect(verdict([], [], new Map())).toEqual([
        'the scan found no writer at all: the gate sees nothing',
      ]);
    });

    it('an entry marked "none" whose function starts writing Tạm đình chỉ is red', () => {
      const entry: StatusWriterEntry = {
        file: ROGUE,
        fn: 'Rogue.reopen',
        writes: { status: 1 },
        suspension: 'none',
        inventory: [],
        reason: 'a writer of an ordinary status, for the test',
      };
      const sites = scanOne(`
        class Rogue { async reopen(tx: any, id: string, to: IncidentStatus) {
          await tx.incident.update({ where: { id }, data: { status: to } });
        } }`);
      expect(verdict(sites, [entry], new Map())).toEqual([
        expect.stringContaining('but is marked "none"'),
      ]);
      const literal = scanOne(`
        class Rogue { async reopen(tx: any, id: string) {
          await tx.incident.update({ where: { id }, data: { status: S.DANG_XAC_MINH } });
        } }`);
      expect(verdict(literal, [entry], new Map())).toEqual([]);
    });

    it('an entry marked "door" outside the door file is red', () => {
      const sites = scanOne(`
        class Rogue { async suspend(tx: any, id: string) {
          await tx.incident.update({ where: { id }, data: { status: 'TAM_DINH_CHI' } });
        } }`);
      expect(
        verdict(
          sites,
          [
            {
              file: ROGUE,
              fn: 'Rogue.suspend',
              writes: { status: 1 },
              suspension: 'door',
              inventory: [],
              reason: 'pretends to be the door, for the test',
            },
          ],
          new Map(),
        ),
      ).toEqual([expect.stringContaining('is marked "door" outside')]);
    });

    it('the legacy status door that stops calling the door is red', () => {
      const file = 'incidents/incidents.service.ts';
      const { sites, texts } = scanTree(stage, columns);
      const text = texts.get(file)!;
      const cut = text.split('.suspendIncident(').join('.suspendIncidentNot(');
      expect(cut).not.toEqual(text);
      expect(
        verdict(sites, INCIDENT_WRITERS, new Map([...texts, [file, cut]])),
      ).toEqual([expect.stringContaining('suspendIncident')]);
    });

    it('updateStatus that stops routing to the door (the door still called elsewhere in the file) is red', () => {
      const file = 'incidents/incidents.service.ts';
      const { sites, texts } = scanTree(stage, columns);
      const text = texts.get(file)!;
      // The route no longer calls the helper that reaches `restoreIncident`; the helper itself is still in the file.
      const cut = text.replace(
        'return this.restoreThroughRegister(',
        'return this.restoreThroughRegisterNot(',
      );
      expect(cut).not.toEqual(text);
      expect(
        verdict(sites, INCIDENT_WRITERS, new Map([...texts, [file, cut]])),
      ).toEqual([
        expect.stringContaining(
          "IncidentsService.updateStatus must route through the door's restoreIncident",
        ),
      ]);
    });

    it('routing to the door only after the function has written itself is red', () => {
      const text = `class Rogue {
        async change(tx: any, id: string, to: any) {
          await tx.incident.update({ where: { id }, data: { status: to } });
          return this.viaDoor(tx, id);
        }
        async viaDoor(tx: any, id: string) { return this.door.suspendIncident(tx, { incidentId: id }); }
      }`;
      const sites = scanOne(text);
      expect(
        verdict(
          sites,
          [
            {
              file: ROGUE,
              fn: 'Rogue.change',
              writes: { status: 1 },
              suspension: 'EXPIRY_UNTIL_TASK_42',
              callsDoor: ['suspendIncident'],
              inventory: [],
              reason: 'writes first, routes after, for the test',
            },
          ],
          new Map([[ROGUE, text]]),
        ),
      ).toEqual([expect.stringContaining('after its own write at :3')]);
    });

    describe('the scanner finds a write however it is spelled', () => {
      const statusOf = (text: string) => scanOne(text).map((s) => s.status);

      it('a destructured delegate: const { incident } = tx, and renamed', () => {
        expect(
          statusOf(`async function f(tx: any) {
            const { incident } = tx;
            await incident.update({ where: {}, data: { status: 'TAM_DINH_CHI' } });
            const { incident: rows } = tx;
            return rows.updateMany({ where: {}, data: { status: 'PHUC_HOI_NGUON_TIN' } });
          }`),
        ).toEqual([['TAM_DINH_CHI'], ['PHUC_HOI_NGUON_TIN']]);
      });

      it('a delegate passed as a parameter, by its name or by its type', () => {
        expect(
          statusOf(`function f(incident: any) { return incident.update({ where: {}, data: { status: 'TAM_DINH_CHI' } }); }
            function g(rows: Prisma.IncidentDelegate) { return rows.update({ where: {}, data: { status: 'TAM_DINH_CHI' } }); }`),
        ).toEqual([['TAM_DINH_CHI'], ['TAM_DINH_CHI']]);
      });

      it('a delegate picked at run time (tx[model]) is opaque', () => {
        const [site] = scanOne(
          `function f(tx: any, model: string, data: any) { return tx[model].update({ where: {}, data }); }`,
        );
        expect(site.opaque).toEqual(['dynamic delegate tx[model]']);
      });

      it('a destructured delegate writing Tạm đình chỉ in a new file turns the gate red', () => {
        const { sites, texts } = scanTree(stage, columns);
        const fake = scanOne(`class Rogue { async go(tx: any, id: string) {
          const { incident } = tx;
          await incident.update({ where: { id }, data: { status: 'TAM_DINH_CHI' } });
        } }`);
        expect(fake).toHaveLength(1);
        expect(verdict([...sites, ...fake], INCIDENT_WRITERS, texts)).toEqual([
          expect.stringContaining(`${ROGUE} Rogue.go`),
        ]);
      });

      it('a delegate held in a variable', () => {
        expect(
          statusOf(`function f(tx: any) {
            const incidents = tx.incident;
            return incidents.update({ where: {}, data: { status: 'TAM_DINH_CHI' } });
          }`),
        ).toEqual([['TAM_DINH_CHI']]);
      });

      it("a delegate reached by name: (prisma as any)['incident']", () => {
        expect(
          statusOf(
            `function f(prisma: any) { return (prisma as any)['incident'].create({ data: { status: 'TIEP_NHAN' } }); }`,
          ),
        ).toEqual([['TIEP_NHAN']]);
      });

      it('a conditional spread and a ternary', () => {
        expect(
          statusOf(`function f(tx: any, on: boolean) {
            return tx.incident.update({ where: {}, data: { ...(on && { status: on ? S.TAM_DINH_CHI : S.DANG_XAC_MINH }) } });
          }`),
        ).toEqual([['DANG_XAC_MINH', 'TAM_DINH_CHI']]);
      });

      it('data built in a variable, then a key set on it, then passed by shorthand', () => {
        expect(
          statusOf(`function f(tx: any, id: string) {
            const data: Record<string, unknown> = { name: 'x' };
            data.status = 'TAM_DINH_CHI';
            return tx.incident.update({ where: { id }, data });
          }`),
        ).toEqual([['TAM_DINH_CHI']]);
      });

      it("a computed key ['status'] and Object.assign", () => {
        expect(
          statusOf(`function f(tx: any) {
            const data = {};
            Object.assign(data, { ['status']: 'PHUC_HOI_NGUON_TIN' });
            return tx.incident.updateMany({ where: {}, data });
          }`),
        ).toEqual([['PHUC_HOI_NGUON_TIN']]);
      });

      it('rows built by map for createMany, and the two halves of an upsert', () => {
        expect(
          statusOf(`function f(tx: any, rows: any[]) {
            tx.incident.createMany({ data: rows.map((r) => ({ code: r.code, status: 'TIEP_NHAN' })) });
            return tx.incident.upsert({ where: {}, create: { status: 'TIEP_NHAN' }, update: { status: 'TAM_DINH_CHI' } });
          }`),
        ).toEqual([['TIEP_NHAN'], ['TAM_DINH_CHI', 'TIEP_NHAN']]);
      });

      it('a value that is not a literal is unknown', () => {
        expect(
          statusOf(
            `function f(tx: any, dto: any) { return tx.incident.update({ where: {}, data: { status: dto.status } }); }`,
          ),
        ).toEqual(['unknown']);
      });

      it('a register column written without the status', () => {
        const [site] = scanOne(
          `function f(tx: any) { return tx.incident.update({ where: {}, data: { soLanTamDinhChiVV: 2, name: 'x' } }); }`,
        );
        expect(site).toMatchObject({
          status: null,
          columns: ['soLanTamDinhChiVV'],
        });
      });

      it('data the gate cannot read (a parameter, a dynamic key, a nested write) is opaque', () => {
        const sites = scanOne(`
          function a(tx: any, dto: any) { return tx.incident.update({ where: {}, data: dto }); }
          function b(tx: any, key: string) { const data: any = {}; data[key] = 1; return tx.incident.update({ where: {}, data }); }
          function c(tx: any) { return tx.case.update({ where: {}, data: { incident: { update: { status: 'TAM_DINH_CHI' } } } }); }`);
        expect(sites.map((s) => [s.fn, s.opaque.length > 0])).toEqual([
          ['a', true],
          ['b', true],
          ['c', true],
        ]);
      });

      it('raw SQL that updates the table', () => {
        const [site] = scanOne(
          'async function f(tx: any) { await tx.$executeRaw`UPDATE "incidents" SET status = \'TAM_DINH_CHI\' WHERE id = ${1}`; }',
        );
        expect(site).toMatchObject({ fn: 'f', rawSql: true });
        expect(
          scanOne(
            'async function g(tx: any) { await tx.$queryRaw`SELECT id FROM "incidents" WHERE id = ${1} FOR NO KEY UPDATE`; }',
          ),
        ).toEqual([]);
      });

      it('a write in a comment or a string is not a write', () => {
        expect(
          scanOne(`// tx.incident.update({ data: { status: 'TAM_DINH_CHI' } })
            const s = "tx.incident.update({ data: { status: 'TAM_DINH_CHI' } })";`),
        ).toEqual([]);
      });
    });
  });
});
