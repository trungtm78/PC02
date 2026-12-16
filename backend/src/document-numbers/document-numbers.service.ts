import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { resolveSource } from './source-resolver';
import { formatValue } from './formula-engine';
import { counterPeriodKey } from './period-key.util';
import { readNumberingYearStart } from './numbering-year-setting';
import type {
  ResolutionContext,
  Segment,
  CounterConfig,
  CommitResult,
  DraftResult,
} from './types';
import type { CreateTemplateDto } from './dto/create-template.dto';
import type { UpdateTemplateDto } from './dto/update-template.dto';

interface GetLogsFilter {
  templateId?: string;
  userId?: string;
  fromDate?: Date;
  toDate?: Date;
  page: number;
  pageSize: number;
}

interface CommitOptions {
  draftPreview?: string;
  documentId?: string;
  /**
   * A user supplied number that must participate in the same locked counter
   * transaction as automatically generated numbers.
   */
  suppliedNumber?: string;
}

@Injectable()
export class DocumentNumbersService {
  constructor(private readonly prisma: PrismaService) {}

  async draft(
    documentType: string,
    ctx: ResolutionContext,
  ): Promise<DraftResult> {
    const template = await this.findActiveTemplate(documentType);
    const config = template.counterConfig as unknown as CounterConfig;
    const now = new Date();
    const periodKey = counterPeriodKey(
      config,
      now,
      await readNumberingYearStart(this.prisma),
    );

    const counter = await this.prisma.documentNumberCounter.findUnique({
      where: { templateId_periodKey: { templateId: template.id, periodKey } },
      select: { currentValue: true },
    });

    const nextValue = (counter?.currentValue ?? 0) + 1;
    const resolvedSegments = await this.resolveSegments(
      template.segments as unknown as Segment[],
      ctx,
      nextValue,
      config.padding,
      now,
      yearPrinted(config, periodKey),
    );
    const previewNumber = resolvedSegments.join(template.separator);

    await this.prisma.documentNumberLog.create({
      data: {
        id: randomUUID(),
        templateId: template.id,
        generatedNumber: previewNumber,
        documentType: template.documentType,
        userId: ctx.userId,
        isDraft: true,
      },
    });

    return { previewNumber, isDraft: true, templateId: template.id };
  }

  /**
   * Số lớn nhất ĐANG DÙNG THẬT trong kỳ, đọc thẳng từ bảng nghiệp vụ.
   *
   * Bộ đếm không phải nguồn sự thật duy nhất: di trú, cấp mã hàng loạt và seed đều ghi
   * thẳng vào cột mã, để bộ đếm tụt lại phía sau. Không dò lại thì lần cấp số kế tiếp rơi
   * trúng mã đã có → cột mã là @unique → P2002 → người dùng thấy "Internal server error".
   *
   * HAI mẫu tìm, vì dữ liệu đang mang HAI định dạng:
   *   • `2026-9895`     — định dạng hiện hành (năm-stt)
   *   • `DT-2026-00001` — định dạng cũ còn sót lại
   *
   * Trước 25/08/2026 chỗ này chỉ có mẫu `%-2026-%` (viết cho định dạng cũ) và nằm riêng
   * trong `commitWithTx`, còn `commit` thì không có gì. Hệ quả: lưới lặng lẽ trả 0 với mọi
   * đơn thư, bỏ sót 770/853 vụ án và 710/838 vụ việc; bộ đếm đơn thư kỳ 2026 tụt 1.247 số
   * mà không ai thấy, tới khi cán bộ không lưu được đơn thư nào trong ngày đầu vận hành
   * thử. Nay dùng CHUNG một hàm cho cả hai đường — hai bản sao là cách lỗi đó sống sót.
   */
  private async dbMaxTrongKy(
    tx: {
      $queryRaw: <T>(
        strings: TemplateStringsArray,
        ...values: unknown[]
      ) => Promise<T>;
    },
    documentType: string,
    periodKey: string,
  ): Promise<number | null> {
    const prefixLike = `${periodKey}-%`;
    const middleLike = `%-${periodKey}-%`;
    if (documentType === 'INCIDENT') {
      const r = await tx.$queryRaw<Array<{ max_suffix: number | null }>>`
        SELECT COALESCE(MAX(CAST(SUBSTRING(code FROM '[0-9]+$') AS INTEGER)), 0) AS max_suffix
        FROM incidents
        WHERE code LIKE ${prefixLike} OR code LIKE ${middleLike}`;
      return Number(r?.[0]?.max_suffix ?? 0);
    }
    if (documentType === 'CASE') {
      const r = await tx.$queryRaw<Array<{ max_suffix: number | null }>>`
        SELECT COALESCE(MAX(CAST(SUBSTRING("caseCode" FROM '[0-9]+$') AS INTEGER)), 0) AS max_suffix
        FROM cases
        WHERE "caseCode" LIKE ${prefixLike} OR "caseCode" LIKE ${middleLike}`;
      return Number(r?.[0]?.max_suffix ?? 0);
    }
    if (documentType === 'PETITION') {
      const r = await tx.$queryRaw<Array<{ max_suffix: number | null }>>`
        SELECT COALESCE(MAX(CAST(SUBSTRING(stt FROM '[0-9]+$') AS INTEGER)), 0) AS max_suffix
        FROM petitions
        WHERE stt LIKE ${prefixLike} OR stt LIKE ${middleLike}`;
      return Number(r?.[0]?.max_suffix ?? 0);
    }
    if (documentType === 'WARD_ASSIGNMENT') {
      const r = await tx.$queryRaw<Array<{ max_suffix: number | null }>>`
        SELECT COALESCE(MAX(CAST(SUBSTRING(code FROM '[0-9]+$') AS INTEGER)), 0) AS max_suffix
        FROM ward_assignments
        WHERE code LIKE ${prefixLike} OR code LIKE ${middleLike}`;
      return Number(r?.[0]?.max_suffix ?? 0);
    }
    // Loại hồ sơ không có bảng mã đối chiếu → bộ đếm là nguồn sự thật duy nhất.
    return null;
  }

