import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUDIT_ACTION_LABEL, AUDIT_SUBJECT_LABEL } from './audit-labels';

/** GATE: the server searches the activity log by the very words the screen shows. */
describe('the words of the activity log are the same on both sides', () => {
  const source = readFileSync(
    join(
      __dirname,
      '../../../frontend/src/shared/enums/audit-action-labels.ts',
    ),
    'utf8',
  );
  const tableOf = (name: string): Record<string, string> => {
    const body =
      source.match(
        new RegExp(
          `export const ${name}: Record<string, string> = \\{([\\s\\S]*?)\\r?\\n\\};`,
        ),
      )?.[1] ?? '';
    return Object.fromEntries(
      [...body.matchAll(/^ {2}(\w+): '([^']+)',?\r?$/gm)].map((m) => [
        m[1],
        m[2],
      ]),
    );
  };

  it('actions', () => {
    const screen = tableOf('AUDIT_ACTION_LABEL');
    expect(Object.keys(screen).length).toBeGreaterThan(150);
    expect(AUDIT_ACTION_LABEL).toEqual(screen);
  });

  it('kinds of object', () => {
    const screen = tableOf('AUDIT_SUBJECT_LABEL');
    expect(Object.keys(screen).length).toBeGreaterThan(20);
    expect(AUDIT_SUBJECT_LABEL).toEqual(screen);
  });
});
