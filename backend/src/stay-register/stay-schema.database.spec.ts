import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { installTriggerSection } from '../common/testing/install-trigger-section';
import { thuMucMigrationTimKiemMoiNhat } from '../common/tim-kiem/sinh/tep-sinh';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';

/**
 * The database rules of the suspension (Tạm đình chỉ) and discontinuation (Đình chỉ) registers, ON REAL POSTGRESQL
 * (SPEC BR-01, BR-02, AC-88, AC-94, AC-120; review fixes F9, F13).
 *
 * Expected values come from the SPEC, not from running the code:
 *   one ACTIVE entry per record per register, for incidents and for cases, by two separate partial unique indexes;
 *   the discontinuation register takes cases only;
 *   the record kind matches the record key (an incident entry has no case key, and the other way round), and an entry
 *   links at most one record (an entry entered by hand may link none);
 *   a request key is used once; a code counter is unique per (register, year); an alert mark is unique per
 *   (entry, level generation, recipient, repeat number);
 *   the rollback script refuses while the registers hold work people typed in (MANUAL or EXCEL entries, review rows),
 *   runs otherwise, keeps the enum values, and the migration applies again after it.
 *
 * CI builds the tables with `prisma db push`, which cannot express partial indexes or CHECK constraints; the suite
 * applies the constraint section of the REAL migration (idempotent) so it tests the shipped SQL. The rollback tests run
 * inside a transaction that is rolled back: the shared scratch database is left as it was.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const MIGRATION = path.join(
  __dirname,
  '../../prisma/migrations/20261211100000_stay_register/migration.sql',
);
const ROLLBACK = path.join(
  __dirname,
  '../../scripts/rollback/stay-register-down.sql',
);
const CONSTRAINT_MARKER = '-- Rules Prisma cannot express';
/** The migration that added the "search every column" shadows of the registers. */
const SEARCH_MIGRATION = '20261213130000_tim_kiem_stay_register';

const STAY_TABLES = [
  'stay_entries',
  'stay_entry_accused',
  'stay_entry_reviews',
  'stay_entry_changes',
  'stay_import_batches',
  'stay_import_batch_rows',
  'stay_import_previews',
  'stay_code_counters',
  'stay_alert_sent',
];

/**
 * How a statement failed: the Postgres error code followed by the name of the constraint that refused it
 * (`23505 stay_entries_one_active_case`), the code alone when no constraint is named, or null when it succeeds.
 */
async function failureCode(
  statement: Promise<unknown>,
): Promise<string | null> {
  try {
    await statement;
    return null;
  } catch (error) {
    const { code, constraint } = error as {
      code?: string;
      constraint?: string;
    };
    return constraint
      ? `${code ?? 'unknown'} ${constraint}`
      : (code ?? 'unknown');
  }
}

/**
 * The top-level statements of a script as psql sends them: `--` comments removed, split on `;` outside `$$` bodies
 * and quotes. Enough for the scripts of this module (no nested dollar tags).
 */
