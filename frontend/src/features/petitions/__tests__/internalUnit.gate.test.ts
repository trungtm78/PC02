/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findInternalUnit } from '../internalUnit';

// The server links a petition to a unit by its own rules; the sentence under the cell promises the outcome of those
// rules. The server's examples are therefore run here, read from its spec, so the two cannot drift apart unseen.
const HERE = dirname(fileURLToPath(import.meta.url));
const spec = readFileSync(resolve(HERE, '../../../../../backend/src/petitions/processing-unit.spec.ts'), 'utf8');
const units = [...spec.split('];')[0].matchAll(/\{ id: '(\w+)', name: '([^']+)' \},/g)].map(([, id, name]) => ({ id, name, parentId: 'root', wardId: null }));
const [linkedPart, restPart] = spec.split("%s names one unit'");
const linked = [...linkedPart.matchAll(/\['([^']+)'(\.normalize\('NFD'\))?, '(\w+)'\]/g)].map(
  ([, text, nfd, id]) => [nfd ? text.normalize('NFD') : text, id] as const,
);
const unlinked = [...restPart.split('%s names no unit')[0].matchAll(/^\s+'([^']*)',$/gm)].map(([, text]) => text);

describe('the unit a text names, as the server decides it', () => {
  it('read the examples of the server', () => {
    expect(units.length).toBeGreaterThanOrEqual(10);
    expect(linked.length).toBeGreaterThanOrEqual(17);
    expect(unlinked.length).toBeGreaterThanOrEqual(10);
  });

  it.each(linked)('"%s" names one unit', (text, id) => {
    expect(findInternalUnit(text, units)?.id).toBe(id);
  });

  it.each(unlinked)('"%s" names no unit', (text) => {
    expect(findInternalUnit(text, units)).toBeNull();
  });

  it('is never the root team, a ward, or one of two units with the same name', () => {
    const team = { name: 'Đội 4', parentId: 'root', wardId: null };
    expect(findInternalUnit('Đội 4', [team])).toBe(team);
    expect(findInternalUnit('Đội 4', [{ ...team, parentId: null }])).toBeNull();
    expect(findInternalUnit('Đội 4', [{ ...team, wardId: 'w1' }])).toBeNull();
    expect(findInternalUnit('Đội 4', [team, { ...team, name: 'Đội 4 (TT)' }])).toBeNull();
  });
});
