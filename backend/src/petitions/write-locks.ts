import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

export interface WriteLocks {
  /** Who writes; null only for an import nobody is named for. */
  actorId: string | null;
  /**
   * The person and their role are taken as the single delete takes them (`writeInTransaction` of the case boundary):
   * for a write that goes through that boundary afterwards.
   */
  asBoundary?: boolean;
  caseIds?: readonly (string | null | undefined)[];
  petitionIds?: readonly (string | null | undefined)[];
}

/**
 * Takes the rows a write of petitions or of their files needs, always in ONE order: the person (then their role), the
 * cases, the petitions, each kind by id. The document, the entry or the audit row comes after.
 *
 * The person comes first although nobody changes them here: every audit row, document and result entry refers to
 * them, which locks their row (KEY SHARE) at the insert, and the single delete holds that row while it waits for the
 * petition. A write that held the petition and only then met the person would wait for it for ever.
 */
export async function takeWriteLocks(tx: Tx, locks: WriteLocks): Promise<void> {
  const { actorId, asBoundary } = locks;
  if (actorId && asBoundary) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${actorId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM roles WHERE id = (SELECT "roleId" FROM users WHERE id = ${actorId}) FOR UPDATE`;
  } else if (actorId)
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${actorId} FOR KEY SHARE`;
  const present = (ids: WriteLocks['caseIds']) =>
    (ids ?? []).filter((id): id is string => !!id);
  const cases = present(locks.caseIds);
  if (cases.length > 0)
    await tx.$queryRaw`SELECT id FROM cases WHERE id = ANY(${cases}) ORDER BY id FOR UPDATE`;
  const petitions = present(locks.petitionIds);
  if (petitions.length > 0)
    await tx.$queryRaw`SELECT id FROM petitions WHERE id = ANY(${petitions}) ORDER BY id FOR UPDATE`;
}

/**
 * PostgreSQL gave up on a transaction because somebody changed what it had read (40001), or on a deadlock (40P01).
 * Prisma says P2034 for the first one in a query of its own; a raw query says P2010 with the error of the driver
 * adapter in `meta`; a deadlock can also arrive as the adapter's own error.
 */
export function isWriteConflict(error: unknown): boolean {
  const { code, meta, cause } = (error ?? {}) as {
    code?: string;
    meta?: {
      code?: string;
      driverAdapterError?: { cause?: { originalCode?: string } };
    };
    cause?: { originalCode?: string };
  };
  return (
    code === 'P2034' ||
    [
      meta?.driverAdapterError?.cause?.originalCode,
      meta?.code,
      cause?.originalCode,
    ].some((reported) => reported === '40001' || reported === '40P01')
  );
}

/** Runs a write and answers 409, never 500, when PostgreSQL gave up on it: nothing was written, it can be tried again. */
export async function orConflict<T>(
  message: string,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isWriteConflict(error)) throw new ConflictException(message);
    throw error;
  }
}

export const CHANGED_BY_ANOTHER =
  'Đơn thư đã được chỉnh sửa bởi người dùng khác. Vui lòng tải lại trang và thử lại.';
