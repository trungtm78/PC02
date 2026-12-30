/**
 * PostgreSQL gave up on a transaction because somebody changed what it had read (40001), or on a deadlock (40P01).
 * A query of Prisma says P2034. A raw one (`SELECT ... FOR UPDATE`) says P2010 with the code of the database inside
 * the error of the driver adapter; `meta.code` is where it stood without an adapter.
 */
export function isWriteConflict(error: unknown): boolean {
  const { code, meta } = error as {
    code?: string;
    meta?: {
      code?: string;
      driverAdapterError?: { cause?: { originalCode?: string } };
    };
  };
  if (code === 'P2034') return true;
  const reported =
    meta?.driverAdapterError?.cause?.originalCode ?? meta?.code ?? '';
  return code === 'P2010' && ['40001', '40P01'].includes(reported);
}
