import * as fs from 'fs';
import * as path from 'path';
import { SEED_PERMISSIONS } from '../../prisma/seed-permissions';
import {
  FEATURE_REGISTRY,
  getManifest,
} from '../feature-flags/feature-registry';
import { STAY_REGISTER_MANIFEST } from './feature.manifest';

const MIGRATION = path.resolve(
  __dirname,
  '../../prisma/migrations/20261211100000_stay_register/migration.sql',
);

describe('stay register feature manifest', () => {
  it('is wired into the registry under the key the migration inserts, and starts OFF', () => {
    expect(getManifest('stay-register')).toBe(STAY_REGISTER_MANIFEST);
    expect(
      FEATURE_REGISTRY.filter((m) => m.key === 'stay-register'),
    ).toHaveLength(1);
    expect(STAY_REGISTER_MANIFEST.defaultEnabled).toBe(false);
    expect(STAY_REGISTER_MANIFEST.domain).toBe('case-domain');
  });

  it('lists all 18 permission pairs, each one seeded', () => {
    const listed = (STAY_REGISTER_MANIFEST.permissions ?? []).map(
      (p) => `${p.action}:${p.subject}`,
    );
    expect(listed).toHaveLength(18);
    expect(new Set(listed).size).toBe(18);
    const seeded = new Set(
      SEED_PERMISSIONS.map((p) => `${p.action}:${p.subject}`),
    );
    expect(listed.filter((pair) => !seeded.has(pair))).toEqual([]);
    expect(
      new Set((STAY_REGISTER_MANIFEST.permissions ?? []).map((p) => p.subject)),
    ).toEqual(new Set(['SuspensionEntry', 'DiscontinuationEntry']));
  });

  it('says what the migration says: the seed refreshes label and description from the manifest, so a difference would rewrite the row', () => {
    const sql = fs.readFileSync(MIGRATION, 'utf8');
    const row =
      /VALUES \('stay-register','([^']*)','([^']*)',(TRUE|FALSE),'([^']*)'/.exec(
        sql,
      );
    expect(row).not.toBeNull();
    const [, label, description, enabled, domain] = row as RegExpExecArray;
    expect(STAY_REGISTER_MANIFEST.label).toBe(label);
    expect(STAY_REGISTER_MANIFEST.description).toBe(description);
    expect(STAY_REGISTER_MANIFEST.domain).toBe(domain);
    expect(enabled).toBe('FALSE');
  });
});
