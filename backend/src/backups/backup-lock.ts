import { Client } from 'pg';
import { BACKUP_LOCK_KEY } from './backup.codes';

/**
 * The backup system's turn: a session advisory lock on a connection of its own, held for the whole backup or drill
 * and released when the connection closes (also when the process dies). `null` when someone else holds it.
 */
export interface BackupTurn {
  client: Client;
  release(): Promise<void>;
}

export async function takeBackupTurn(
  databaseUrl: string,
): Promise<BackupTurn | null> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ ok: boolean }>(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS ok',
      [BACKUP_LOCK_KEY],
    );
    if (!rows[0]?.ok) {
      await client.end();
      return null;
    }
  } catch (error) {
    await client.end().catch(() => undefined);
    throw error;
  }
  let released = false;
  return {
    client,
    release: async () => {
      if (released) return;
      released = true;
      await client.end().catch(() => undefined);
    },
  };
}
