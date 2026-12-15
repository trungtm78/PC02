import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
  ParseEnumPipe,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { CasesService } from './cases.service';
import { QueryDaXoaDto } from '../common/dto/query-da-xoa.dto';
import { DynamicExportService } from '../document-templates/dynamic-export.service';
import { ExportEntityDocumentsDto } from '../document-templates/dto/export-entity-documents.dto';
import { CasesJourneyService } from './cases-journey.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { DispatchGuard } from '../auth/guards/dispatch.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { IsCatalogValue } from '../common/validators/is-catalog-value.validator';
import { CreateCaseDto } from './dto/create-case.dto';
import { UpdateCaseDto } from './dto/update-case.dto';
import { QueryCasesDto } from './dto/query-cases.dto';
import { QueryCasesStatsDto } from './dto/query-cases-stats.dto';
import { XuatDanhSachVuAnDto } from './dto/xuat-danh-sach-vu-an.dto';
import { AssignCaseDto } from './dto/assign-case.dto';
import { DeleteCaseDto } from './dto/delete-case.dto'; // v0.31.0.2
import { RestoreCaseDto } from './dto/restore-case.dto'; // v0.32.0.0
import type { AuthUser } from '../auth/interfaces/auth-user.interface';
import { CaseType, LyDoTamDinhChiVuAn } from '@prisma/client';

class TdcBackfillDto {
  // PR-3 catalog: validate lý do TĐC vụ án qua danh mục (trước đây không có validation).
  @IsCatalogValue('LY_DO_TAM_DINH_CHI_VU_AN')
  lyDoTamDinhChiVuAn: LyDoTamDinhChiVuAn;
}

