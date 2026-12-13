import { describe, expect, it } from 'vitest';
import ts from 'typescript';

/**
 * GATE (AC-80, BR-23): every choice box of the stay registers is a type-to-search box. A native `<select>`,
 * `<datalist>` or `<option>` anywhere in the screens of the registers turns this red. The files are read with the
 * TypeScript compiler, so a tag named in a comment or in a string is not a tag.
 */

const sources = (files: Record<string, unknown>) => Object.entries(files) as [string, string][];
// The options of `import.meta.glob` must be written out in each call: Vite reads them at build time.
const FEATURE = sources(
  import.meta.glob(['../../features/stay-register/**/*.tsx', '!**/__tests__/**'], {
    eager: true,
    query: '?raw',
    import: 'default',
  }),
);
const PAGES = sources(
  import.meta.glob(['../stay-register/**/*.tsx', '!**/__tests__/**'], { eager: true, query: '?raw', import: 'default' }),
);

/**
 * Files of older modules that hold parts of the new dialogs: the incident list (opens the suspension dialog, AC-23)
 * and the legal actions of a case (the register cells of an action, Task 43). A new file outside the two folders
 * above that holds a register control is added here. Screens that also open a register dialog but carry older native
 * boxes of their own (incident form, status dialog, case detail) are not listed: the dialogs they open are files of
 * the feature folder, which is scanned.
 */
const HOSTS = sources(
  import.meta.glob(['../incidents/IncidentListPageShell.tsx', '../../features/cases/governance/LegalActionsPanel.tsx'], {
    eager: true,
    query: '?raw',
    import: 'default',
  }),
);
const HOST_COUNT = 2;

const FORBIDDEN = new Set(['select', 'datalist', 'option']);

/** The forbidden JSX tags of one source, as `file:line <tag>`. */
function nativeChoiceTags(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      if (FORBIDDEN.has(tag)) {
        found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1} <${tag}>`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe('GATE: no native choice box in the screens of the stay registers', () => {
  it('reads the files it guards (a gate that reads nothing is green for the wrong reason)', () => {
    expect(FEATURE.length).toBeGreaterThan(0);
    expect(PAGES.length).toBeGreaterThan(0);
    // Every declared host is there: a renamed file must be renamed here too.
    expect(HOSTS).toHaveLength(HOST_COUNT);
    for (const [, source] of [...FEATURE, ...PAGES, ...HOSTS]) expect(source.length).toBeGreaterThan(0);
  });

  it.each([...FEATURE, ...PAGES, ...HOSTS])('%s', (file, source) => {
    expect(nativeChoiceTags(file, source)).toEqual([]);
  });

  it('seeded fault: each of the three tags is caught, nested or self-closed', () => {
    const seeded = [
      'export const A = () => (',
      '  <div>',
      '    <select value="a">',
      '      <option value="a">A</option>',
      '    </select>',
      '    <input list="x" />',
      '    <datalist id="x" />',
      '  </div>',
      ');',
    ].join('\n');
    expect(nativeChoiceTags('seeded.tsx', seeded)).toEqual([
      'seeded.tsx:3 <select>',
      'seeded.tsx:4 <option>',
      'seeded.tsx:7 <datalist>',
    ]);
  });

  it('a tag named in a comment or a string, or a component of a similar name, is not a tag', () => {
    const clean = [
      '// never a <select>',
      "const words = '<option>';",
      'export const B = () => <FKSelect options={[]} title={words} />;',
    ].join('\n');
    expect(nativeChoiceTags('clean.tsx', clean)).toEqual([]);
  });
});
