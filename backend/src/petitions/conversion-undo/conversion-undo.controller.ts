import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import type { AuthUser } from '../../auth/interfaces/auth-user.interface';
import type { ScopedRequest } from '../../auth/interfaces/scoped-request.interface';
import { ConversionUndoService } from './conversion-undo.service';
import { UndoConversionDto } from './dto/undo-conversion.dto';

/** Taking back a conversion of a petition into a case or an incident: first what it would do, then doing it. */
@Controller('petitions/:id/undo-conversion')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ConversionUndoController {
  constructor(private readonly conversions: ConversionUndoService) {}

  @Get()
  @RequirePermissions({ action: 'edit', subject: 'Petition' })
  preview(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.conversions.preview(id, user.id, req.dataScope);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'edit', subject: 'Petition' })
  undo(
    @Param('id') id: string,
    @Body() dto: UndoConversionDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.conversions.undo(id, dto.reason, user.id, req.dataScope, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }
}
