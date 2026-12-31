import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { AuthUser } from '../auth/interfaces/auth-user.interface';
import { SaveUserDataAccessDto } from './dto/save-user-data-access.dto';
import { UserDataAccessService } from './user-data-access.service';

/** Reading the setting asks for the same permission as changing it (SPEC BR-16). */
@Controller('admin/users/:id/data-access')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions({ action: 'write', subject: 'User' })
export class UserDataAccessController {
  constructor(private readonly dataAccess: UserDataAccessService) {}

  @Get()
  read(@Param('id') id: string) {
    return this.dataAccess.read(id);
  }

  @Put()
  save(
    @Param('id') id: string,
    @Body() dto: SaveUserDataAccessDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.dataAccess.save(id, dto, user.id, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }
}

/** Who holds such access, for the list of people. Asks for the same permission as the setting itself. */
@Controller('admin/data-access-holders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions({ action: 'write', subject: 'User' })
export class DataAccessHoldersController {
  constructor(private readonly dataAccess: UserDataAccessService) {}

  @Get()
  list() {
    return this.dataAccess.holders();
  }
}