  async commit(
    documentType: string,
    ctx: ResolutionContext,
    options: CommitOptions = {},
  ): Promise<CommitResult> {
    const template = await this.findActiveTemplate(documentType);
    const config = template.counterConfig as unknown as CounterConfig;
    // ONE instant for the period of the counter and for the date printed in the number: two clock reads around
    // midnight could count in one year and print the other.
    const now = new Date();
    const periodKey = counterPeriodKey(
      config,
      now,
      await readNumberingYearStart(this.prisma),
    );

    // Pre-resolve FORMULA segments outside transaction (reduces lock hold time)
    const formulaValues = await this.preResolveFormulas(
      template.segments as unknown as Segment[],
      ctx,
      undefined,
      now,
    );

    let logId = '';

    const number = await this.prisma.$transaction(async (tx) => {
      // Cold-start upsert — insert counter row if not exists
      await tx.$executeRaw`
        INSERT INTO "document_number_counters" (id, "templateId", "periodKey", "currentValue", "updatedAt")
        VALUES (gen_random_uuid(), ${template.id}, ${periodKey}, 0, NOW())
        ON CONFLICT ("templateId", "periodKey") DO NOTHING`;

      // Acquire row-level lock
      await tx.$queryRaw`
        SELECT id FROM "document_number_counters"
        WHERE "templateId" = ${template.id} AND "periodKey" = ${periodKey}
        FOR UPDATE`;

      const counter = await tx.documentNumberCounter.findUnique({
        where: { templateId_periodKey: { templateId: template.id, periodKey } },
        select: { currentValue: true },
      });

      let nextValue = (counter?.currentValue ?? 0) + 1;

      // Cùng lưới chống lệch với `commitWithTx` — endpoint POST /document-numbers/commit đi
      // qua đây, và trước 25/08/2026 nó không có lớp bảo vệ nào.
      const dbMax = await this.dbMaxTrongKy(
        tx,
        template.documentType,
        periodKey,
      );
      if (dbMax != null && dbMax >= nextValue) {
        nextValue = dbMax + 1;
      }

      if (nextValue > config.maxValue) {
        if (config.resetPeriod === 'MAX_NUMBER') {
          nextValue = config.minValue;
        } else {
          throw new BadRequestException(
            `Đã hết số trong kỳ này (${periodKey}). Liên hệ admin để reset counter.`,
          );
        }
      }

      // Render number with locked counter value
      const renderedSegments = this.renderSegments(
        template.segments as unknown as Segment[],
        formulaValues,
        nextValue,
        config.padding,
        yearPrinted(config, periodKey),
      );
      const generatedNumber = renderedSegments.join(template.separator);

      await tx.documentNumberCounter.update({
        where: { templateId_periodKey: { templateId: template.id, periodKey } },
        data: { currentValue: nextValue, updatedAt: new Date() },
      });

      const log = await tx.documentNumberLog.create({
        data: {
          templateId: template.id,
          generatedNumber,
          documentType: template.documentType,
          documentId: options.documentId ?? null,
          userId: ctx.userId,
          isDraft: false,
        },
      });
      logId = log.id;

      return generatedNumber;
    });

    return {
      number,
      logId,
      changed:
        options.draftPreview !== undefined && options.draftPreview !== number,
    };
  }

