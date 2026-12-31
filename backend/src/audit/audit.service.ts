import { CaseAuditPolicyService } from './case-audit-policy.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { CaseFieldSchemaService } from '../cases/governance/case-field-schema.service';
import { Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  omitFields,
  sanitizePII,
  computeFieldDiff,
  ChangedField,
  sanitizeMetadataRecursive,
} from './audit.utils';
import { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { KHOA_TAT_CA, noiVaoWhere } from '../common/tim-kiem/dieu-kien';
import { KHAI_TIM_KIEM_NHAT_KY } from '../common/tim-kiem/khai/nhat-ky.khai';

export interface AuditLogCreateInput {
  userId?: string;
  action: string;
  subject?: string;
  subjectId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

export interface FindAllParams {
  action?: string;
  userId?: string;
  subjectId?: string;
  subject?: string;
  /** Ô tìm cũ — quy về thẻ "tất cả các cột" (gồm tên người thực hiện). */
  search?: string;
  /** Thẻ tìm kiếm `khoá~giá trị` (khai nhat-ky); khoá lạ → 400. */
  tk?: string[];
  dateFrom?: Date;
  dateTo?: Date;
  limit?: number;
  offset?: number;
  /** v0.29 fix: internal-only flag để bypass LIMIT_MAX clamp cho export endpoint. */
  forExport?: boolean;
}

// v0.29 bounds — defense in depth. Controller DTO cũng validate, đây là safety net.
const LIMIT_MIN = 1;
const LIMIT_MAX = 100;
const LIMIT_EXPORT_MAX = 10000;
const LIMIT_DEFAULT = 20;

/** `search` cũ → thẻ "tất cả các cột". */
const THAM_SO_CU_NHAT_KY = { search: KHOA_TAT_CA } as const;

const NAMES_PER_QUERY = 5000;

/** What an id looks like: one word of letters, digits, `-` and `_`. Texts, numbers and dates of a row are not looked up. */
const ID_SHAPE = /^(?=.*[a-z])[A-Za-z0-9_-]{4,64}$/;

/** Every string anywhere in a value that could be an id. */
function idsIn(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    if (ID_SHAPE.test(value)) found.add(value);
  } else if (Array.isArray(value)) {
    for (const v of value) idsIn(v, found);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) idsIn(v, found);
  }
  return found;
}

/** A person the way every screen writes one: family name first, the user name when there is no name. */
export const personName = (p: {
  firstName: string | null;
  lastName: string | null;
  username: string;
}): string =>
  [p.lastName, p.firstName].filter(Boolean).join(' ').trim() || p.username;

@Injectable()
export class AuditService {
  private boTimKiem?: BoTimKiem;

