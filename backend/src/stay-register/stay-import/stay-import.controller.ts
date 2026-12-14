import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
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
import { ConfirmStayImportDto } from '../dto/confirm-stay-import.dto';
import { registerSubjectOf } from '../stay-entry-query.service';
import type { Observable } from 'rxjs';
import { STAY_IMPORT_ERROR, STAY_IMPORT_MAX_BYTES } from './stay-import.codes';
import { StayImportPreviewThrottleGuard } from './stay-import-preview-throttle.guard';
import { StayImportConfirmService } from './stay-import.confirm';
import { StayImportReportService } from './stay-import.report';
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
    private readonly confirmation: StayImportConfirmService,
    private readonly reports: StayImportReportService,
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
  @UseGuards(StayImportPreviewThrottleGuard)
  @UseInterceptors(StayImportUploadInterceptor)
  async preview(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('sheet') sheet: unknown,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
    @Body('register') register?: unknown,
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
        register: REGISTERS.find((known) => known === register),
      },
      {
        actorId: user.id,
        scope: req.dataScope,
        importable: await this.importable(user.id),
      },
    );
  }

  /**
   * L4 step 3 (BR-14; AC-60, AC-62, AC-63): the rows of the preview written in one transaction, each duplicate row as
   * the person chose. The registers the person holds `import` of are checked again inside the transaction.
   */
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister()
  confirm(
    @Body() body: ConfirmStayImportDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    if (req.dataScope === undefined)
      throw new ForbiddenException('Insufficient permissions');
    return this.confirmation.confirm(
      { previewId: body.previewId, choices: body.choices },
      {
        actor: {
          id: user.id,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        },
        scope: req.dataScope,
      },
    );
  }

  /**
   * AC-65: the file the person sent, with the column "Lỗi" on the rows the preview found fault with. The file is sent
   * again (the server keeps no copy of an upload) and must be the one the preview was made from.
   */
  @Post('preview/:token/errors')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister()
  @UseInterceptors(StayImportUploadInterceptor)
  async errorFile(
    @Param('token') token: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: { id: string },
    @Res() res: Response,
  ): Promise<void> {
    const built = await this.reports.errorFile(token, user.id, {
      buffer: file?.buffer ?? Buffer.alloc(0),
      fileName: file ? uploadedFileName(file.originalname) : '',
    });
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="loi.xlsx"; filename*=UTF-8''${encodeURIComponent(built.fileName)}`,
    );
    res.send(built.buffer);
  }

  /** AC-65, AC-99: the imports of the registers the person may import into, within their scope. */
  @Get('batches')
  @ofEitherRegister()
  async batches(@CurrentUser() user: { id: string }) {
    return {
      items: await this.reports.history(
        user.id,
        await this.importable(user.id),
      ),
    };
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
