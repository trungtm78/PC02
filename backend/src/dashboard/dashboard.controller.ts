import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/interfaces/auth-user.interface';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';

@Controller('dashboard')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  // GET /api/v1/dashboard/stats
  @Get('stats')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getStats(@Req() req: ScopedRequest, @CurrentUser() user: AuthUser) {
    return this.dashboardService.getStats(req.dataScope ?? null, user.id);
  }

  // GET /api/v1/dashboard/charts
  @Get('charts')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getCharts(@Req() req: ScopedRequest) {
    return this.dashboardService.getCharts(req.dataScope ?? null);
  }

  // GET /api/v1/dashboard/badge-counts
  // Huy hiệu ĐẾM THEO PHẠM VI: con số trên thanh menu phải khớp số dòng người ấy mở được.
  @Get('badge-counts')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getBadgeCounts(@Req() req: ScopedRequest, @CurrentUser() user: AuthUser) {
    return this.dashboardService.getBadgeCounts(req.dataScope ?? null, user.id);
  }
}