function topLevelStatements(script: string): string[] {
  const text = script
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
  const statements: string[] = [];
  let current = '';
  let inDollar = false;
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!inQuote && text.startsWith('$$', i)) {
      inDollar = !inDollar;
      current += '$$';
      i++;
      continue;
    }
    if (!inDollar && ch === "'") inQuote = !inQuote;
    if (!inDollar && !inQuote && ch === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

run('stay register schema on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let pg: Client;
  const tag = `sts-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let migrationSql: string;
  let rollbackSql: string;
  let sequence = 0;

  const nextCode = () => `${tag}-${++sequence}`;

  interface EntryInput {
    register?: 'SUSPENSION' | 'DISCONTINUATION';
    recordKind?: 'INCIDENT' | 'CASE';
    incidentId?: string | null;
    caseId?: string | null;
    source?: 'MANUAL' | 'EXCEL' | 'FROM_INCIDENT' | 'FROM_CASE' | 'LEGACY';
    status?:
      | 'ACTIVE'
      | 'RESTORED'
      | 'EXPIRED'
      | 'MOVED_TO_DISCONTINUATION'
      | 'MERGED'
      | 'RECONCILED';
    requestKey?: string | null;
  }

  /** Inserts an entry; the columns not given take the values of an unlinked incident entry entered by hand. */
  const insertEntry = (input: EntryInput = {}, client: Client = pg) => {
    const entryId = `${tag}-e-${++sequence}`;
    return client
      .query(
        `INSERT INTO stay_entries
           (id, code, register, "recordKind", "incidentId", "caseId", source, status, "requestKey", content,
            "assignedTeamId", "createdById", "updatedAt")
         VALUES ($1, $2, $3::"StayRegisterKind", $4::"StayRecordKind", $5, $6, $7::"StaySource", $8::"StayEntryStatus",
                 $9, $10, $11, $12, now())`,
        [
          entryId,
          nextCode(),
          input.register ?? 'SUSPENSION',
          input.recordKind ?? 'INCIDENT',
          input.incidentId ?? null,
          input.caseId ?? null,
          input.source ?? 'MANUAL',
          input.status ?? 'ACTIVE',
          input.requestKey ?? null,
          `${tag} content`,
          id.team,
          id.user,
        ],
      )
      .then(() => entryId);
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    pg = scratch.pg;
    migrationSql = fs.readFileSync(MIGRATION, 'utf-8');
    rollbackSql = fs.readFileSync(ROLLBACK, 'utf-8');

    const exists = await pg.query<{ name: string | null }>(
      `SELECT to_regclass('public.stay_entries')::text AS name`,
    );
    if (!exists.rows[0].name) {
      await pg.query(migrationSql);
    } else {
      expect(migrationSql).toContain(CONSTRAINT_MARKER);
      await pg.query(
        migrationSql.slice(migrationSql.indexOf(CONSTRAINT_MARKER)),
      );
    }

    id.role = `${tag}-role`;
    id.user = `${tag}-user`;
    id.team = `${tag}-team`;
    await pg.query(
      `INSERT INTO roles (id, name, "updatedAt") VALUES ($1, $1, now())`,
      [id.role],
    );
    await pg.query(
      `INSERT INTO users (id, username, "passwordHash", "roleId", "updatedAt") VALUES ($1, $1, 'x', $2, now())`,
      [id.user, id.role],
    );
    await pg.query(
      `INSERT INTO teams (id, code, name, "updatedAt") VALUES ($1, $1, $1, now())`,
      [id.team],
    );
    for (const n of [1, 2]) {
      id[`incident${n}`] = `${tag}-inc-${n}`;
      await pg.query(
        `INSERT INTO incidents (id, code, name, "updatedAt") VALUES ($1, $1, $1, now())`,
        [id[`incident${n}`]],
      );
      id[`case${n}`] = `${tag}-case-${n}`;
      await pg.query(
        `INSERT INTO cases (id, name, "caseProvenance", "updatedAt") VALUES ($1, $1, 'DIRECT_DISCOVERY', now())`,
        [id[`case${n}`]],
      );
    }
  });

  afterEach(async () => {
    await pg.query(`DELETE FROM stay_entries WHERE code LIKE $1`, [`${tag}-%`]);
    await pg.query(`DELETE FROM stay_code_counters WHERE year >= 9000`);
  });

  afterAll(async () => {
    try {
      if (id.user) {
        await pg.query(`DELETE FROM stay_entries WHERE code LIKE $1`, [
          `${tag}-%`,
        ]);
        await pg.query(`DELETE FROM incidents WHERE id LIKE $1`, [`${tag}-%`]);
        await pg.query(`DELETE FROM cases WHERE id LIKE $1`, [`${tag}-%`]);
        await pg.query(`DELETE FROM teams WHERE id = $1`, [id.team]);
        await pg.query(`DELETE FROM users WHERE id = $1`, [id.user]);
        await pg.query(`DELETE FROM roles WHERE id = $1`, [id.role]);
      }
    } finally {
      await scratch?.close();
    }
  });

  describe('one ACTIVE entry per record and register (BR-02)', () => {
    it('rejects a second ACTIVE entry of the suspension register for the same incident', async () => {
      await insertEntry({ incidentId: id.incident1 });
      expect(await failureCode(insertEntry({ incidentId: id.incident1 }))).toBe(
        '23505 stay_entries_one_active_incident',
      );
    });

    it('rejects a second ACTIVE entry of the same register for the same case', async () => {
      await insertEntry({ recordKind: 'CASE', caseId: id.case1 });
      expect(
        await failureCode(
          insertEntry({ recordKind: 'CASE', caseId: id.case1 }),
        ),
      ).toBe('23505 stay_entries_one_active_case');
      await insertEntry({
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
        caseId: id.case1,
      });
      expect(
        await failureCode(
          insertEntry({
            register: 'DISCONTINUATION',
            recordKind: 'CASE',
            caseId: id.case1,
          }),
        ),
      ).toBe('23505 stay_entries_one_active_case');
    });

    it('lets a record have one ACTIVE entry in each register and any number of ended ones', async () => {
      await insertEntry({
        recordKind: 'CASE',
        caseId: id.case2,
        status: 'RESTORED',
      });
      await insertEntry({
        recordKind: 'CASE',
        caseId: id.case2,
        status: 'MOVED_TO_DISCONTINUATION',
      });
      await insertEntry({ recordKind: 'CASE', caseId: id.case2 });
      expect(
        await failureCode(
          insertEntry({
            register: 'DISCONTINUATION',
            recordKind: 'CASE',
            caseId: id.case2,
          }),
        ),
      ).toBeNull();
      await insertEntry({ incidentId: id.incident2, status: 'RESTORED' });
      expect(
        await failureCode(insertEntry({ incidentId: id.incident2 })),
      ).toBeNull();
    });

    it('lets any number of ACTIVE entries stay unlinked (entered by hand, no record yet)', async () => {
      await insertEntry();
      expect(await failureCode(insertEntry())).toBeNull();
    });
  });

  describe('register and record kind (BR-01)', () => {
    it('rejects an incident in the discontinuation register, linked or not (AC-94)', async () => {
      expect(
        await failureCode(
          insertEntry({
            register: 'DISCONTINUATION',
            recordKind: 'INCIDENT',
            incidentId: id.incident1,
          }),
        ),
      ).toBe('23514 stay_entries_discontinuation_takes_cases');
      expect(
        await failureCode(
          insertEntry({ register: 'DISCONTINUATION', recordKind: 'INCIDENT' }),
        ),
      ).toBe('23514 stay_entries_discontinuation_takes_cases');
    });

    it('rejects an incident entry that carries a case key, and a case entry that carries an incident key', async () => {
      expect(
        await failureCode(
          insertEntry({ recordKind: 'INCIDENT', caseId: id.case1 }),
        ),
      ).toBe('23514 stay_entries_record_kind_matches_key');
      expect(
        await failureCode(
          insertEntry({ recordKind: 'CASE', incidentId: id.incident1 }),
        ),
      ).toBe('23514 stay_entries_record_kind_matches_key');
    });

    it('rejects an entry that carries both record keys', async () => {
      expect(
        await failureCode(
          insertEntry({
            recordKind: 'INCIDENT',
            incidentId: id.incident1,
            caseId: id.case1,
          }),
        ),
        // Both CHECKs refuse it (the kind check implies the other); either may be the one PostgreSQL names.
      ).toMatch(
        /^23514 stay_entries_(at_most_one_record|record_kind_matches_key)$/,
      );
    });
  });

  describe('keys', () => {
    it('rejects a second create carrying the same request key, and allows many entries without one', async () => {
      const requestKey = `${tag}-request`;
      await insertEntry({ requestKey });
      expect(await failureCode(insertEntry({ requestKey }))).toBe(
        '23505 stay_entries_requestKey_key',
      );
      expect(await failureCode(insertEntry({ requestKey: null }))).toBeNull();
    });

    it('keeps one code counter per (register, year)', async () => {
      const counter = (register: string, year: number) =>
        pg.query(
          `INSERT INTO stay_code_counters (id, register, year, "lastNumber", "updatedAt")
           VALUES ($1, $2::"StayRegisterKind", $3, 0, now())`,
          [randomUUID(), register, year],
        );
      await counter('SUSPENSION', 9001);
      expect(await failureCode(counter('SUSPENSION', 9001))).toBe(
        '23505 stay_code_counters_register_year_key',
      );
      expect(await failureCode(counter('DISCONTINUATION', 9001))).toBeNull();
      expect(await failureCode(counter('SUSPENSION', 9002))).toBeNull();
    });

    it('marks an alert once per (entry, level generation, recipient, repeat number)', async () => {
      const entryId = await insertEntry({ incidentId: id.incident1 });
      const mark = (generation: number, repeat: number) =>
        pg.query(
          `INSERT INTO stay_alert_sent (id, "entryId", "levelGeneration", level, "recipientId", "repeatSequence")
           VALUES ($1, $2, $3, 'EXPIRED'::"StayAlertLevel", $4, $5)`,
          [randomUUID(), entryId, generation, id.user, repeat],
        );
      await mark(1, 0);
      expect(await failureCode(mark(1, 0))).toBe(
        '23505 stay_alert_sent_entryId_levelGeneration_recipientId_repeatS_key',
      );
      expect(await failureCode(mark(1, 1))).toBeNull();
      expect(await failureCode(mark(2, 0))).toBeNull();
    });
  });

  describe('relations', () => {
    it('refuses to delete a record an entry is linked to (RESTRICT, not cascade)', async () => {
      await insertEntry({ incidentId: id.incident1 });
      // 23001 restrict_violation: ON DELETE RESTRICT, checked at once (23503 would be a deferred NO ACTION).
      expect(
        await failureCode(
          pg.query(`DELETE FROM incidents WHERE id = $1`, [id.incident1]),
        ),
      ).toBe('23001 stay_entries_incidentId_fkey');
    });

    it('deleting an entry takes its children with it', async () => {
      const entryId = await insertEntry();
      await pg.query(
        `INSERT INTO stay_entry_accused (id, "entryId", "fullName", position, "updatedAt") VALUES ($1, $2, 'A', 0, now())`,
        [randomUUID(), entryId],
      );
      await pg.query(
        `INSERT INTO stay_entry_changes (id, "entryId", kind, "changedById") VALUES ($1, $2, 'CREATE', $3)`,
        [randomUUID(), entryId, id.user],
      );
      await pg.query(`DELETE FROM stay_entries WHERE id = $1`, [entryId]);
      const left = await pg.query<{ n: string }>(
        `SELECT (SELECT count(*) FROM stay_entry_accused WHERE "entryId" = $1)
              + (SELECT count(*) FROM stay_entry_changes WHERE "entryId" = $1) AS n`,
        [entryId],
      );
      expect(Number(left.rows[0].n)).toBe(0);
    });
  });

  describe('rollback script (AC-88, F13)', () => {
    /** Runs `body` in a transaction that is always rolled back, so the shared database is left as it was. */
    const inRolledBackTransaction = async (body: () => Promise<void>) => {
      await pg.query('BEGIN');
      try {
        // Rows other suites may have left are hidden from this transaction only.
        await pg.query(`DELETE FROM stay_entries`);
        await pg.query(`DELETE FROM stay_import_batches`);
        await pg.query(
          `UPDATE incidents SET "capDoToiPham" = NULL, "ngayXayRa" = NULL
            WHERE "capDoToiPham" IS NOT NULL OR "ngayXayRa" IS NOT NULL`,
        );
        await body();
      } finally {
        await pg.query('ROLLBACK');
      }
    };

    const rollbackFailure = async () => {
      await pg.query('SAVEPOINT before_rollback');
      try {
        await pg.query(rollbackSql);
        return null;
      } catch (error) {
        return error as { code?: string; message: string };
      } finally {
        await pg.query('ROLLBACK TO SAVEPOINT before_rollback');
      }
    };

    it.each(['MANUAL', 'EXCEL'] as const)(
      'refuses while the register holds a %s entry',
      async (source) => {
        await inRolledBackTransaction(async () => {
          await insertEntry({ source });
          const failure = await rollbackFailure();
          expect(failure?.code).toBe('P0001');
          expect(failure?.message).toContain('STAY_REGISTER_IN_USE');
        });
      },
    );

    it('refuses while a review row exists, even on an entry loaded from existing records', async () => {
      await inRolledBackTransaction(async () => {
        const entryId = await insertEntry({
          source: 'LEGACY',
          incidentId: id.incident1,
        });
        await pg.query(
          `INSERT INTO stay_entry_reviews (id, "entryId", "reviewedOn", period, "createdById")
           VALUES ($1, $2, DATE '2026-12-01', 'MONTH'::"StayReviewPeriod", $3)`,
          [randomUUID(), entryId, id.user],
        );
        const failure = await rollbackFailure();
        expect(failure?.code).toBe('P0001');
        expect(failure?.message).toContain('STAY_REGISTER_IN_USE');
      });
    });

    it.each([
      ['a crime gravity', `"capDoToiPham" = 'NGHIEM_TRONG'`],
      [
        'an offence day with no fromDate behind it',
        `"fromDate" = NULL, "ngayXayRa" = TIMESTAMP '2020-05-01 00:00:00'`,
      ],
      [
        'an offence day that differs from fromDate',
        `"fromDate" = TIMESTAMP '2019-01-01 00:00:00', "ngayXayRa" = TIMESTAMP '2020-05-01 00:00:00'`,
      ],
    ])(
      'refuses while an incident holds %s typed on the incident form (the column would be dropped)',
      async (_what, assignment) => {
        await inRolledBackTransaction(async () => {
          await pg.query(`UPDATE incidents SET ${assignment} WHERE id = $1`, [
            id.incident1,
          ]);
          const failure = await rollbackFailure();
          expect(failure?.code).toBe('P0001');
          expect(failure?.message).toContain('STAY_REGISTER_IN_USE');
        });
      },
    );

    /** An entry the loader or a status change made, and the only history row those write: its creation. */
    const derivedEntry = async (source: 'LEGACY' | 'FROM_INCIDENT') => {
      const entryId = await insertEntry({
        source,
        incidentId: id.incident1,
      });
      await historyRow(entryId, 'CREATE');
      return entryId;
    };
    const historyRow = (entryId: string, kind: string) =>
      pg.query(
        `INSERT INTO stay_entry_changes (id, "entryId", kind, "changedById") VALUES ($1, $2, $3, $4)`,
        [randomUUID(), entryId, kind, id.user],
      );
    /** The record held by the team and officer of the entry, as the moment an entry is opened leaves them. */
    const recordHeldAsTheEntry = () =>
      pg.query(
        `UPDATE incidents SET "assignedTeamId" = $2, "investigatorId" = NULL WHERE id = $1`,
        [id.incident1, id.team],
      );
    const expectRefused = async () => {
      const failure = await rollbackFailure();
      expect(failure?.code).toBe('P0001');
      expect(failure?.message).toContain('STAY_REGISTER_IN_USE');
    };

    it.each([
      'UPDATE',
      'RESTORE',
      'ARCHIVE',
      'RECORD_EXPIRY',
      'ATTACH',
    ] as const)(
      'refuses while a loaded entry carries a %s row: somebody worked on it in the register',
      async (kind) => {
        await inRolledBackTransaction(async () => {
          await historyRow(await derivedEntry('LEGACY'), kind);
          await expectRefused();
        });
      },
    );

    it.each([
      ['a note', `note = 'đang chờ giám định'`],
      ['a crime abbreviation', `"crimeAbbreviation" = 'Trộm cắp'`],
      ['the content of the basis', `"legalBasisContent" = 'Nội dung'`],
      [
        'the reason a limitation was set by hand',
        `"limitationAdjustReason" = 'Lý do'`,
      ],
      ['an officer written by name', `"custodyOfficerName" = 'Nguyễn Văn A'`],
      ['a restoration decision', `"restoreDecisionNumber" = '12/QĐ'`],
      ['a recorded expiry', `"expiryDecisionNumber" = '13/QĐ'`],
    ])(
      'refuses while an entry of an existing record holds %s, which no record holds',
      async (_what, assignment) => {
        await inRolledBackTransaction(async () => {
          const entryId = await derivedEntry('LEGACY');
          await pg.query(
            `UPDATE stay_entries SET ${assignment} WHERE id = $1`,
            [entryId],
          );
          await expectRefused();
        });
      },
    );

    it('refuses while a status-change entry names another holder of the file than the record does', async () => {
      await inRolledBackTransaction(async () => {
        await derivedEntry('FROM_INCIDENT');
        await recordHeldAsTheEntry();
        await pg.query(
          `UPDATE stay_entries SET "custodyOfficerId" = $2 WHERE "incidentId" = $1`,
          [id.incident1, id.user],
        );
        await expectRefused();
      });
    });

    it('a status-change entry held as its record is, with its creation row alone, does not stop it', async () => {
      await inRolledBackTransaction(async () => {
        await derivedEntry('FROM_INCIDENT');
        await recordHeldAsTheEntry();
        expect(await rollbackFailure()).toBeNull();
      });
    });

    /** The entry the suspension dialog of a record leaves: the content of the basis, also in the record's one column. */
    const suspendedByDialog = async (
      kind: 'INCIDENT' | 'CASE',
      heldByRecord: string,
    ) => {
      const entryId = await insertEntry(
        kind === 'INCIDENT'
          ? { source: 'FROM_INCIDENT', incidentId: id.incident1 }
          : { source: 'FROM_CASE', recordKind: 'CASE', caseId: id.case1 },
      );
      await historyRow(entryId, 'CREATE');
      await pg.query(
        `UPDATE stay_entries SET "legalBasisClause" = 'Điều 148', "legalBasisContent" = 'chưa rõ đối tượng' WHERE id = $1`,
        [entryId],
      );
      if (kind === 'INCIDENT') {
        await recordHeldAsTheEntry();
        await pg.query(
          `UPDATE incidents SET "canCuTamDinhChi" = $2 WHERE id = $1`,
          [id.incident1, heldByRecord],
        );
      } else {
        await pg.query(
          `UPDATE cases SET "assignedTeamId" = $2, "investigatorId" = NULL, "canCuTamDinhChiVuAn" = $3 WHERE id = $1`,
          [id.case1, id.team, heldByRecord],
        );
      }
      return entryId;
    };

    it.each(['INCIDENT', 'CASE'] as const)(
      'a suspension of a %s made from its dialog does not stop it: the record holds the same basis',
      async (kind) => {
        await inRolledBackTransaction(async () => {
          await suspendedByDialog(kind, 'Điều 148: chưa rõ đối tượng');
          expect(await rollbackFailure()).toBeNull();
        });
      },
    );

    it.each(['INCIDENT', 'CASE'] as const)(
      'refuses while the %s no longer holds the content of the basis the entry holds',
      async (kind) => {
        await inRolledBackTransaction(async () => {
          await suspendedByDialog(kind, 'Điều 148');
          await expectRefused();
        });
      },
    );

    it('refuses the content of a discontinuation: a case has no column for it, whatever its suspension basis reads', async () => {
      await inRolledBackTransaction(async () => {
        const entryId = await suspendedByDialog(
          'CASE',
          'Điều 148: chưa rõ đối tượng',
        );
        await pg.query(
          `UPDATE stay_entries SET register = 'DISCONTINUATION'::"StayRegisterKind" WHERE id = $1`,
          [entryId],
        );
        await expectRefused();
      });
    });

    it('a loaded entry whose record was assigned anew since does not stop it: nobody typed the register’s copy', async () => {
      await inRolledBackTransaction(async () => {
        await derivedEntry('LEGACY');
        await pg.query(
          `UPDATE incidents SET "investigatorId" = $2 WHERE id = $1`,
          [id.incident1, id.user],
        );
        expect(await rollbackFailure()).toBeNull();
      });
    });

    it('an offence day equal to fromDate (the backfill copy) does not stop it: fromDate keeps the value', async () => {
      await inRolledBackTransaction(async () => {
        await pg.query(
          `UPDATE incidents SET "fromDate" = TIMESTAMP '2020-05-01 00:00:00', "ngayXayRa" = "fromDate" WHERE id = $1`,
          [id.incident1],
        );
        expect(await rollbackFailure()).toBeNull();
      });
    });

    it('with an empty register and no typed incident data it is allowed', async () => {
      await inRolledBackTransaction(async () => {
        expect(await rollbackFailure()).toBeNull();
      });
    });

    it('a crime default severity does not stop it: catalogue data that can be set again', async () => {
      await inRolledBackTransaction(async () => {
        await pg.query(
          `INSERT INTO crimes (id, code, name, "articleNo", chapter, "defaultSeverity", "updatedAt")
           VALUES ($1, $1, $1, 999, 'XVI', 'NGHIEM_TRONG', now())`,
          [`${tag}-crime`],
        );
        expect(await rollbackFailure()).toBeNull();
      });
    });

    it('refuses BY ITSELF when run statement by statement in autocommit, as plain `psql -f` does', async () => {
      // psql without --single-transaction and ON_ERROR_STOP sends each top-level statement on its own and goes on
      // after an error. The script must leave nothing that could run after the refusal: one statement only.
      const statements = topLevelStatements(rollbackSql);
      expect(statements).toHaveLength(1);
      const entryId = await insertEntry({ source: 'MANUAL' });
      for (const statement of statements) {
        expect(await failureCode(pg.query(statement))).toBe('P0001');
      }
      const tables = await pg.query<{ name: string | null }>(
        `SELECT to_regclass('public.' || t)::text AS name FROM unnest($1::text[]) AS t`,
        [STAY_TABLES],
      );
      expect(tables.rows.map((r) => r.name)).toEqual(STAY_TABLES);
      const kept = await pg.query(`SELECT 1 FROM stay_entries WHERE id = $1`, [
        entryId,
      ]);
      expect(kept.rowCount).toBe(1);
    });

    it('runs when only derived entries exist and the incident columns are empty, keeps the enum values, and the migration applies again', async () => {
      await inRolledBackTransaction(async () => {
        await insertEntry({
          source: 'FROM_INCIDENT',
          incidentId: id.incident1,
        });
        // As the status door leaves it: the file held by the team that holds the record.
        await recordHeldAsTheEntry();
        await insertEntry({
          source: 'LEGACY',
          recordKind: 'CASE',
          caseId: id.case1,
        });

        await pg.query(rollbackSql);

        const tables = await pg.query<{ name: string | null }>(
          `SELECT to_regclass('public.' || t)::text AS name FROM unnest($1::text[]) AS t`,
          [STAY_TABLES],
        );
        expect(tables.rows.map((r) => r.name)).toEqual(
          STAY_TABLES.map(() => null),
        );
        const columns = await pg.query(
          `SELECT table_name, column_name FROM information_schema.columns
            WHERE (table_name = 'incidents' AND column_name IN ('capDoToiPham', 'ngayXayRa'))
               OR (table_name = 'crimes' AND column_name = 'defaultSeverity')`,
        );
        expect(columns.rows).toEqual([]);
        const flag = await pg.query(
          `SELECT 1 FROM feature_flags WHERE key = 'stay-register'`,
        );
        expect(flag.rowCount).toBe(0);
        const values = await pg.query<{ v: string }>(
          `SELECT unnest(enum_range(NULL::"NotificationType"))::text AS v`,
        );
        expect(values.rows.map((r) => r.v)).toEqual(
          expect.arrayContaining(['STAY_ALERT_LEVEL', 'STAY_ALERT_DIGEST']),
        );
        const types = await pg.query(
          `SELECT 1 FROM pg_type WHERE typname = 'StayRegisterKind'`,
        );
        expect(types.rowCount).toBe(1);

        await pg.query(migrationSql);

        const flagAgain = await pg.query<{ enabled: boolean }>(
          `SELECT enabled FROM feature_flags WHERE key = 'stay-register'`,
        );
        expect(flagAgain.rows).toEqual([{ enabled: false }]);
        await insertEntry({ incidentId: id.incident2 });
        await pg.query('SAVEPOINT second_active');
        expect(
          await failureCode(insertEntry({ incidentId: id.incident2 })),
        ).toBe('23505 stay_entries_one_active_incident');
        await pg.query('ROLLBACK TO SAVEPOINT second_active');
        expect(
          await failureCode(insertEntry({ register: 'DISCONTINUATION' })),
        ).toBe('23514 stay_entries_discontinuation_takes_cases');
      });
    });
  });

  describe('rollback of the search shadows of the registers (AC-03, AC-88)', () => {
    beforeAll(async () => {
      // The newest search migration: installing an older one would put older triggers back for every other suite.
      await installTriggerSection(
        pg,
        thuMucMigrationTimKiemMoiNhat() as string,
        'pc02_dat_tim_kiem_stay_entries',
        '',
      );
    });

    it('removes the team columns, the trigger and the functions, so teams can still be written, and forgets the search migrations from this one on', async () => {
      await pg.query('BEGIN');
      try {
        await pg.query(`DELETE FROM stay_entries`);
        await pg.query(`DELETE FROM stay_import_batches`);
        await pg.query(
          `UPDATE incidents SET "capDoToiPham" = NULL, "ngayXayRa" = NULL
            WHERE "capDoToiPham" IS NOT NULL OR "ngayXayRa" IS NOT NULL`,
        );
        // A database built by `db push` has no migration table; the rollback cleans the one of a deployed database.
        await pg.query(`CREATE TABLE IF NOT EXISTS _prisma_migrations (
          id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL, migration_name varchar(255) NOT NULL,
          started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0,
          finished_at timestamptz, logs text, rolled_back_at timestamptz)`);
        const older = '20261128000000_tim_kiem_ho_so_phan_cong';
        const newer = '20990101000000_tim_kiem_later';
        const unrelated = '20990101000001_something_else';
        for (const name of [
          older,
          '20261211100000_stay_register',
          SEARCH_MIGRATION,
          newer,
          unrelated,
        ])
          await pg.query(
            `INSERT INTO _prisma_migrations (id, checksum, migration_name) VALUES ($1, 'x', $2)`,
            [randomUUID(), `${name}`],
          );

        await pg.query(rollbackSql);

        const left = await pg.query(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'teams' AND column_name IN ('name_bd', 'tim_kiem_bd')`,
        );
        expect(left.rows).toEqual([]);
        const functions = await pg.query(
          `SELECT proname FROM pg_proc WHERE proname IN
             ('pc02_dat_tim_kiem_teams', 'pc02_dat_tim_kiem_stay_entries', 'pc02_dat_tim_kiem_stay_entry_accused')`,
        );
        expect(functions.rows).toEqual([]);
        await pg.query(`UPDATE teams SET name = name || ' ' WHERE id = $1`, [
          id.team,
        ]);
        const records = await pg.query<{ migration_name: string }>(
          `SELECT migration_name FROM _prisma_migrations WHERE migration_name = ANY($1) ORDER BY 1`,
          [[older, SEARCH_MIGRATION, newer, unrelated]],
        );
        expect(records.rows.map((r) => r.migration_name)).toEqual([
          older,
          unrelated,
        ]);
      } finally {
        await pg.query('ROLLBACK');
      }
    });
  });

  describe('rollback, then a second `prisma migrate deploy` (AC-88, Task 105 defect)', () => {
    const MIGRATIONS = path.join(__dirname, '../../prisma/migrations');
    const FIRST = '20261211100000_stay_register';
    const BACKFILL = '20261213110000_incident_offence_date_backfill';
    /** What the rollback script drops or empties: a migration whose SQL names one of these is part of the epic. */
    const DROPPED_OBJECTS =
      /stay_|ngayXayRa|capDoToiPham|defaultSeverity|stay-register|pc02_dat_tim_kiem_teams/;
    /**
     * (20261214090000_bam_dong_so_tam_dinh_chi names none of these objects: it only seeds two system_settings rows the
     * script never deletes, so its record is rightly kept and it needs no entry.)
     *
     * Every migration at or after the first of the epic that names an object the rollback removes, and whether its
     * record in `_prisma_migrations` must be forgotten (the data effect or the objects are gone, so `migrate deploy`
     * has to apply it again) or kept (the script leaves everything it wrote, and an idempotent re-run would add
     * nothing). A new migration that names a removed object fails the "is classified" case until somebody decides.
     */
    const EPIC: Record<string, 'forgotten' | 'kept'> = {
      // Creates the tables, columns and switch the script drops.
      '20261211100000_stay_register': 'forgotten',
      // system_settings rows: the script never deletes them (an admin may have edited them), so they stay.
      '20261213100000_stay_register_settings': 'kept',
      // UPDATE incidents SET ngayXayRa = fromDate: the column is dropped, so the copy is lost and must be redone.
      '20261213110000_incident_offence_date_backfill': 'forgotten',
      // directories rows: the script never deletes them, so they stay (ON CONFLICT DO NOTHING anyway).
      '20261213120000_stay_register_directories': 'kept',
      // Team shadow columns, trigger and functions the script drops.
      '20261213130000_tim_kiem_stay_register': 'forgotten',
      // Re-creates the search of every table, the registers' included: forgotten with the search migrations from there on.
      '20261231120000_tim_kiem_ward_contacts': 'forgotten',
    };
    const epicFolders = () =>
      fs
        .readdirSync(MIGRATIONS)
        .filter(
          (name) =>
            name >= FIRST &&
            !name.startsWith('9999') &&
            fs.statSync(path.join(MIGRATIONS, name)).isDirectory() &&
            DROPPED_OBJECTS.test(
              fs.readFileSync(
                path.join(MIGRATIONS, name, 'migration.sql'),
                'utf-8',
              ),
            ),
        )
        .sort();

    const inRolledBack = async (body: () => Promise<void>) => {
      await pg.query('BEGIN');
      try {
        await pg.query(`DELETE FROM stay_entries`);
        await pg.query(`DELETE FROM stay_import_batches`);
        await pg.query(
          `UPDATE incidents SET "capDoToiPham" = NULL, "ngayXayRa" = NULL
            WHERE "capDoToiPham" IS NOT NULL OR "ngayXayRa" IS NOT NULL`,
        );
        // A database built by `db push` has no migration table; the rollback cleans the one of a deployed database.
        await pg.query(`CREATE TABLE IF NOT EXISTS _prisma_migrations (
          id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL, migration_name varchar(255) NOT NULL,
          started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0,
          finished_at timestamptz, logs text, rolled_back_at timestamptz)`);
        await pg.query(
          `DELETE FROM _prisma_migrations WHERE migration_name >= $1 AND migration_name NOT LIKE '9999%'`,
          [FIRST],
        );
        for (const name of epicFolders())
          await pg.query(
            `INSERT INTO _prisma_migrations (id, checksum, migration_name, finished_at, applied_steps_count)
             VALUES ($1, 'x', $2, now(), 1)`,
            [randomUUID(), name],
          );
        await body();
      } finally {
        await pg.query('ROLLBACK');
      }
    };

    /** What `prisma migrate deploy` would apply now: the folders of the epic with no record. */
    const pending = async () => {
      const recorded = await pg.query<{ migration_name: string }>(
        `SELECT migration_name FROM _prisma_migrations WHERE migration_name >= $1`,
        [FIRST],
      );
      const have = new Set(recorded.rows.map((r) => r.migration_name));
      return epicFolders().filter((name) => !have.has(name));
    };

    it('every migration that names an object the rollback removes is classified (forgotten or kept)', () => {
      expect(epicFolders()).toEqual(Object.keys(EPIC).sort());
    });

    it('forgets the record of every migration whose objects or data effect the rollback undoes, and keeps the others', async () => {
      await inRolledBack(async () => {
        await pg.query(rollbackSql);

        const left = await pg.query<{ migration_name: string }>(
          `SELECT migration_name FROM _prisma_migrations WHERE migration_name >= $1 ORDER BY 1`,
          [FIRST],
        );
        const kept = Object.entries(EPIC)
          .filter(([, verdict]) => verdict === 'kept')
          .map(([name]) => name)
          .sort();
        expect(left.rows.map((r) => r.migration_name)).toEqual(kept);
      });
    });

    it('a "kept" migration is one the script really leaves alone: it deletes no system_settings or directories row', () => {
      expect(rollbackSql).not.toMatch(/DELETE\s+FROM\s+"?system_settings"?/i);
      expect(rollbackSql).not.toMatch(/DELETE\s+FROM\s+"?directories"?/i);
    });

    it('end to end: after the rollback the next deploy applies the backfill again and every incident date is back', async () => {
      await inRolledBack(async () => {
        const day = `TIMESTAMP '2020-05-01 00:00:00'`;
        await pg.query(
          `UPDATE incidents SET "fromDate" = ${day}, "ngayXayRa" = ${day} WHERE id = $1`,
          [id.incident1],
        );
        await pg.query(`UPDATE incidents SET "fromDate" = NULL WHERE id = $1`, [
          id.incident2,
        ]);

        await pg.query(rollbackSql);

        // `prisma migrate deploy` now: it applies, in order, the folders with no record.
        const toApply = await pending();
        expect(toApply).toEqual(
          expect.arrayContaining([FIRST, BACKFILL, SEARCH_MIGRATION]),
        );
        // The search migration re-creates the triggers of every table (see the script header), so the suite does not
        // run it here: its record being pending is the proof that matters, and the case above checks the rest.
        for (const name of toApply.filter((n) => n !== SEARCH_MIGRATION))
          await pg.query(
            fs.readFileSync(
              path.join(MIGRATIONS, name, 'migration.sql'),
              'utf-8',
            ),
          );

        const rows = await pg.query<{ id: string; same: boolean | null }>(
          `SELECT id, "ngayXayRa" = "fromDate" AS same FROM incidents WHERE id = ANY($1) ORDER BY id`,
          [[id.incident1, id.incident2]],
        );
        expect(rows.rows).toEqual([
          { id: id.incident1, same: true },
          { id: id.incident2, same: null },
        ]);
      });
    });
  });

  it('the migration inserts the switch of the registers turned OFF (a flag without a row reads as ON)', () => {
    expect(migrationSql).toMatch(
      /INSERT INTO "feature_flags"[^;]*'stay-register'[^;]*FALSE[^;]*ON CONFLICT \("key"\) DO NOTHING;/,
    );
  });

  it('the migration builds its indexes without CONCURRENTLY (it runs inside a transaction)', () => {
    expect(migrationSql).toMatch(/CREATE UNIQUE INDEX/);
    expect(migrationSql).not.toMatch(
      /CREATE\s+(UNIQUE\s+)?INDEX\s+CONCURRENTLY/i,
    );
  });
});
