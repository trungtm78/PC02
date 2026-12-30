import { UseInterceptors } from '@nestjs/common';
import { CaseGraphAccessInterceptor } from '../reports/graph-access/case-graph-access.interceptor';
import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CalendarService } from './calendar.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { IsOptional, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

class QueryCalendarDto {
  @IsOptional()
  @IsInt()
  @Min(2000)
  @Max(2100)
  @Type(() => Number)
  year?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  @Type(() => Number)
  month?: number;
}

@UseInterceptors(CaseGraphAccessInterceptor)
@Controller('calendar')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CalendarController {
  constructor(private readonly calendarService: CalendarService) {}

  // GET /api/v1/calendar/events?year=&month=
  // PR 1: changed subject from 'Case' to 'Calendar' to align with new permission resource.
  // Permission seed grants Calendar:read to ADMIN + INVESTIGATOR + SECRETARY roles.
  @Get('events')
  @RequirePermissions({ action: 'read', subject: 'Calendar' })
  getEvents(
    @Query() query: QueryCalendarDto,
    @Req() req: { dataScope?: DataScope | null },
  ) {
    return this.calendarService.getEvents(
      req.dataScope,
      query.year,
      query.month,
    );
  }
}