@Controller('cases')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CasesController {
  constructor(
    private readonly casesService: CasesService,
    private readonly casesJourneyService: CasesJourneyService,
    private readonly dynamicExport: DynamicExportService,
  ) {}

  @Post('export-document-batch')
  @Throttle({ default: { ttl: 60000, limit: 2 } })
  @RequirePermissions({ action: 'read', subject: 'Case' })
  async exportDocumentBatch(
    @Body() body: { caseIds: string[]; docTypes: string[]; caseType: CaseType },
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const ids = body?.caseIds;
    const codes = body?.docTypes;
    if (
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 100 ||
      ids.some((id) => typeof id !== 'string' || !id)
    ) {
      throw new BadRequestException('caseIds phải có từ 1 đến 100 mã hồ sơ');
    }
    if (
      !Array.isArray(codes) ||
      !codes.length ||
      codes.some((code) => typeof code !== 'string' || !code)
    ) {
      throw new BadRequestException(
        'docTypes phải có ít nhất một mẫu chứng từ',
      );
    }
    if (
      body.caseType !== CaseType.REGULAR &&
      body.caseType !== CaseType.UY_THAC_DIEU_TRA
    ) {
      throw new BadRequestException('caseType không hợp lệ');
    }
    await this.dynamicExport.exportBatchByCodes(
      'VU_AN',
      codes,
      ids,
      async (id) => {
        const loaded = await this.casesService.getById(
          id,
          req.dataScope,
          (req.user as AuthUser)?.id,
          'export',
        );
        const record =
          (loaded as { data?: { caseType?: CaseType } })?.data ?? loaded;
        if ((record as { caseType?: CaseType }).caseType !== body.caseType) {
          throw new NotFoundException(
            `Hồ sơ không thuộc loại ${body.caseType}`,
          );
        }
        return record;
      },
      user.id,
      res,
    );
  }

  // POST /api/v1/cases/:id/export-documents — xuất chứng từ động (gộp/zip) cho vụ án
  @Post(':id/export-documents')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @RequirePermissions({ action: 'read', subject: 'Case' })
  async exportDocuments(
    @Param('id') id: string,
    @Body() dto: ExportEntityDocumentsDto,
    @Req() req: ScopedRequest,
    @Res() res: Response,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    // getById trả {success,data:record} → unwrap để placeholder đọc đúng field (codex P1).
    const loaded = await this.casesService.getById(
      id,
      req.dataScope,
      (req.user as AuthUser)?.id,
      'export',
    ); // RBAC scope-checked
    const candidate = (loaded as { data?: unknown })?.data ?? loaded;
    const record =
      candidate && typeof candidate === 'object'
        ? (candidate as Record<string, unknown>)
        : {};
    await this.dynamicExport.exportEntityDocuments(
      'VU_AN',
      id,
      record,
      dto.templateIds,
      dto.mode ?? 'merged',
      user.id,
      dto.manualValues ?? {},
      res,
    );
  }

  // GET /api/v1/cases/export-templates — danh sách mẫu chứng từ động (VU_AN) cho picker xuất.
  // Quyền read Case (KHÔNG read Setting) để điều tra viên mở được popup xuất chứng từ.
  @Get('export-templates')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  listExportTemplates() {
    return this.dynamicExport.listExportableTemplates('VU_AN');
  }

  // GET /api/v1/cases/:id/export-readiness — trường còn thiếu để in per mẫu động (VU_AN).
  @Get(':id/export-readiness')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  async exportReadiness(@Param('id') id: string, @Req() req: ScopedRequest) {
    const loaded = await this.casesService.getById(
      id,
      req.dataScope,
      (req.user as AuthUser)?.id,
      'export',
    );
    const candidate = (loaded as { data?: unknown })?.data ?? loaded;
    const record =
      candidate && typeof candidate === 'object'
        ? (candidate as Record<string, unknown>)
        : {};
    return this.dynamicExport.getExportReadiness('VU_AN', record);
  }

  // GET /api/v1/cases — Danh sách vụ án (paginated + filtered)
  @Get()
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getList(@Query() query: QueryCasesDto, @Req() req: ScopedRequest) {
    return this.casesService.getList(
      query,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/stats — Counts by status, scoped to active non-status filters.
  // Used bởi <ListPageShell.StatusChips countsSource> (PR1/T15).
  //
  // Dedicated QueryCasesStatsDto (review fix): omits status/limit/offset/sort
  // → caller cannot silently pass params that get dropped. ValidationPipe
  // whitelist:true sẽ 400 nếu unknown field gửi qua.
  @Get('stats')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getStats(@Query() query: QueryCasesStatsDto, @Req() req: ScopedRequest) {
    return this.casesService.getStats(
      query,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/utdt-stats — F2 — UTDT chip counts grouped by computed
  // TrangThaiPhanHoi (4 states). Service forces caseType=UY_THAC_DIEU_TRA.
  // Returns { total, byTrangThai: { DA_PHAN_HOI, KHONG_THUC_HIEN_DUOC, QUA_HAN, CHUA_PHAN_HOI } }.
  @Get('utdt-stats')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getUtdtStats(@Query() query: QueryCasesStatsDto, @Req() req: ScopedRequest) {
    return this.casesService.getUtdtStats(
      query,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  @Get('name-suggestions')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  @Throttle({ default: { ttl: 60000, limit: 120 } })
  nameSuggestions(
    @Query('q') q: string,
    @Query('caseType', new ParseEnumPipe(CaseType)) caseType: CaseType,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.findNameSuggestions(
      q ?? '',
      caseType,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  @Get('duplicate-review')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  duplicateReview(
    @Query('name') name: string,
    @Query('caseType', new ParseEnumPipe(CaseType)) caseType: CaseType,
    @Query('excludeId') excludeId: string | undefined,
    @Query('decisionNumber') decisionNumber: string | undefined,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.findDuplicateCandidates(
      name ?? '',
      caseType,
      excludeId,
      req.dataScope,
      decisionNumber,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/export/danh-sach — Xuất Excel đúng bộ lọc + thứ tự của màn Danh sách vụ án.
  @Get('export/danh-sach')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'read', subject: 'Case' })
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async xuatDanhSach(
    @Query() query: XuatDanhSachVuAnDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.casesService.xuatDanhSach(query, req.dataScope, res, {
      userId: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Get('export/day-du')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'read', subject: 'Case' })
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async xuatDayDu(
    @Query() query: QueryCasesDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.casesService.xuatDayDu(query, req.dataScope, res, {
      userId: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  // GET /api/v1/cases/export/ward — Xuất vụ án theo phường/xã
  @Get('export/ward')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'read', subject: 'Case' })
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async exportWard(
    @Query() query: QueryCasesDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.casesService.exportWardCases(query, req.dataScope, res, {
      userId: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  // GET /api/v1/cases/export/other-classification — Xuất phân loại khác
  @Get('export/other-classification')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'read', subject: 'Case' })
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async exportOther(
    @Query() query: { fromDate?: string; toDate?: string; category?: string },
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.casesService.exportOtherClassification(
      query,
      req.dataScope,
      res,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/:id/status-history — Lịch sử thay đổi trạng thái
  @Get(':id/status-history')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getStatusHistory(@Param('id') id: string, @Req() req: ScopedRequest) {
    return this.casesService.getStatusHistory(
      id,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/:id/subjects — MỌI đối tượng của vụ án (chỉ đọc, không giới hạn 100 như GET /subjects)
  @Get(':id/subjects')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getSubjectsDaCo(@Param('id') id: string, @Req() req: ScopedRequest) {
    return this.casesService.getSubjectsDaCo(
      id,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/:id/evidences — Vật chứng đã có (chỉ đọc; form sửa hiện để khỏi nhập trùng)
  @Get(':id/evidences')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getEvidences(@Param('id') id: string, @Req() req: ScopedRequest) {
    return this.casesService.getEvidences(
      id,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/:id/journey — Hành trình hồ sơ (multi-entity timeline)
  @Get(':id/journey')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getJourney(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
    @Query('page') page = 1,
    @Query('limit') limit = 50,
  ) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    return this.casesJourneyService.getJourney(
      id,
      req.dataScope ?? null,
      safePage,
      safeLimit,
      user.id,
    );
  }

  // GET /api/v1/cases/:id — Chi tiết vụ án
  @Get(':id')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  getById(@Param('id') id: string, @Req() req: ScopedRequest) {
    return this.casesService.getById(
      id,
      req.dataScope,
      (req.user as AuthUser)?.id,
      'read',
      true,
    );
  }

  // GET /api/v1/cases/:id/stay-restore-block — why the case offers no "Phục hồi" (BR-32)
  @Get(':id/stay-restore-block')
  @RequirePermissions({ action: 'read', subject: 'Case' })
  stayRestoreBlock(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.stayRestoreBlock(id, req.dataScope, user.id);
  }

  // POST /api/v1/cases — Tạo vụ án mới
  @Post()
  @RequirePermissions({ action: 'write', subject: 'Case' })
  create(
    @Body() dto: CreateCaseDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.create(
      dto,
      user.id,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
      req.dataScope,
    ); // v0.33: pass dataScope cho ward officer auto-set assignedTeamId
  }

  // PUT /api/v1/cases/:id — Cập nhật vụ án
  @Put(':id')
  @RequirePermissions({ action: 'edit', subject: 'Case' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCaseDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.update(
      id,
      dto,
      user.id,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
      req.dataScope,
    );
  }

  // GET /api/v1/cases/:id/delete-preflight — v0.31.0.2 kiểm tra điều kiện xóa
  @Get(':id/delete-preflight')
  @RequirePermissions({ action: 'delete', subject: 'Case' })
  previewDelete(@Param('id') id: string, @Req() req: ScopedRequest) {
    return this.casesService.previewDelete(
      id,
      req.dataScope,
      (req.user as AuthUser)?.id,
    );
  }

  // GET /api/v1/cases/admin/deleted — v0.32.0.0 list các vụ án đã xóa mềm (ADMIN)
  @Get('admin/deleted')
  @RequirePermissions({ action: 'restore', subject: 'Case' })
  listDeleted(@Query() query: QueryDaXoaDto, @Req() req: ScopedRequest) {
    return this.casesService.listDeleted(
      {
        limit: query.limit,
        offset: query.offset,
        search: query.search,
        tk: query.tk,
      },
      (req.user as AuthUser)?.id,
    );
  }

  // POST /api/v1/cases/:id/restore — v0.32.0.0 khôi phục (ADMIN via @RequirePermissions)
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'restore', subject: 'Case' })
  restore(
    @Param('id') id: string,
    @Body() dto: RestoreCaseDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.restore(id, dto.reason, user.id, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  // DELETE /api/v1/cases/:id — Xóa vụ án (soft delete + reason — v0.31.0.2)
  // Mirror DELETE /incidents/:id pattern. Body bắt buộc { reason: string 10-500 chars }.
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'delete', subject: 'Case' })
  delete(
    @Param('id') id: string,
    @Body() dto: DeleteCaseDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.delete(
      id,
      dto.reason,
      user.id,
      user.role,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
      req.dataScope,
    );
  }

  // PATCH /api/v1/cases/:id/tdc-backfill — Backfill TĐC lý do tạm đình chỉ
  @Patch(':id/tdc-backfill')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions({ action: 'write', subject: 'Case' })
  async tdcBackfill(
    @Param('id') id: string,
    @Body() dto: TdcBackfillDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    // `user.id` — bản cũ đọc `req.user.userId`, trường JwtStrategy không đặt → luôn undefined.
    return this.casesService.tdcBackfill(
      id,
      dto.lyDoTamDinhChiVuAn,
      user.id,
      req.dataScope,
    );
  }

  // PATCH /api/v1/cases/:id/assign — Phân công / tái phân công vụ án (dispatcher only)
  @Patch(':id/assign')
  @UseGuards(DispatchGuard)
  assignCase(
    @Param('id') id: string,
    @Body() dto: AssignCaseDto,
    @CurrentUser() user: AuthUser,
    @Req() req: ScopedRequest,
  ) {
    return this.casesService.assignCase(id, dto, user.id, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }
}