  private get timKiem(): BoTimKiem {
    return (this.boTimKiem ??= new BoTimKiem(
      this.prisma,
      KHAI_TIM_KIEM_NHAT_KY,
      THAM_SO_CU_NHAT_KY,
    ));
  }

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly injectedCasePolicy?: CaseAuditPolicyService,
  ) {}
  private ownCasePolicy?: CaseAuditPolicyService;
  private get casePolicy(): CaseAuditPolicyService {
    if (this.injectedCasePolicy) return this.injectedCasePolicy;
    if (!this.ownCasePolicy) {
      const core = new CaseGovernanceService(this.prisma);
      this.ownCasePolicy = new CaseAuditPolicyService(
        this.prisma,
        core,
        new CaseFieldSchemaService(this.prisma, core),
      );
    }
    return this.ownCasePolicy;
  }

  async log(
    input: AuditLogCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    // v0.29: sanitize metadata ở log() để mọi caller (kể cả audit.log direct, không
    // qua wrapUpdate) đều được protect. Recursive cho before/after nested objects.
    const safeMetadata = input.metadata
      ? sanitizeMetadataRecursive(input.metadata)
      : null;
    // Use $executeRaw to bypass Prisma's strict relation typing for userId
    // The column has no time zone and is read as UTC: a bare NOW() would store the server's wall clock.
    await client.$executeRaw`
      INSERT INTO "audit_logs" (id, "userId", action, subject, "subjectId", metadata, "ipAddress", "userAgent", "createdAt")
      VALUES (
        gen_random_uuid()::text,
        ${input.userId ?? null},
        ${input.action},
        ${input.subject ?? null},
        ${input.subjectId ?? null},
        ${safeMetadata ? JSON.stringify(safeMetadata) : null}::jsonb,
        ${input.ipAddress ?? null},
        ${input.userAgent ?? null},
        NOW() AT TIME ZONE 'UTC'
      )
    `;
  }

  /**
   * v0.29: wrap an update flow — fetch before-snapshot, run update, audit with sanitized before/after.
   *
   * Critical PII fix: applies `sanitizePII` to `before` and `after` BEFORE persisting metadata.
   * passwordHash, refreshTokenHash, totpSecret, backupCodes, etc. never land in audit_logs.
   *
   * Optional `tx` parameter — caller can wrap whole flow in 1 transaction (fetch + update + log atomic).
   */
  async wrapUpdate<T>(opts: {
    fetchFn: () => Promise<T>;
    updateFn: () => Promise<T>;
    action: string;
    subject: string;
    subjectId: string;
    userId: string;
    meta?: { ipAddress?: string; userAgent?: string };
    /** Fields left out of both snapshots: their content must not be in the log. */
    withhold?: readonly string[];
    tx?: Prisma.TransactionClient;
  }): Promise<T> {
    const before = await opts.fetchFn();
    const after = await opts.updateFn();
    // v0.29: sanitize PII before storing
    const snapshot = (row: T) =>
      omitFields(
        sanitizePII(row as Record<string, unknown>),
        opts.withhold ?? [],
      );
    const sanitizedBefore = snapshot(before);
    const sanitizedAfter = snapshot(after);
    await this.log(
      {
        userId: opts.userId,
        action: opts.action,
        subject: opts.subject,
        subjectId: opts.subjectId,
        metadata: { before: sanitizedBefore, after: sanitizedAfter },
        ipAddress: opts.meta?.ipAddress,
        userAgent: opts.meta?.userAgent,
      },
      opts.tx,
    );
    return after;
  }

  // ───────────────────────────────────────────────
  // v0.48 PR1 B2 — Bulk operations audit
  // logBulkHeader (outside tx, status STARTED) → loop runBulk per item
  //   calling logBulkItem (inside tx, atomic với data write) → completeBulk
  //   (outside tx, status COMPLETED + counts). Plan eng E-H3 atomicity model.
  // ───────────────────────────────────────────────

  /**
   * Tạo 1 header row trong `bulk_operations` với status STARTED.
   * Caller giữ `bulkOperationId` trả về để: (1) pass cho `logBulkItem` mỗi item,
   * (2) gọi `completeBulk` cuối loop. Idempotency key optional cho retry-safe
   * (plan eng E-H10) — combo `(actorId, idempotencyKey)` UNIQUE ở DB layer.
   */
  async logBulkHeader(input: {
    actorId: string;
    resource: string;
    action: string;
    idempotencyKey?: string;
  }): Promise<{ bulkOperationId: string }> {
    const id = randomUUID();
    try {
      await this.prisma.$executeRaw`
        INSERT INTO "bulk_operations" (
          id, "actorId", resource, action, status, "idempotencyKey", "startedAt"
        ) VALUES (
          ${id},
          ${input.actorId},
          ${input.resource},
          ${input.action},
          'STARTED'::"BulkOperationStatus",
          ${input.idempotencyKey ?? null},
          NOW() AT TIME ZONE 'UTC'
        )
      `;
      return { bulkOperationId: id };
    } catch (e) {
      // Codex post-deploy P2 fix: retry với same idempotencyKey không nên crash.
      // P2002 = Prisma unique constraint violation. UNIQUE (actorId, idempotencyKey)
      // → caller retry trên cùng request → trả lại bulkOperationId hiện có.
      // KHÔNG có idempotencyKey → bug thực sự, rethrow.
      if (input.idempotencyKey && (e as { code?: string })?.code === 'P2002') {
        const existing = await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT id FROM "bulk_operations"
          WHERE "actorId" = ${input.actorId}
            AND "idempotencyKey" = ${input.idempotencyKey}
          LIMIT 1
        `;
        if (existing.length > 0) {
          return { bulkOperationId: existing[0].id };
        }
      }
      throw e;
    }
  }

  /**
   * Ghi 1 item row vào audit_logs với `bulkOperationId` set. PHẢI gọi inside tx
   * của data write (plan eng E-H3): rollback đồng bộ nếu Case update fail thì
   * audit row cũng rollback. Caller truyền `tx` từ `prisma.$transaction(...)`.
   * Bỏ tx → fallback ghi qua prisma chính (chỉ cho test/internal use).
   */
  async logBulkItem(
    input: {
      bulkOperationId: string;
      userId: string;
      action: string;
      subject: string;
      subjectId: string;
      metadata?: Record<string, unknown>;
      ipAddress?: string;
      userAgent?: string;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    const safeMetadata = input.metadata
      ? sanitizeMetadataRecursive(input.metadata)
      : null;
    await client.$executeRaw`
      INSERT INTO "audit_logs" (
        id, "userId", action, subject, "subjectId", metadata,
        "ipAddress", "userAgent", "bulkOperationId", "createdAt"
      ) VALUES (
        gen_random_uuid()::text,
        ${input.userId},
        ${input.action},
        ${input.subject},
        ${input.subjectId},
        ${safeMetadata ? JSON.stringify(safeMetadata) : null}::jsonb,
        ${input.ipAddress ?? null},
        ${input.userAgent ?? null},
        ${input.bulkOperationId},
        NOW() AT TIME ZONE 'UTC'
      )
    `;
  }

  /**
   * Cập nhật header row sau khi loop xong: status COMPLETED|FAILED, counts,
   * completedAt. Gọi OUTSIDE per-item tx (sau khi runBulk return).
   * `status` mặc định 'COMPLETED'; gọi với 'FAILED' khi toàn bộ batch fail
   * (vd preflight throw).
   */
  async completeBulk(
    bulkOperationId: string,
    counts: {
      succeeded: number;
      skipped: number;
      failed: number;
      status?: 'COMPLETED' | 'FAILED';
    },
    /** For a batch that is one transaction: its outcome is on record only when it is committed. */
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const status = counts.status ?? 'COMPLETED';
    await (tx ?? this.prisma).$executeRaw`
      UPDATE "bulk_operations"
      SET status = ${status}::"BulkOperationStatus",
          "succeededCount" = ${counts.succeeded},
          "skippedCount" = ${counts.skipped},
          "failedCount" = ${counts.failed},
          "completedAt" = NOW() AT TIME ZONE 'UTC'
      WHERE id = ${bulkOperationId}
    `;
  }

  async findAll(params: FindAllParams, actorId?: string) {
    const { action, userId, subjectId, subject, dateFrom, dateTo } = params;

    // v0.29: clamp limit. Public list path: [LIMIT_MIN, LIMIT_MAX=100].
    // Export path (forExport=true): up to LIMIT_EXPORT_MAX=10k for CSV bulk download.
    const maxLimit = params.forExport ? LIMIT_EXPORT_MAX : LIMIT_MAX;
    let limit = params.limit ?? LIMIT_DEFAULT;
    if (!Number.isFinite(limit)) limit = LIMIT_DEFAULT;
    limit = Math.max(LIMIT_MIN, Math.min(maxLimit, Math.floor(limit)));
    let offset = params.offset ?? 0;
    if (!Number.isFinite(offset)) offset = 0;
    offset = Math.max(0, Math.floor(offset));

    const where: Prisma.AuditLogWhereInput = {
      ...(action && { action }),
      ...(userId && { userId }),
      ...(subjectId && { subjectId }),
      ...(subject && { subject }),
      ...((dateFrom || dateTo) && {
        createdAt: {
          ...(dateFrom && { gte: dateFrom }),
          ...(dateTo && { lte: dateTo }),
        },
      }),
    };
    // Thẻ tìm kiếm (`tk` + `search` cũ) — bỏ dấu, chọn cột, khoá lạ → 400; "*" gồm tên người thực hiện.
    // Thoát `%`/`_` và cắt độ dài nằm trong common/tim-kiem. Trước đây OR `contains` thường trên
    // action/subject/subjectId, còn tên người thì màn lọc lại trên trang đã tải — không bao giờ ra.
    noiVaoWhere(
      where as Record<string, unknown>,
      await this.timKiem.dieuKien(params),
    );

    noiVaoWhere(where as Record<string, unknown>, [
      await this.casePolicy.predicate(actorId),
    ]);
    const [fetched, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
        // v0.29: bug fix — DESC để newest first (audit log convention)
        // The id settles rows of one instant, so that no row falls between two pages.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const rawData = await this.casePolicy.sanitizeAll(
      fetched,
      actorId,
      params.forExport ? 'export' : 'read',
    );
    // v0.29: compute changedFields per row from metadata.before/after.
    // Strip raw before/after from list response to reduce payload (detail endpoint returns raw).
    const data = rawData.map((row) => {
      const meta = (row.metadata ?? null) as Record<string, unknown> | null;
      let changedFields: ChangedField[] = [];
      if (meta && (meta.before || meta.after)) {
        changedFields = computeFieldDiff(
          (meta.before as Record<string, unknown>) ?? null,
          (meta.after as Record<string, unknown>) ?? null,
        );
      }
      // Strip before/after, keep other metadata keys.
      const { before: _b, after: _a, ...restMeta } = meta ?? {};
      void _b;
      void _a;
      return {
        ...row,
        metadata: Object.keys(restMeta).length > 0 ? restMeta : null,
        changedFields,
      };
    });

    return { data: await this.withNames(data), total, limit, offset };
  }

  /**
   * Puts names beside the ids of people and units: `subjectName` when the row is about one, and `names` for those its
   * details mention. The log is read by administrators; a machine code tells them nothing.
   */
  private async withNames<
    T extends {
      subjectId: string | null;
      metadata: unknown;
      changedFields: ChangedField[];
    },
  >(
    rows: readonly T[],
  ): Promise<
    (T & { subjectName: string | null; names: Record<string, string> })[]
  > {
    const mentioned = rows.map((row) =>
      idsIn([row.subjectId, row.metadata, row.changedFields]),
    );
    const ids = [...new Set(mentioned.flatMap((found) => [...found]))];
    const names = new Map<string, string>();
    // An export carries 10,000 rows: more ids than one statement takes.
    for (let at = 0; at < ids.length; at += NAMES_PER_QUERY) {
      const id = { in: ids.slice(at, at + NAMES_PER_QUERY) };
      const [people, teams] = await Promise.all([
        this.prisma.user.findMany({
          where: { id },
          select: { id: true, firstName: true, lastName: true, username: true },
        }),
        this.prisma.team.findMany({
          where: { id },
          select: { id: true, name: true },
        }),
      ]);
      for (const p of people) names.set(p.id, personName(p));
      for (const t of teams) names.set(t.id, t.name);
    }
    return rows.map((row, i) => ({
      ...row,
      subjectName: (row.subjectId && names.get(row.subjectId)) || null,
      names: Object.fromEntries(
        [...mentioned[i]].flatMap((id) => {
          const name = names.get(id);
          return name ? [[id, name] as const] : [];
        }),
      ),
    }));
  }

  /**
   * v0.29: detail endpoint — returns raw sanitized metadata (full before/after).
   */
  async findById(id: string, actorId?: string) {
    let row = await this.prisma.auditLog.findUnique({
      where: { id, AND: [await this.casePolicy.predicate(actorId)] },
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
    });
    if (!row) return null;
    row = await this.casePolicy.sanitize(row, actorId);
    const meta = (row.metadata ?? null) as Record<string, unknown> | null;
    let changedFields: ChangedField[] = [];
    if (meta && (meta.before || meta.after)) {
      changedFields = computeFieldDiff(
        (meta.before as Record<string, unknown>) ?? null,
        (meta.after as Record<string, unknown>) ?? null,
      );
    }
    return (await this.withNames([{ ...row, changedFields }]))[0];
  }

  /**
   * v0.29: distinct action names for filter dropdown.
   */
  async distinctActions(actorId?: string): Promise<string[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { AND: [await this.casePolicy.predicate(actorId)] },
      select: { action: true },
      distinct: ['action'],
      orderBy: { action: 'asc' },
    });
    return rows.map((r) => r.action);
  }

  /**
   * v0.29: distinct subject types for filter dropdown.
   */
  async distinctSubjects(actorId?: string): Promise<string[]> {
    const rows = await this.prisma.auditLog.findMany({
      select: { subject: true },
      distinct: ['subject'],
      where: {
        subject: { not: null },
        AND: [await this.casePolicy.predicate(actorId)],
      },
      orderBy: { subject: 'asc' },
    });
    return rows.map((r) => r.subject!).filter(Boolean);
  }
}
