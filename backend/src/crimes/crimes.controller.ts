import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CrimesService, type CrimeEditActor } from './crimes.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { QueryCrimesDto } from './dto/query-crimes.dto';
import { UpdateCrimeDefaultSeverityDto } from './dto/update-crime-default-severity.dto';

// Master tội danh BLHS 2015 — mọi user đã đăng nhập đọc được; chỉ mức mặc định theo điều luật sửa được, bằng quyền sửa Danh mục.
@Controller('crimes')
@UseGuards(JwtAuthGuard)
export class CrimesController {
  constructor(private readonly crimesService: CrimesService) {}

  @Get()
  findAll(@Query() query: QueryCrimesDto) {
    return this.crimesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.crimesService.findOne(id);
  }

  /** Sets or clears (`null`) the default gravity of one article; the same permission as editing a directory item. */
  @Patch(':id/default-severity')
  @UseGuards(PermissionsGuard)
  @RequirePermissions({ action: 'write', subject: 'Directory' })
  updateDefaultSeverity(
    @Param('id') id: string,
    @Body() dto: UpdateCrimeDefaultSeverityDto,
    @CurrentUser() user: { id: string },
    @Req() req: Request,
  ) {
    const actor: CrimeEditActor = {
      id: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    };
    return this.crimesService.updateDefaultSeverity(
      id,
      dto.defaultSeverity,
      actor,
    );
  }
}
