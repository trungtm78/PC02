import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  PayloadTooLargeException,
  Post,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { StayRegisterKind } from '@prisma/client';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { RequireAnyPermissions } from '../../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import type { ScopedRequest } from '../../auth/interfaces/scoped-request.interface';
import { CaseGovernanceService } from '../../cases/governance/case-governance.service';
import { uploadedFileName } from '../../documents/document-upload-policy';
import { FeatureFlag } from '../../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../../feature-flags/guards/feature-flag.guard';
import { PrismaService } from '../../prisma/prisma.service';
import { registerSubjectOf } from '../stay-entry-query.service';
import type { Observable } from 'rxjs';
import { STAY_IMPORT_ERROR, STAY_IMPORT_MAX_BYTES } from './stay-import.codes';
import { refuse } from './stay-import.file';
import { StayImportPreviewService } from './stay-import.preview';
import {
  TEMPLATE_FILE_NAME,
  XLSX_CONTENT_TYPE,
  buildImportTemplate,
} from './template';

const ofEitherRegister = () =>
  RequireAnyPermissions(
    { action: 'import', subject: 'SuspensionEntry' },
    { action: 'import', subject: 'DiscontinuationEntry' },
  );

/** The upload parser of the preview: memory only, one file, a cap above the import's 5 MB. */
const Upload = FileInterceptor('file', {
  storage: memoryStorage(),
  limits: { fileSize: STAY_IMPORT_MAX_BYTES * 4, files: 1 },
});

/**
 * The upload parser, with a file over its cap answered as the import answers a file over 5 MB
 * (`STAY_IMPORT_FILE_TOO_LARGE`), never as a bare 413 the dialog cannot word.
 */
@Injectable()
export class StayImportUploadInterceptor implements NestInterceptor {
  private readonly inner: NestInterceptor = new Upload();

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    try {
      return await this.inner.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException)
        refuse(STAY_IMPORT_ERROR.FILE_TOO_LARGE, {
          maxBytes: STAY_IMPORT_MAX_BYTES,
        });
      throw error;
    }
  }
}

const REGISTERS: readonly StayRegisterKind[] = [
  'SUSPENSION',
  'DISCONTINUATION',
];

/**
 * The Excel import of the stay registers. The template holds the sheets of both registers, so whoever may import into
 * either one may download it and send a file; whether a sheet may be imported is checked against its register when the
 * file comes in.
 */
@Controller('stay-register/import')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayImportController {
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly previews: StayImportPreviewService,
    private readonly prisma: PrismaService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** AC-56: the three sheets with the owner's two header rows and merged ranges, and the "Phân loại" list. */
  @Get('template')
  @ofEitherRegister()
  async template(@Res() res: Response): Promise<void> {
    const buffer = await buildImportTemplate();
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${TEMPLATE_FILE_NAME}"`,
    );
    res.send(buffer);
  }

  /**
   * L4 steps 1–2 (AC-57 to AC-59, AC-64): the file read row by row, nothing written to the registers; the preview is
   * stored and its id is the token of the confirmation. The upload cap is above the import's 5 MB so that a larger file
   * is refused by the import, with its code, rather than by the upload parser.
   */
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister()
  @UseInterceptors(StayImportUploadInterceptor)
  async preview(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('sheet') sheet: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    // The scope the request interceptor resolved (null: an administrator). Without one the request is refused: the
    // record helpers read "no scope" as "no restriction".
    if (req.dataScope === undefined)
      throw new ForbiddenException('Insufficient permissions');
    return this.previews.preview(
      {
        buffer: file?.buffer ?? Buffer.alloc(0),
        fileName: file ? uploadedFileName(file.originalname) : '',
        sheet: typeof sheet === 'string' ? sheet : null,
      },
      {
        actorId: user.id,
        scope: req.dataScope,
        importable: await this.importable(user.id),
      },
    );
  }

  /** The registers the person holds the `import` permission of (the guard only saw "either register"). */
  private async importable(userId: string): Promise<StayRegisterKind[]> {
    const held = await Promise.all(
      REGISTERS.map((register) =>
        this.governance.hasEntityPermission(
          this.prisma,
          userId,
          registerSubjectOf(register),
          'import',
        ),
      ),
    );
    return REGISTERS.filter((_, i) => held[i]);
  }
}
