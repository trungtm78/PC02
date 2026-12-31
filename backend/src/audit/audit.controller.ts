import { homNayVN, MUI_GIO_VN } from '../common/utils/thoi-gian-vn.util';
import type { AuthUser } from '../auth/interfaces/auth-user.interface';
import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  Req,
  Res,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AUDIT_ACTION_LABEL, AUDIT_SUBJECT_LABEL } from './audit-labels';
import { AuditService, personName } from './audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { QueryAuditLogsDto } from './dto/query-audit-logs.dto';

@Controller('audit-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions({ action: 'read', subject: 'AuditLog' })
  async findAll(@Query() query: QueryAuditLogsDto, @Req() req: Request) {
    return this.auditService.findAll(
      {
        action: query.action,
        userId: query.userId,
        subjectId: query.subjectId,
        subject: query.subject,
        search: query.search,
        tk: query.tk,
        // v0.29 fix: normalize date-only input để dateTo `2026-05-20` cover hết ngày.
        dateFrom: query.dateFrom
          ? normalizeStartOfDay(query.dateFrom)
          : undefined,
        dateTo: query.dateTo ? normalizeEndOfDay(query.dateTo) : undefined,
        limit: query.limit,
        offset: query.offset,
      },
      (req.user as AuthUser)?.id,
    );
  }

  // v0.29: detail endpoint — returns raw sanitized metadata for modal view.
  @Get('actions')
  @RequirePermissions({ action: 'read', subject: 'AuditLog' })
  async actions(@Req() req: Request): Promise<string[]> {
    return this.auditService.distinctActions((req.user as AuthUser)?.id);
  }

  @Get('subjects')
  @RequirePermissions({ action: 'read', subject: 'AuditLog' })
  async subjects(@Req() req: Request): Promise<string[]> {
    return this.auditService.distinctSubjects((req.user as AuthUser)?.id);
  }

  // v0.29: streaming CSV export with formula sanitization + 10k cap.
  @Get('export.csv')
  @RequirePermissions({ action: 'read', subject: 'AuditLog' })
  async exportCsv(
    @Query() query: QueryAuditLogsDto,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const userId = (req.user as AuthUser)?.id;
    const ipAddress = req.ip;
    const userAgent = req.headers['user-agent'];

    const { data } = await this.auditService.findAll(
      {
        action: query.action,
        userId: query.userId,
        subjectId: query.subjectId,
        subject: query.subject,
        search: query.search,
        // Xuất CSV áp CÙNG thẻ như danh sách — bỏ thẻ là tệp chứa bản ghi màn không hiện.
        tk: query.tk,
        dateFrom: query.dateFrom
          ? normalizeStartOfDay(query.dateFrom)
          : undefined,
        dateTo: query.dateTo ? normalizeEndOfDay(query.dateTo) : undefined,
        limit: 10000,
        offset: 0,
        forExport: true,
      },
      (req.user as AuthUser)?.id,
    );

    // Audit-of-export: log this export action itself.
    await this.auditService.log({
      userId,
      action: 'AUDIT_LOG_EXPORTED',
      subject: 'AuditLog',
      metadata: { rowCount: data.length, filters: query as any },
      ipAddress,
      userAgent,
    });

    const filename = `audit-logs-${homNayVN()}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    // Stream header + rows.
    res.write('﻿'); // BOM for Excel UTF-8
    res.write(
      'Thời gian,Người thực hiện,Thao tác,Loại đối tượng,Đối tượng tác động,Số trường thay đổi,IP\n',
    );
    for (const row of data) {
      const user = row.user;
      const userName = user ? personName(user) : '';
      const changedCount = row.changedFields?.length ?? 0;
      const cols = [
        VN_DATE_TIME.format(new Date(row.createdAt)).replace(',', ''),
        userName,
        AUDIT_ACTION_LABEL[row.action] ?? row.action,
        AUDIT_SUBJECT_LABEL[row.subject ?? ''] ?? row.subject ?? '',
        row.subjectName ?? row.subjectId ?? '',
        String(changedCount),
        row.ipAddress ?? '',
      ].map(sanitizeCsvCell);
      res.write(cols.join(',') + '\n');
    }
    res.end();
  }

  @Get(':id')
  @RequirePermissions({ action: 'read', subject: 'AuditLog' })
  async findById(@Param('id') id: string, @Req() req: Request) {
    const row = await this.auditService.findById(
      id,
      (req.user as AuthUser)?.id,
    );
    if (!row) throw new NotFoundException('Audit log not found');
    return row;
  }
}

/** `31/12/2026 06:06:24`, in Vietnam whatever the server's time zone is: what the screen shows. */
const VN_DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: MUI_GIO_VN,
  dateStyle: 'short',
  timeStyle: 'medium',
});

/**
 * A day chosen on the screen is a day in Vietnam (UTC+7, no summer time): "2026-05-20" starts at
 * "2026-05-19T17:00:00.000Z". A value that already has a time is kept.
 */
function normalizeStartOfDay(input: string): Date {
  return new Date(input.length <= 10 ? `${input}T00:00:00.000+07:00` : input);
}

/**
 * The last moment of that day in Vietnam, so that "đến ngày" includes the whole day.
 */
function normalizeEndOfDay(input: string): Date {
  return new Date(input.length <= 10 ? `${input}T23:59:59.999+07:00` : input);
}

/**
 * v0.29: Sanitize CSV cell to prevent Excel formula injection.
 * OWASP: cells starting with =/+/-/@/tab/CR/LF can execute formulas in Excel/Sheets.
 * Strategy: prefix with single quote `'` + quote-escape.
 */
function sanitizeCsvCell(value: string): string {
  if (value == null) return '';
  const str = String(value);
  // Formula injection prefix sanitization
  const safe = /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  // CSV escape: quote field if contains comma, quote, or newline
  if (/[",\n\r]/.test(safe)) {
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  return safe;
}