  async commitWithTx(
    documentType: string,
    ctx: ResolutionContext,
    tx: Prisma.TransactionClient,
    options: CommitOptions = {},
  ): Promise<CommitResult> {
    const template = await this.findActiveTemplate(documentType);
    const config = template.counterConfig as unknown as CounterConfig;
    // ONE instant for the period and for the printed date (see `commit`).
    const now = new Date();
    const periodKey = counterPeriodKey(
      config,
      now,
      await readNumberingYearStart(tx),
    );

    const formulaValues = await this.preResolveFormulas(
      template.segments as unknown as Segment[],
      ctx,
      tx,
      now,
    );

    await tx.$executeRaw`
      INSERT INTO "document_number_counters" (id, "templateId", "periodKey", "currentValue", "updatedAt")
      VALUES (gen_random_uuid(), ${template.id}, ${periodKey}, 0, NOW())
      ON CONFLICT ("templateId", "periodKey") DO NOTHING`;

    await tx.$queryRaw`
      SELECT id FROM "document_number_counters"
      WHERE "templateId" = ${template.id} AND "periodKey" = ${periodKey}
      FOR UPDATE`;

    const counter = await tx.documentNumberCounter.findUnique({
      where: { templateId_periodKey: { templateId: template.id, periodKey } },
      select: { currentValue: true },
    });

    let nextValue = (counter?.currentValue ?? 0) + 1;

    // v0.66.2 defensive fix: detect counter drift vs actual DB max.
    // Seed scripts can insert records with codes bypassing commitWithTx,
    // leaving counter behind → P2002 unique constraint on save.
    // Re-sync once per commit. Hard-coded for the 2 high-traffic types
    // (INCIDENT, CASE); add new branches as new types adopt this counter.
    const dbMax = await this.dbMaxTrongKy(tx, template.documentType, periodKey);
    if (dbMax != null && dbMax >= nextValue) {
      nextValue = dbMax + 1;
    }

    // Manual numbers share the same unique namespace as automatic numbers. Keep
    // the counter lock for the whole transaction and advance it to a supplied
    // number in the current period. This closes the race where an automatic
    // create could otherwise allocate the same number before the manual insert
    // commits. Custom/legacy formats still consume one sequence value so every
    // creator remains serialized behind this lock.
    const suppliedNumber = options.suppliedNumber?.trim();
    if (suppliedNumber) {
      const belongsToPeriod =
        suppliedNumber.startsWith(`${periodKey}-`) ||
        suppliedNumber.includes(`-${periodKey}-`);
      const suffix = suppliedNumber.match(/(\d+)$/)?.[1];
      const suppliedValue = belongsToPeriod && suffix ? Number(suffix) : null;
      if (
        suppliedValue != null &&
        Number.isSafeInteger(suppliedValue) &&
        suppliedValue >= nextValue
      ) {
        nextValue = suppliedValue;
      }
    }

    if (nextValue > config.maxValue) {
      if (config.resetPeriod === 'MAX_NUMBER') {
        nextValue = config.minValue;
      } else {
        throw new BadRequestException(
          `Đã hết số trong kỳ này (${periodKey}). Liên hệ admin để reset counter.`,
        );
      }
    }

    const renderedSegments = this.renderSegments(
      template.segments as unknown as Segment[],
      formulaValues,
      nextValue,
      config.padding,
      yearPrinted(config, periodKey),
    );
    const number = suppliedNumber || renderedSegments.join(template.separator);

    await tx.documentNumberCounter.update({
      where: { templateId_periodKey: { templateId: template.id, periodKey } },
      data: { currentValue: nextValue, updatedAt: new Date() },
    });

    const log = await tx.documentNumberLog.create({
      data: {
        templateId: template.id,
        generatedNumber: number,
        documentType: template.documentType,
        documentId: options.documentId ?? null,
        userId: ctx.userId,
        isDraft: false,
      },
    });

    return {
      number,
      logId: log.id,
      changed:
        options.draftPreview !== undefined && options.draftPreview !== number,
    };
  }

