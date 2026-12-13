import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { RequireAnyPermissions } from '../../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { FeatureFlag } from '../../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../../feature-flags/guards/feature-flag.guard';
import {
  TEMPLATE_FILE_NAME,
  XLSX_CONTENT_TYPE,
  buildImportTemplate,
} from './template';

/**
 * The Excel import of the stay registers. The template holds the sheets of both registers, so whoever may import into
 * either one may download it; whether a sheet may be imported is checked against its register when the file comes in.
 */
@Controller('stay-register/import')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayImportController {
  /** AC-56: the three sheets with the owner's two header rows and merged ranges, and the "Phân loại" list. */
  @Get('template')
  @RequireAnyPermissions(
    { action: 'import', subject: 'SuspensionEntry' },
    { action: 'import', subject: 'DiscontinuationEntry' },
  )
  async template(@Res() res: Response): Promise<void> {
    const buffer = await buildImportTemplate();
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${TEMPLATE_FILE_NAME}"`,
    );
    res.send(buffer);
  }
}
