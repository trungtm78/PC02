import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import type { AuthUser } from '../../auth/interfaces/auth-user.interface';
import type { ScopedRequest } from '../../auth/interfaces/scoped-request.interface';
import { PetitionsService } from '../petitions.service';
import { CreatePetitionResultDto } from './dto/create-petition-result.dto';
import { QueryPetitionResultsDto } from './dto/query-petition-results.dto';
import { PetitionResultService } from './petition-result.service';

/** The processing results of one petition. No route changes or removes an entry: a mistake is followed by a new one. */
@Controller('petitions/:id/results')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PetitionResultController {
  constructor(
    private readonly petitions: PetitionsService,
    private readonly results: PetitionResultService,
  ) {}

  @Get()
  @RequirePermissions({ action: 'read', subject: 'Petition' })
  async list(
    @Param('id') id: string,
    @Query() query: QueryPetitionResultsDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    await this.petitions.assertMayOpen(id, req.dataScope, user.id);
    return this.results.list(id, query);
  }

  @Post()
  @RequireAnyPermissions(
    { action: 'edit', subject: 'Petition' },
    { action: 'reportResult', subject: 'Petition' },
  )
  report(
    @Param('id') id: string,
    @Body() dto: CreatePetitionResultDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.results.report(id, dto, user.id, req.dataScope, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }
}