  async preview(
    templateId: string,
    ctx: ResolutionContext,
  ): Promise<{ previewNumber: string }> {
    const template = await this.prisma.documentNumberTemplate.findFirst({
      where: { id: templateId, isActive: true },
    });
    if (!template)
      throw new NotFoundException(`Template not found: ${templateId}`);

    const config = template.counterConfig as unknown as CounterConfig;
    const now = new Date();
    const periodKey = counterPeriodKey(
      config,
      now,
      await readNumberingYearStart(this.prisma),
    );

    const counter = await this.prisma.documentNumberCounter.findUnique({
      where: { templateId_periodKey: { templateId: template.id, periodKey } },
      select: { currentValue: true },
    });

    const nextValue = (counter?.currentValue ?? 0) + 1;
    const resolvedSegments = await this.resolveSegments(
      template.segments as unknown as Segment[],
      ctx,
      nextValue,
      config.padding,
      now,
      yearPrinted(config, periodKey),
    );

    return { previewNumber: resolvedSegments.join(template.separator) };
  }

  async buildCtx(userId: string): Promise<ResolutionContext> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, workId: true, username: true, departmentId: true },
    });
    return {
      userId,
      workId: user?.workId ?? undefined,
      username: user?.username ?? undefined,
      departmentId: user?.departmentId ?? undefined,
    };
  }

  async getLog(logId: string): Promise<{ id: string; userId: string } | null> {
    return this.prisma.documentNumberLog.findUnique({
      where: { id: logId },
      select: { id: true, userId: true },
    });
  }

  async updateLogDocumentId(logId: string, documentId: string): Promise<void> {
    await this.prisma.documentNumberLog.update({
      where: { id: logId },
      data: { documentId },
    });
  }

  async resetCounter(templateId: string): Promise<void> {
    const template = await this.prisma.documentNumberTemplate.findFirst({
      where: { id: templateId },
    });
    if (!template)
      throw new NotFoundException(`Template not found: ${templateId}`);

    const config = template.counterConfig as unknown as CounterConfig;
    const periodKey = counterPeriodKey(
      config,
      new Date(),
      await readNumberingYearStart(this.prisma),
    );

    await this.prisma.documentNumberCounter.update({
      where: { templateId_periodKey: { templateId, periodKey } },
      data: { currentValue: 0, resetAt: new Date() },
    });
  }

  async getStats(templateId: string): Promise<{
    current: number;
    next: number;
    min: number;
    max: number;
    periodKey: string;
  }> {
    const template = await this.prisma.documentNumberTemplate.findFirst({
      where: { id: templateId },
    });
    if (!template)
      throw new NotFoundException(`Template not found: ${templateId}`);

    const config = template.counterConfig as unknown as CounterConfig;
    const periodKey = counterPeriodKey(
      config,
      new Date(),
      await readNumberingYearStart(this.prisma),
    );

    const counter = await this.prisma.documentNumberCounter.findUnique({
      where: { templateId_periodKey: { templateId, periodKey } },
      select: { currentValue: true },
    });

    const current = counter?.currentValue ?? 0;
    return {
      current,
      next: current + 1,
      min: config.minValue,
      max: config.maxValue,
      periodKey,
    };
  }

  // ─── Template CRUD ─────────────────────────────────────────────

  getTemplates() {
    return this.prisma.documentNumberTemplate.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  createTemplate(dto: CreateTemplateDto, userId: string) {
    // Cast required: segments/counterConfig are typed DTO classes, but Prisma stores them as Json.
    // TypeScript can't reconcile the two types; Prisma runtime ignores any unexpected extra fields.
    return this.prisma.documentNumberTemplate.create({
      data: {
        ...(withoutYearStart(
          dto,
        ) as unknown as Prisma.DocumentNumberTemplateUncheckedCreateInput),
        createdById: userId,
      },
    });
  }

  async updateTemplate(id: string, dto: UpdateTemplateDto) {
    const existing = await this.prisma.documentNumberTemplate.findFirst({
      where: { id },
    });
    if (!existing) throw new NotFoundException(`Template not found: ${id}`);
    // Same Json column cast — see createTemplate comment above.
    return this.prisma.documentNumberTemplate.update({
      where: { id },
      data: withoutYearStart(
        dto,
      ) as unknown as Prisma.DocumentNumberTemplateUncheckedUpdateInput,
    });
  }

  async deleteTemplate(id: string) {
    const existing = await this.prisma.documentNumberTemplate.findFirst({
      where: { id },
    });
    if (!existing) throw new NotFoundException(`Template not found: ${id}`);
    return this.prisma.documentNumberTemplate.delete({ where: { id } });
  }

  async getLogs(filter: GetLogsFilter) {
    const where: Prisma.DocumentNumberLogWhereInput = {};
    if (filter.templateId) where.templateId = filter.templateId;
    if (filter.userId) where.userId = filter.userId;
    if (filter.fromDate || filter.toDate) {
      where.createdAt = {
        ...(filter.fromDate ? { gte: filter.fromDate } : {}),
        ...(filter.toDate ? { lte: filter.toDate } : {}),
      };
    }

    const [items, total] = await Promise.all([
      this.prisma.documentNumberLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.prisma.documentNumberLog.count({ where }),
    ]);

    return { items, total, page: filter.page, pageSize: filter.pageSize };
  }

  // ─── Private helpers ───────────────────────────────────────────

  private async findActiveTemplate(documentType: string) {
    const template = await this.prisma.documentNumberTemplate.findFirst({
      where: { documentType, isActive: true },
    });
    if (!template) {
      throw new NotFoundException(
        `No active template for documentType: ${documentType}`,
      );
    }
    return template;
  }

  private async preResolveFormulas(
    segments: Segment[],
    ctx: ResolutionContext,
    prismaArg: Prisma.TransactionClient | undefined,
    now: Date,
  ): Promise<Map<number, Date | string | number>> {
    const db = prismaArg ?? this.prisma;
    const resolved = new Map<number, Date | string | number>();
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.type === 'FORMULA' && seg.source) {
        resolved.set(i, await resolveSource(seg.source, ctx, db, now));
      }
    }
    return resolved;
  }

  private renderSegments(
    segments: Segment[],
    formulaValues: Map<number, Date | string | number>,
    counterValue: number,
    padding: number,
    numberingYear: number | undefined,
  ): string[] {
    return segments.map((seg, i) => {
      if (seg.type === 'LITERAL') return seg.value ?? '';
      if (seg.type === 'COUNTER')
        return String(counterValue).padStart(padding, '0');
      if (seg.type === 'FORMULA') {
        const raw = formulaValues.get(i);
        if (raw === undefined) return '';
        // Only the clock prints the numbering year; a date read from a record keeps its own calendar year.
        return formatValue(raw, seg.pattern ?? '', {
          numberingYear: seg.source === 'NOW' ? numberingYear : undefined,
        });
      }
      return '';
    });
  }

  private async resolveSegments(
    segments: Segment[],
    ctx: ResolutionContext,
    counterValue: number,
    padding: number,
    now: Date,
    numberingYear: number | undefined,
  ): Promise<string[]> {
    const formulaValues = await this.preResolveFormulas(
      segments,
      ctx,
      undefined,
      now,
    );
    return this.renderSegments(
      segments,
      formulaValues,
      counterValue,
      padding,
      numberingYear,
    );
  }
}

/**
 * The year a yearly counter prints for the clock (`NOW` with YYYY/YY): the year of its period, so the number and
 * the counter never disagree (15/12/2026 counts in 2027 and prints 2027). Other periods print the calendar year.
 */
/**
 * The numbering year begins on the ONE setting `NAM_DANH_SO_BAT_DAU` (16/12/2026). A `yearStartsOn` a template still
 * carries (from the hotfix of that day, or sent by a screen still cached in a browser) is accepted by the DTO and not
 * stored, so no second place can say something else.
 */
function withoutYearStart<T extends { counterConfig?: object }>(dto: T): T {
  if (!dto.counterConfig || !('yearStartsOn' in dto.counterConfig)) return dto;
  const rest = { ...(dto.counterConfig as Record<string, unknown>) };
  delete rest.yearStartsOn;
  return { ...dto, counterConfig: rest };
}

function yearPrinted(
  config: CounterConfig,
  periodKey: string,
): number | undefined {
  return config.resetPeriod === 'YEARLY' ? Number(periodKey) : undefined;
}
