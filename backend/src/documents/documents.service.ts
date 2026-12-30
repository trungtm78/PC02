import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { uploadedFileName } from './document-upload-policy';
import { AuditService } from '../audit/audit.service';
import { CatalogService } from '../catalog/catalog.service';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';
import { QueryDocumentsDto } from './dto/query-documents.dto';
import { Prisma } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  assertParentInScope,
  assertPetitionParentInScope,
  buildScopeFilter,
  buildPetitionScopeFilter,
  recordReadable,
} from '../common/utils/scope-filter.util';
import { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { KHOA_TAT_CA } from '../common/tim-kiem/dieu-kien';
import { KHAI_TIM_KIEM_TAI_LIEU } from '../common/tim-kiem/khai/tai-lieu.khai';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { CaseEvidenceGovernanceService } from '../cases/evidence-governance/evidence-governance.service';
import { openEvidenceFile } from '../cases/evidence-governance/evidence-file-integrity';
import { Readable } from 'node:stream';
import { WARD_DOCS_ERROR } from '../ward-assignments/ward-docs.codes';
import { PETITION_SCOPE_SELECT } from '../common/utils/precise-scope';
import { mayEditPetition } from '../petitions/petition-rights';
import { lockPetition } from '../petitions/results/petition-result.service';
import { isWriteConflict } from '../petitions/write-conflict';
import { mayAddResultFile, mayRemoveResultFile } from './petition-result-files';

/** `search` cũ (đường dẫn cũ) → thẻ "tất cả các cột". */
const THAM_SO_CU_TAI_LIEU = { search: KHOA_TAT_CA } as const;

/**
 * Chạy một phép khẳng định phạm vi và trả ĐÚNG/SAI thay vì ném.
 *
 * Hai hàm `assert*InScope` là hợp đồng dùng chung của cả kho mã và đều NÉM — đúng cho chỗ chỉ
 * có một cha. Tệp hai cha cần hỏi "cha này có cho qua không?" rồi mới quyết, nên bọc lại ở đây
 * thay vì chép logic phạm vi ra chỗ thứ hai: chép là hai bản luật rồi lệch nhau lúc nào không
 * hay, mà lệch ở phía phân quyền thì im lặng.
 */
function chaTrongPhamVi(kiem: () => void): boolean {
  try {
    kiem();
    return true;
  } catch {
    return false;
  }
}

/** A file as somebody sees it who reached it through its petition alone: the case and the incident are not theirs. */
function onlyAsFileOfPetition<
  T extends {
    caseId: string | null;
    incidentId: string | null;
    case: unknown;
    incident: unknown;
  },
>(record: T): T {
  return {
    ...record,
    caseId: null,
    case: null,
    incidentId: null,
    incident: null,
  };
}

/** The caller's own rule for the bytes of an attachment of a step report; it throws to refuse. Asked before AND after the bytes are read. */
export interface StepAttachmentRead {
  authorize(document: {
    id: string;
    caseId: string | null;
    incidentId: string | null;
    petitionId: string | null;
    procStepReportId: string | null;
  }): Promise<void>;
  /**
   * Whether the step rule lets the reader open the record the document belongs to. For a CASE outside the reader's
   * own scope this is what the evidence governance asks instead of the scope (`StepAttachmentCapability`).
   */
  mayReadByStep(): Promise<boolean>;
}

type DownloadPrincipal = { mode: string; revision: number; viaStep?: true };

@Injectable()
export class DocumentsService {
  private readonly uploadDir: string;
  private boTimKiem?: BoTimKiem;
  private async documentMutation<T>(
    handler: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { isolationLevel: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(handler, options);
    } catch (error) {
      const { code } = error as { code?: string };
      if (['P2025', 'P2002'].includes(code ?? '') || isWriteConflict(error))
        throw new ConflictException(
          'Document or parent changed; reload and retry',
        );
      throw error;
    }
  }

  private get timKiem(): BoTimKiem {
    return (this.boTimKiem ??= new BoTimKiem(
      this.prisma,
      KHAI_TIM_KIEM_TAI_LIEU,
      THAM_SO_CU_TAI_LIEU,
    ));
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly governance: CaseGovernanceService,
    private readonly evidenceGovernance: CaseEvidenceGovernanceService,
  ) {
    // Set up upload directory (local storage)
    this.uploadDir = path.join(process.cwd(), 'uploads', 'documents');
    this.ensureUploadDirExists();
  }

  private ensureUploadDirExists(): void {
    if (!fs.existsSync(this.uploadDir)) {
      fs.mkdirSync(this.uploadDir, { recursive: true });
    }
  }

  private holds(
    database: Prisma.TransactionClient,
    actorId: string,
    action: string,
    subject: string,
  ): Promise<boolean> {
    return this.governance.hasEntityPermission(
      database,
      actorId,
      subject,
      action,
    );
  }

  /**
   * Whether the person reads files only as somebody who reports on petitions (SPEC BR-13): no permission to read
   * documents, but the right to report. They read the files of a petition they may read and nothing else.
   */
  private async readsAsReporter(
    database: Prisma.TransactionClient,
    actorId: string | undefined,
  ): Promise<boolean> {
    return (
      !!actorId &&
      !(await this.holds(database, actorId, 'read', 'Document')) &&
      (await this.holds(database, actorId, 'reportResult', 'Petition'))
    );
  }

  /** The files a reporter reads: those of a petition within their reach, never a registered item of evidence. */
  private async reporterFilesWhere(
    database: Prisma.TransactionClient,
    actorId: string,
  ): Promise<Prisma.DocumentWhereInput> {
    const profile = await this.governance.accessProfile(database, { actorId });
    if (profile.caseAccessMode !== 'INTERNAL')
      throw new ForbiddenException('Current document read permission required');
    return {
      wardAssignmentId: null,
      caseAssetVersion_document: { none: {} },
      petition: {
        AND: [
          { deletedAt: null },
          buildPetitionScopeFilter(
            await this.governance.currentActorScope(database, { actorId }),
          ) ?? {},
        ],
      },
    };
  }

  /** Whether the person may add this file: by the document permission, or as somebody who reports (SPEC BR-13). */
  private async assertMayAdd(
    database: Prisma.TransactionClient,
    dto: Pick<
      CreateDocumentDto,
      'petitionId' | 'caseId' | 'incidentId' | 'documentType'
    >,
    actorId: string,
    scope: DataScope | null | undefined,
  ): Promise<void> {
    if (!dto.petitionId) {
      if (!(await this.holds(database, actorId, 'write', 'Document')))
        throw new ForbiddenException('Insufficient permissions');
      return;
    }
    const petition = await database.petition.findFirst({
      where: { id: dto.petitionId, deletedAt: null },
      select: { id: true, ...PETITION_SCOPE_SELECT },
    });
    if (!petition)
      throw new BadRequestException(
        `Đơn thư không tồn tại (id: ${dto.petitionId})`,
      );
    if (
      mayEditPetition(petition, scope) &&
      (await this.holds(database, actorId, 'write', 'Document'))
    )
      return;
    const file = {
      documentType: dto.documentType ?? null,
      caseId: dto.caseId ?? null,
      incidentId: dto.incidentId ?? null,
      petition,
    };
    if (
      !mayAddResultFile(
        file,
        await this.holds(database, actorId, 'reportResult', 'Petition'),
        scope,
      )
    )
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa bản ghi này');
  }

  /**
   * Which of the listed files the person may remove (`quyenXoa`): the rule of `delete`, for a page at once. One query
   * for the page, none per file.
   */
  private async removable(
    ids: string[],
    actorId: string,
    scope: DataScope | null | undefined,
  ): Promise<Set<string>> {
    const [mayDelete, mayReport, mayEditCase, files] = await Promise.all([
      this.holds(this.prisma, actorId, 'delete', 'Document'),
      this.holds(this.prisma, actorId, 'reportResult', 'Petition'),
      this.holds(this.prisma, actorId, 'edit', 'Case'),
      this.prisma.document.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          documentType: true,
          uploadedById: true,
          procStepReportId: true,
          caseId: true,
          incidentId: true,
          petition: { select: PETITION_SCOPE_SELECT },
          case: { select: { assignedTeamId: true, investigatorId: true } },
          incident: { select: { assignedTeamId: true, investigatorId: true } },
          caseAssetVersion_document: { select: { id: true }, take: 1 },
        },
      }),
    ]);
    const removable = files.filter((file) => {
      if (file.procStepReportId || file.caseAssetVersion_document.length > 0)
        return false;
      if (mayRemoveResultFile(file, actorId, mayReport, scope)) return true;
      if (!mayDelete || (file.caseId && !mayEditCase)) return false;
      if (!file.caseId && !file.incidentId)
        return !!file.petition && mayEditPetition(file.petition, scope);
      return chaTrongPhamVi(() =>
        assertParentInScope(
          file.case ?? file.incident,
          scope,
          'write',
          file.case ? 'Case' : 'Incident',
        ),
      );
    });
    return new Set(removable.map((file) => file.id));
  }

  // ─────────────────────────────────────────────
  // GET LIST
  // ─────────────────────────────────────────────
  async getList(
    query: QueryDocumentsDto,
    dataScope?: DataScope | null,
    actorId?: string,
  ) {
    const {
      caseId,
      incidentId,
      petitionId,
      documentType,
      limit = 20,
      offset = 0,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = query;

    const where: Prisma.DocumentWhereInput = {
      deletedAt: null,
      // The files of a ward assignment request are listed by the request's own route, under its own reach: the
      // generic list (whose reach knows cases, incidents and petitions only) never shows them, not even to an
      // administrator, so that one place says who sees them.
      wardAssignmentId: null,
    };
    // Tìm kiếm và phạm vi là HAI điều kiện riêng trong AND. Trước đây cả hai cùng gán `where.OR`, nên
    // khối phạm vi chạy sau đè mất khối tìm — cán bộ có phạm vi gõ gì cũng ra mọi tài liệu.
    const dieuKien: Prisma.DocumentWhereInput[] = [];
    const asReporter = await this.readsAsReporter(this.prisma, actorId);
    if (asReporter && !petitionId)
      throw new ForbiddenException('Current document read permission required');
    dieuKien.push(
      asReporter
        ? await this.reporterFilesWhere(this.prisma, actorId!)
        : await this.evidenceGovernance.documentVisibilityWhere(
            actorId ? { actorId } : undefined,
          ),
    );

    // Thẻ tìm kiếm (`tk` + `search` cũ) — bỏ dấu, chọn cột, khoá lạ → 400; cùng luật với mọi màn
    // danh sách. Trước đây `contains` thường trên ba cột: gõ "bien ban" không ra "Biên bản".
    const searchConditions = await this.timKiem.dieuKien(query);
    if (actorId && searchConditions.length) {
      const visibleCaseSearch =
        await this.evidenceGovernance.documentCaseSearchWhere({ actorId });
      const protect = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(protect);
        if (!value || typeof value !== 'object') return value;
        const row = value as Record<string, unknown>,
          result: Record<string, unknown> = {};
        for (const [key, condition] of Object.entries(row)) {
          if (key === 'case' && condition && typeof condition === 'object') {
            const relation = condition as Record<string, unknown>;
            result.case = Object.hasOwn(relation, 'is')
              ? { ...relation, is: { AND: [relation.is, visibleCaseSearch] } }
              : { AND: [condition, visibleCaseSearch] };
          } else result[key] = protect(condition);
        }
        return result;
      };
      dieuKien.push(
        ...(protect(searchConditions) as Prisma.DocumentWhereInput[]),
      );
    } else dieuKien.push(...(searchConditions as Prisma.DocumentWhereInput[]));

    if (caseId) where.caseId = caseId;
    if (incidentId) where.incidentId = incidentId;
    if (petitionId) where.petitionId = petitionId;
    if (documentType) where.documentType = documentType;

    const currentScope = actorId
      ? await this.governance.currentActorScope(this.prisma, { actorId })
      : dataScope;
    const caseScope = buildScopeFilter(currentScope, 'read', 'Case');
    const incidentScope = buildScopeFilter(currentScope, 'read', 'Incident');
    const petitionScope = buildPetitionScopeFilter(currentScope);
    if (!asReporter && (caseScope || incidentScope || petitionScope)) {
      // A subject the person reaches without limit has no filter of its own (`null`). Left out of this OR next to a
      // limited subject, its documents would disappear; it is said as "has such a parent" instead.
      dieuKien.push({
        OR: [
          caseScope ? { case: caseScope } : { caseId: { not: null } },
          incidentScope
            ? { incident: incidentScope }
            : { incidentId: { not: null } },
          // Soft-delete cascade (Cycle 3): exclude documents linked to soft-deleted petitions
          // from scope queries — chain-of-custody bleeding prevention.
          petitionScope
            ? { petition: { AND: [petitionScope, { deletedAt: null }] } }
            : { petition: { deletedAt: null } },
        ],
      });
    }
    if (dieuKien.length) where.AND = dieuKien;

    const allowedSortFields = [
      'createdAt',
      'updatedAt',
      'title',
      'originalName',
      'size',
    ];
    const orderByField = allowedSortFields.includes(sortBy)
      ? sortBy
      : 'createdAt';

    const [data, total] = await Promise.all([
      this.prisma.document.findMany({
        where,
        select: {
          id: true,
          title: true,
          description: true,
          fileName: true,
          originalName: true,
          mimeType: true,
          size: true,
          filePath: true,
          documentType: true,
          recordedAt: true,
          caseId: true,
          incidentId: true,
          petitionId: true,
          uploadedById: true,
          createdAt: true,
          updatedAt: true,
          case: { select: { id: true, name: true } },
          incident: { select: { id: true, name: true } },
          petition: { select: { id: true, stt: true, senderName: true } },
          uploadedBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
        orderBy: [{ [orderByField]: sortOrder }, { id: 'desc' }],
        take: limit,
        skip: offset,
      }),
      this.prisma.document.count({ where }),
    ]);

    // Every file of a petition says whether this person may remove it (SPEC BR-13).
    const ofPetitions = data.filter((record) => record.petitionId);
    const removable =
      actorId && ofPetitions.length > 0
        ? await this.removable(
            ofPetitions.map((record) => record.id),
            actorId,
            currentScope,
          )
        : null;
    const flagged = data.map((record) =>
      removable && record.petitionId
        ? { ...record, quyenXoa: removable.has(record.id) }
        : record,
    );

    return {
      success: true,
      data: asReporter
        ? flagged.map(onlyAsFileOfPetition)
        : actorId
          ? await Promise.all(
              flagged.map((record) =>
                this.evidenceGovernance.filterDocumentCase(record, { actorId }),
              ),
            )
          : flagged,
      total,
      page: Math.floor(offset / limit) + 1,
      pageSize: limit,
    };
  }

  // ─────────────────────────────────────────────
  // GET DETAIL
  // ─────────────────────────────────────────────
  async getById(
    id: string,
    dataScope?: DataScope | null,
    actorId?: string,
    transaction?: Prisma.TransactionClient,
  ) {
    const database = transaction ?? this.prisma;
    let currentScope = dataScope;
    const record = await database.document.findFirst({
      where: { id, deletedAt: null },
      include: {
        case: {
          select: {
            id: true,
            name: true,
            status: true,
            assignedTeamId: true,
            investigatorId: true,
          },
        },
        incident: {
          select: {
            id: true,
            name: true,
            status: true,
            assignedTeamId: true,
            investigatorId: true,
          },
        },
        // `deletedAt` BẮT BUỘC có mặt — xem `chaDonThuChoQua` bên dưới.
        petition: {
          select: {
            id: true,
            stt: true,
            senderName: true,
            status: true,
            ...PETITION_SCOPE_SELECT,
            deletedAt: true,
          },
        },
        uploadedBy: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
    });

    if (!record) {
      throw new NotFoundException(`Tài liệu không tồn tại (id: ${id})`);
    }
    if (
      actorId &&
      !record.wardAssignmentId &&
      (await this.readsAsReporter(database, actorId))
    ) {
      const readable = await database.document.findFirst({
        where: {
          AND: [
            { id, deletedAt: null },
            await this.reporterFilesWhere(database, actorId),
          ],
        },
        select: { id: true },
      });
      if (!readable)
        throw new ForbiddenException(
          'Bạn không có quyền truy cập tài liệu này',
        );
      // Inside a transaction the caller decides on the parents as they are; what is SHOWN is the petition's file.
      return {
        success: true,
        data: transaction ? record : onlyAsFileOfPetition(record),
      };
    }
    const asset = await database.caseAssetVersion.findUnique({
      where: { documentId: id },
    });
    if (asset) {
      if (!actorId)
        throw new ForbiddenException(
          'Registered asset requires current authenticated actor',
        );
      await this.evidenceGovernance.authorizeAsset(
        database,
        asset.caseId,
        asset.id,
        { actorId },
        'view',
      );
    }
    if (actorId)
      currentScope = (
        await this.evidenceGovernance.authorizeLegacyDocumentRead(
          database,
          id,
          { actorId },
        )
      ).scope;

    /*
      MỘT trong các cha cho phép là đủ — đúng bằng luật của đường LIỆT KÊ ở `findAll` trên.

      Chuyển đơn thư thành Vụ án thì `petitions.service.ts` GIỮ NGUYÊN `petitionId` và THÊM
      `caseId`, nên tệp có HAI cha. Bản trước chỉ xét phạm vi Đơn thư khi KHÔNG có cha Vụ án,
      còn lại rơi hết về phạm vi Vụ án — trong khi đường liệt kê lại nối hai phạm vi bằng OR.
      Hai luật khác nhau trên cùng một tệp: cán bộ đọc được đơn nhưng không đọc được vụ án THẤY
      tệp trong danh sách, bấm tải và nhận 403, không có lời giải thích nào.

      Nới ở đây KHÔNG mở rộng quyền: ai đọc được tệp qua danh sách thì nay tải được đúng tệp
      ấy. Ai không đọc được cha nào vẫn bị chặn — mệnh đề thứ hai của cổng giữ điều đó.
    */
    /*
      Đơn thư cha ĐÃ XOÁ MỀM thì KHÔNG cho qua.

      Đường liệt kê ở `findAll` nói rõ điều này: `{ petition: { AND: [phamVi, { deletedAt: null }] } }`
      kèm chú thích "chain-of-custody bleeding prevention". Bản đầu của phép nới này bỏ sót, và
      lượt soát mô hình ngoài 22/09/2026 dựng đúng ca ấy: tệp hai cha, đơn thư TRONG phạm vi
      nhưng đã xoá, vụ án NGOÀI phạm vi — nới xong là cho qua. Tức là xoá đơn thư đi lại thành
      cách mở khoá tệp của một vụ án mình không được đọc.

      Nới này chỉ được phép làm hai đường đọc BẰNG NHAU, không được rộng hơn đường liệt kê.
    */
    const chaDonThuChoQua =
      record.petitionId !== null &&
      record.petition != null &&
      record.petition.deletedAt == null &&
      chaTrongPhamVi(() =>
        assertPetitionParentInScope(record.petition, currentScope),
      );
    const chaVuAnChoQua =
      (record.caseId !== null &&
        record.case != null &&
        chaTrongPhamVi(() =>
          assertParentInScope(record.case, currentScope, 'read', 'Case'),
        )) ||
      (record.incidentId !== null &&
        record.incident != null &&
        chaTrongPhamVi(() =>
          assertParentInScope(
            record.incident,
            currentScope,
            'read',
            'Incident',
          ),
        ));

    if (record.wardAssignmentId) {
      // A file of a ward assignment request (a result file or an issued request slip) is reached by the request's
      // own rule only: the generic rules below read "no parent" as "anybody with a scope that passes", which would
      // open it to every dispatcher and to nobody else consistently.
      const ward = await database.wardAssignment.findUnique({
        where: { id: record.wardAssignmentId },
        select: { assignedTeamId: true, enteredById: true },
      });
      if (!ward || !recordReadable('WardAssignment', ward, currentScope))
        throw new ForbiddenException(
          'Bạn không có quyền truy cập tài liệu này',
        );
    } else if (!chaDonThuChoQua && !chaVuAnChoQua) {
      // Ném đúng lỗi của nhánh cha mà tệp thật sự có, để thông báo không lạc đề.
      if (record.petitionId !== null && !record.caseId && !record.incidentId)
        assertPetitionParentInScope(record.petition, currentScope);
      else
        assertParentInScope(
          record.case ?? record.incident,
          currentScope,
          'read',
          record.case ? 'Case' : 'Incident',
        );
    }

    return {
      success: true,
      data:
        actorId && !transaction
          ? await this.evidenceGovernance.filterDocumentCase(
              record,
              { actorId },
              database,
            )
          : record,
    };
  }

  // ─────────────────────────────────────────────
  // CREATE
  // ─────────────────────────────────────────────
  async create(
    dto: CreateDocumentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    // Validate caseId if provided
    if (dto.caseId) {
      const caseRecord = await this.prisma.case.findFirst({
        where: { id: dto.caseId, deletedAt: null },
        select: { id: true, assignedTeamId: true, investigatorId: true },
      });
      if (!caseRecord) {
        throw new BadRequestException(
          `Vụ án không tồn tại (id: ${dto.caseId})`,
        );
      }
      assertParentInScope(caseRecord, dataScope, 'write', 'Case');
    }

    // Validate incidentId if provided
    if (dto.incidentId) {
      const incidentRecord = await this.prisma.incident.findFirst({
        where: { id: dto.incidentId, deletedAt: null },
        select: { id: true, assignedTeamId: true, investigatorId: true },
      });
      if (!incidentRecord) {
        throw new BadRequestException(
          `Vụ việc không tồn tại (id: ${dto.incidentId})`,
        );
      }
      assertParentInScope(incidentRecord, dataScope, 'write', 'Incident');
    }

    // Refused early; asked again on the locked petition when the row is made.
    await this.assertMayAdd(this.prisma, dto, actorId, dataScope);

    // Cycle 5 — Storage quota guard. Default 50 files per entity (Case/Incident/Petition).
    // Bảo vệ disk VM Viettel khỏi cạn quota khi user upload không kiểm soát.
    // Configurable qua env MAX_DOCUMENTS_PER_ENTITY (0 hoặc unset = no limit).
    // Fail-closed cho malformed env (vd typo "abc"): parseInt → NaN, fallback về default 50
    // thay vì silently disable quota (review fix).
    const maxPerEntity = this.maxDocumentsPerEntity();
    if (maxPerEntity > 0) {
      const entityFilter: Prisma.DocumentWhereInput = { deletedAt: null };
      if (dto.caseId) entityFilter.caseId = dto.caseId;
      else if (dto.incidentId) entityFilter.incidentId = dto.incidentId;
      else if (dto.petitionId) entityFilter.petitionId = dto.petitionId;
      if (dto.caseId || dto.incidentId || dto.petitionId) {
        const count = await this.prisma.document.count({ where: entityFilter });
        if (count >= maxPerEntity) {
          throw new BadRequestException(
            `Vượt giới hạn ${maxPerEntity} tài liệu/đối tượng. Xoá tài liệu cũ trước khi tải mới.`,
          );
        }
      }
    }

    // Validate file upload fields
    if (
      !dto.fileName ||
      !dto.originalName ||
      !dto.mimeType ||
      !dto.size ||
      !dto.filePath
    ) {
      throw new BadRequestException('Thông tin file không đầy đủ');
    }

    // Danh mục động: validate documentType tồn tại trong DOCUMENT_TYPE (Directory).
    if (
      dto.documentType &&
      !(await this.catalog.isValid('DOCUMENT_TYPE', dto.documentType))
    ) {
      throw new BadRequestException(
        'Loại tài liệu không thuộc danh mục DOCUMENT_TYPE',
      );
    }

    if (dto.recordedAt) {
      const parsedDate = new Date(`${dto.recordedAt}T00:00:00.000Z`);
      if (
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== dto.recordedAt
      ) {
        throw new BadRequestException('Ngày ghi không hợp lệ');
      }
      const bangkokParts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(new Date())
        .reduce<Record<string, string>>((parts, part) => {
          parts[part.type] = part.value;
          return parts;
        }, {});
      const todayBangkok = `${bangkokParts.year}-${bangkokParts.month}-${bangkokParts.day}`;
      if (dto.recordedAt > todayBangkok) {
        throw new BadRequestException(
          'Ngày ghi không được lớn hơn ngày hiện tại',
        );
      }
    }

    if (
      /[\\/:]/.test(dto.fileName) ||
      dto.fileName.includes('\0') ||
      dto.fileName === '.' ||
      dto.fileName === '..'
    )
      throw new BadRequestException('Invalid server filename');
    const record = await this.documentMutation(
      async (tx) => {
        if (dto.caseId) {
          await tx.$queryRaw(
            Prisma.sql`SELECT id FROM cases WHERE id = ${dto.caseId} FOR UPDATE`,
          );
          await this.governance.assertCaseWritable(
            tx,
            dto.caseId,
            { actorId },
            dataScope,
          );
        }
        if (dto.petitionId) {
          await lockPetition(tx, dto.petitionId);
          await this.assertMayAdd(tx, dto, actorId, dataScope);
        }
        const record = await tx.document.create({
          data: {
            title: dto.title,
            description: dto.description ?? null,
            fileName: dto.fileName!,
            originalName: dto.originalName!,
            mimeType: dto.mimeType!,
            size: dto.size!,
            filePath: path.join(this.uploadDir, dto.fileName!),
            documentType: dto.documentType || 'VAN_BAN', // '' (chuỗi rỗng) → default, không lưu rác
            recordedAt: dto.recordedAt ?? null,
            caseId: dto.caseId ?? null,
            incidentId: dto.incidentId ?? null,
            petitionId: dto.petitionId ?? null,
            uploadedById: actorId,
          },
          include: {
            case: { select: { id: true, name: true } },
            incident: { select: { id: true, name: true } },
            petition: { select: { id: true, stt: true } },
            uploadedBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                username: true,
              },
            },
          },
        });

        await this.audit.log(
          {
            userId: actorId,
            action: 'DOCUMENT_CREATED',
            subject: 'Document',
            subjectId: record.id,
            metadata: {
              title: record.title,
              originalName: record.originalName,
              size: record.size,
              recordedAt: dto.recordedAt ?? null,
              caseId: record.caseId,
              incidentId: record.incidentId,
              petitionId: record.petitionId,
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );
        return record;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return {
      success: true,
      data: record,
      message: 'Upload tài liệu thành công',
    };
  }

  // ─────────────────────────────────────────────
  // UPDATE
  // ─────────────────────────────────────────────
  async update(
    id: string,
    dto: UpdateDocumentDto,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    return this.documentMutation(
      async (tx) => {
        const { data: existing } = await this.getById(
          id,
          dataScope,
          actorId,
          tx,
        );
        if (existing.wardAssignmentId)
          throw new ConflictException(
            'A file of a ward assignment request is changed through its request',
          );
        const parentIds = [existing.caseId, dto.caseId]
          .filter((value): value is string => !!value)
          .sort();
        for (const caseId of [...new Set(parentIds)]) {
          await tx.$queryRaw(
            Prisma.sql`SELECT id FROM cases WHERE id = ${caseId} FOR UPDATE`,
          );
          await this.governance.assertCaseWritable(
            tx,
            caseId,
            { actorId },
            dataScope,
          );
        }
        const current = await tx.document.findFirst({
          where: { id, deletedAt: null },
        });
        if (
          !current ||
          current.caseId !== existing.caseId ||
          current.incidentId !== existing.incidentId ||
          current.updatedAt.getTime() !== existing.updatedAt.getTime()
        )
          throw new ConflictException('Document ownership changed');
        const registered = await tx.caseAssetVersion.findUnique({
          where: { documentId: id },
        });
        if (
          await tx.caseDecision.findFirst({ where: { sourceDocumentId: id } })
        )
          throw new ConflictException(
            'Legal decision source must be preserved',
          );
        if (
          await tx.caseCustodyEvent.findFirst({
            where: { sourceDocumentId: id },
          })
        )
          throw new ConflictException(
            'Custody source receipt must be preserved',
          );
        if (
          await tx.caseDispositionRequest.findFirst({
            where: { receiptDocumentId: id },
          })
        )
          throw new ConflictException(
            'Disposition receipt source must be preserved',
          );
        if (registered)
          throw new ConflictException(
            'Registered original is immutable; register a derivative instead',
          );
        const changesParent =
          (dto.caseId !== undefined &&
            (dto.caseId || null) !== existing.caseId) ||
          (dto.incidentId !== undefined &&
            (dto.incidentId || null) !== existing.incidentId);
        // A file attached to the report of a processing step belongs to that report's record: it is not moved.
        if (changesParent && current.procStepReportId)
          throw new ConflictException(
            'An attachment of a step report stays with its record',
          );
        if (
          changesParent &&
          existing.caseId &&
          (await tx.caseEvidenceHold.findFirst({
            where: { caseId: existing.caseId, releasedAt: null },
          }))
        )
          throw new ConflictException('Active hold protects document parent');
        if (existing.petitionId && !existing.caseId && !existing.incidentId) {
          assertPetitionParentInScope(existing.petition, dataScope, 'write');
        } else {
          assertParentInScope(
            existing.case ?? existing.incident,
            dataScope,
            'write',
            existing.case ? 'Case' : 'Incident',
          );
        }

        // Validate caseId if provided
        if (dto.caseId) {
          const caseRecord = await tx.case.findFirst({
            where: { id: dto.caseId, deletedAt: null },
          });
          if (!caseRecord) {
            throw new BadRequestException(
              `Vụ án không tồn tại (id: ${dto.caseId})`,
            );
          }
          assertParentInScope(caseRecord, dataScope, 'write', 'Case');
        }

        // Validate incidentId if provided
        if (dto.incidentId) {
          const incidentRecord = await tx.incident.findFirst({
            where: { id: dto.incidentId, deletedAt: null },
          });
          if (!incidentRecord) {
            throw new BadRequestException(
              `Vụ việc không tồn tại (id: ${dto.incidentId})`,
            );
          }
          assertParentInScope(incidentRecord, dataScope, 'write', 'Incident');
        }

        // Danh mục động: validate documentType tồn tại trong DOCUMENT_TYPE (Directory).
        if (
          dto.documentType &&
          !(await this.catalog.isValid('DOCUMENT_TYPE', dto.documentType))
        ) {
          throw new BadRequestException(
            'Loại tài liệu không thuộc danh mục DOCUMENT_TYPE',
          );
        }

        const record = await tx.document.update({
          where: { id, updatedAt: existing.updatedAt },
          data: {
            ...(dto.title !== undefined && { title: dto.title }),
            ...(dto.description !== undefined && {
              description: dto.description,
            }),
            ...(dto.documentType !== undefined &&
              dto.documentType !== '' && { documentType: dto.documentType }),
            ...(dto.caseId !== undefined && { caseId: dto.caseId || null }),
            ...(dto.incidentId !== undefined && {
              incidentId: dto.incidentId || null,
            }),
          },
          include: {
            case: { select: { id: true, name: true } },
            incident: { select: { id: true, name: true } },
            uploadedBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                username: true,
              },
            },
          },
        });

        await this.audit.log(
          {
            userId: actorId,
            action: 'DOCUMENT_UPDATED',
            subject: 'Document',
            subjectId: id,
            metadata: {
              before: {
                title: existing.title,
                documentType: existing.documentType,
              },
              after: dto,
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );

        return {
          success: true,
          data: record,
          message: 'Cập nhật tài liệu thành công',
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  // ─────────────────────────────────────────────
  // DELETE (soft delete)
  // ─────────────────────────────────────────────
  async delete(
    id: string,
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
  ) {
    return this.documentMutation(
      async (tx) => {
        const { data: existing } = await this.getById(
          id,
          dataScope,
          actorId,
          tx,
        );
        // A file attached to the report of a processing step is removed by the report's author through the step, while
        // the step is open: write access to the record does not let another person take it away here.
        if (
          (existing as { procStepReportId?: string | null }).procStepReportId
        )
          throw new ConflictException(
            'An attachment of a step report is removed through its step',
          );
        // A file of a ward assignment request is removed by the request's own rule (review reach, approved), and an
        // issued request slip never: the generic write rules know neither.
        if (existing.wardAssignmentId)
          throw new ConflictException(
            'A file of a ward assignment request is removed through its request',
          );
        if (existing.caseId) {
          await tx.$queryRaw(
            Prisma.sql`SELECT id FROM cases WHERE id = ${existing.caseId} FOR UPDATE`,
          );
          await this.governance.assertCaseWritable(
            tx,
            existing.caseId,
            { actorId },
            dataScope,
          );
        }
        await this.assertRemovable(tx, id, existing.caseId);
        // Serializable: a petition changed since this transaction began is a conflict here, not a right it once gave.
        if (existing.petitionId) await lockPetition(tx, existing.petitionId);
        const asReporter = mayRemoveResultFile(
          existing,
          actorId,
          await this.holds(tx, actorId, 'reportResult', 'Petition'),
          dataScope,
        );
        if (
          !asReporter &&
          !(await this.holds(tx, actorId, 'delete', 'Document'))
        )
          throw new ForbiddenException('Insufficient permissions');
        if (asReporter) {
          // Their own file of a report they may give: nothing more to ask about the petition.
        } else if (
          existing.petitionId &&
          !existing.caseId &&
          !existing.incidentId
        ) {
          assertPetitionParentInScope(existing.petition, dataScope, 'write');
        } else {
          assertParentInScope(
            existing.case ?? existing.incident,
            dataScope,
            'write',
            existing.case ? 'Case' : 'Incident',
          );
        }

        await tx.document.update({
          where: {
            id,
            updatedAt: existing.updatedAt,
            caseId: existing.caseId,
            incidentId: existing.incidentId,
          },
          data: { deletedAt: new Date() },
        });

        await this.audit.log(
          {
            userId: actorId,
            action: 'DOCUMENT_DELETED',
            subject: 'Document',
            subjectId: id,
            metadata: {
              title: existing.title,
              originalName: existing.originalName,
              softDelete: true,
            },
            ipAddress: meta?.ipAddress,
            userAgent: meta?.userAgent,
          },
          tx,
        );

        return { success: true, message: 'Xóa tài liệu thành công' };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /** What keeps a document from being removed whoever asks: it is the source of something that must be preserved. */
  private async assertRemovable(
    tx: Prisma.TransactionClient,
    id: string,
    caseId: string | null,
  ): Promise<void> {
    const existing = { caseId };
    const registered = await tx.caseAssetVersion.findUnique({
      where: { documentId: id },
    });
    if (await tx.caseDecision.findFirst({ where: { sourceDocumentId: id } }))
      throw new ConflictException('Legal decision source must be preserved');
    if (
      await tx.caseCustodyEvent.findFirst({
        where: { sourceDocumentId: id },
      })
    )
      throw new ConflictException('Custody source receipt must be preserved');
    if (
      await tx.caseDispositionRequest.findFirst({
        where: { receiptDocumentId: id },
      })
    )
      throw new ConflictException(
        'Disposition receipt source must be preserved',
      );
    if (registered)
      throw new ConflictException('Registered original must be preserved');
    if (
      existing.caseId &&
      (await tx.caseEvidenceHold.findFirst({
        where: { caseId: existing.caseId, releasedAt: null },
      }))
    )
      throw new ConflictException('Active hold protects document');
  }

  // ─────────────────────────────────────────────
  // ATTACHMENTS OF A STEP REPORT (processing flow, C4)
  // ─────────────────────────────────────────────
  /**
   * The file a unit attaches to ITS OWN report of a step. A deliberate second write path: it does NOT ask for write on
   * the record (a unit that coordinates has none). WHO may do it is the caller's question, answered from the step
   * (`ProcessingAttachmentsService`), inside the transaction it passes; this writes the row of the record's document
   * store (the record's own foreign key), under the same quota and file-name rules, and the same audit, as `create`.
   */
  async createStepAttachment(
    tx: Prisma.TransactionClient,
    input: {
      parent: { caseId?: string; incidentId?: string; petitionId?: string };
      procStepReportId: string;
      file: {
        filename: string;
        originalname: string;
        mimetype: string;
        size: number;
      };
      actorId: string;
      meta?: { ipAddress?: string; userAgent?: string };
    },
  ) {
    const { parent, file } = input;
    if (
      /[\\/:]/.test(file.filename) ||
      file.filename.includes('\0') ||
      file.filename === '.' ||
      file.filename === '..'
    )
      throw new BadRequestException('Invalid server filename');
    const maxPerEntity = this.maxDocumentsPerEntity();
    if (
      maxPerEntity > 0 &&
      (await tx.document.count({ where: { deletedAt: null, ...parent } })) >=
        maxPerEntity
    )
      throw new BadRequestException(
        `Vượt giới hạn ${maxPerEntity} tài liệu/đối tượng. Xoá tài liệu cũ trước khi tải mới.`,
      );
    const givenName = uploadedFileName(file.originalname);
    const record = await tx.document.create({
      data: {
        title: givenName.slice(0, 255),
        fileName: file.filename,
        originalName: givenName,
        mimeType: file.mimetype,
        size: file.size,
        filePath: path.join(this.uploadDir, file.filename),
        documentType: 'VAN_BAN',
        caseId: parent.caseId ?? null,
        incidentId: parent.incidentId ?? null,
        petitionId: parent.petitionId ?? null,
        procStepReportId: input.procStepReportId,
        uploadedById: input.actorId,
      },
    });
    await this.audit.log(
      {
        userId: input.actorId,
        action: 'DOCUMENT_CREATED',
        subject: 'Document',
        subjectId: record.id,
        metadata: {
          title: record.title,
          originalName: record.originalName,
          size: record.size,
          caseId: record.caseId,
          incidentId: record.incidentId,
          petitionId: record.petitionId,
          procStepReportId: record.procStepReportId,
        },
        ipAddress: input.meta?.ipAddress,
        userAgent: input.meta?.userAgent,
      },
      tx,
    );
    return record;
  }

  /** Soft delete of an attachment of a step report, by the caller's rule; what must be preserved still is. */
  async deleteStepAttachment(
    tx: Prisma.TransactionClient,
    document: {
      id: string;
      caseId: string | null;
      title: string;
      originalName: string;
    },
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    await this.assertRemovable(tx, document.id, document.caseId);
    await tx.document.update({
      where: { id: document.id },
      data: { deletedAt: new Date() },
    });
    await this.audit.log(
      {
        userId: actorId,
        action: 'DOCUMENT_DELETED',
        subject: 'Document',
        subjectId: document.id,
        metadata: {
          title: document.title,
          originalName: document.originalName,
          softDelete: true,
          stepAttachment: true,
        },
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      },
      tx,
    );
  }

  // ─────────────────────────────────────────────
  // FILES OF A WARD ASSIGNMENT REQUEST (result files, issued request slips)
  // ─────────────────────────────────────────────
  /**
   * A result file of a ward assignment request, written by multer to the immutable storage. WHO may add it is the
   * ward module's question (review reach, approved), answered inside the transaction it passes; this writes the row
   * under the store's quota and file-name rules, with the store's audit line.
   */
  async createWardFile(
    tx: Prisma.TransactionClient,
    input: {
      wardAssignmentId: string;
      file: {
        filename: string;
        originalname: string;
        mimetype: string;
        size: number;
        documentType?: string;
      };
      actorId: string;
      meta?: { ipAddress?: string; userAgent?: string };
    },
  ) {
    const { file } = input;
    this.assertServerFileName(file.filename);
    // The count and the insert of one request's files, one transaction at a time: two uploads at once never both
    // pass a quota that has room for one (the request row itself is only share-locked by the caller).
    await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`ward-files:${input.wardAssignmentId}`}))) AS l`;
    const maxPerEntity = this.maxDocumentsPerEntity();
    if (
      maxPerEntity > 0 &&
      (await tx.document.count({
        // The issued slips are not result files: they never take a result file's place.
        where: { deletedAt: null, wardAssignmentId: input.wardAssignmentId, wardSlipOf: null },
      })) >= maxPerEntity
    )
      throw new BadRequestException({
        code: WARD_DOCS_ERROR.FILES_TOO_MANY,
        details: [{ max: maxPerEntity }],
      });
    const givenName = uploadedFileName(file.originalname);
    const record = await tx.document.create({
      data: {
        title: givenName.slice(0, 255),
        fileName: file.filename,
        originalName: givenName,
        mimeType: file.mimetype,
        size: file.size,
        filePath: path.join(this.uploadDir, file.filename),
        documentType: file.documentType ?? 'VAN_BAN',
        wardAssignmentId: input.wardAssignmentId,
        uploadedById: input.actorId,
      },
    });
    await this.audit.log(
      {
        userId: input.actorId,
        action: 'DOCUMENT_CREATED',
        subject: 'Document',
        subjectId: record.id,
        metadata: {
          originalName: record.originalName,
          size: record.size,
          wardAssignmentId: record.wardAssignmentId,
        },
        ipAddress: input.meta?.ipAddress,
        userAgent: input.meta?.userAgent,
      },
      tx,
    );
    return record;
  }

  /**
   * A file the server made (an issued request slip): its bytes written to the immutable storage (never over an
   * existing file), its row linked to the request. Returns the server name too: when the caller's transaction fails
   * afterwards, the caller removes that file (`discardStoredFile`).
   */
  async storeWardGeneratedFile(
    tx: Prisma.TransactionClient,
    input: {
      wardAssignmentId: string;
      buffer: Buffer;
      originalName: string;
      mimeType: string;
      title: string;
      actorId: string;
    },
  ): Promise<{ document: { id: string; fileName: string }; fileName: string }> {
    const fileName = this.generateFileName(input.originalName);
    this.assertServerFileName(fileName);
    fs.mkdirSync(this.uploadDir, { recursive: true });
    // `wx`: fails rather than overwrite (the store never replaces the bytes of a file on record).
    const fullPath = path.join(this.uploadDir, fileName);
    let document: { id: string; fileName: string };
    let created = false;
    try {
      // The descriptor is opened exclusively: a name that exists already is never touched (not even on cleanup).
      const fd = fs.openSync(fullPath, 'wx');
      created = true;
      try {
        fs.writeFileSync(fd, input.buffer);
      } finally {
        fs.closeSync(fd);
      }
      document = await tx.document.create({
        data: {
          title: input.title.slice(0, 255),
          fileName,
          originalName: input.originalName,
          mimeType: input.mimeType,
          size: input.buffer.length,
          filePath: fullPath,
          documentType: 'VAN_BAN',
          wardAssignmentId: input.wardAssignmentId,
          uploadedById: input.actorId,
        },
        select: { id: true, fileName: true },
      });
    } catch (error) {
      // Written here and not on record: the bytes go (the caller only cleans up what this method returned).
      if (created) fs.rmSync(fullPath, { force: true });
      throw error;
    }
    return { document, fileName };
  }

  /** The bytes of a stored file whose row was never committed (the transaction that wrote it failed). */
  discardStoredFile(fileName: string): void {
    if (!fileName || /[\\/:]/.test(fileName) || fileName.includes('\0'))
      return;
    fs.rmSync(path.join(this.uploadDir, fileName), { force: true });
  }

  /** Soft delete of a result file of a ward assignment request, by the ward module's rule; what must be preserved still is. */
  async deleteWardFile(
    tx: Prisma.TransactionClient,
    document: { id: string; originalName: string; wardAssignmentId: string },
    actorId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    await this.assertRemovable(tx, document.id, null);
    await tx.document.update({
      where: { id: document.id },
      data: { deletedAt: new Date() },
    });
    await this.audit.log(
      {
        userId: actorId,
        action: 'DOCUMENT_DELETED',
        subject: 'Document',
        subjectId: document.id,
        metadata: {
          originalName: document.originalName,
          softDelete: true,
          wardAssignmentId: document.wardAssignmentId,
        },
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      },
      tx,
    );
  }

  /**
   * The bytes of a file of a ward assignment request, by the ward module's rule (`authorize` throws to refuse; asked
   * before AND after the bytes are read, so a file removed or a reach lost meanwhile is not served). The bytes are
   * read once, checked against the size on record and served from that snapshot; the download is audited.
   */
  async openWardFile(
    id: string,
    wardAssignmentId: string,
    actor: { userId: string; ipAddress?: string; userAgent?: string },
    authorize: () => Promise<void>,
    /** The SHA-256 the bytes had when they were stored (an issued slip's render), when it is on record. */
    expectedSha256?: string,
  ): Promise<{ stream: Readable; originalName: string; mimeType: string }> {
    const find = () =>
      this.prisma.document.findFirst({
        where: { id, wardAssignmentId, deletedAt: null },
        select: {
          id: true,
          fileName: true,
          originalName: true,
          mimeType: true,
          size: true,
          updatedAt: true,
        },
      });
    await authorize();
    const before = await find();
    if (!before)
      throw new NotFoundException({ code: WARD_DOCS_ERROR.FILE_NOT_FOUND, details: [] });
    let file: Awaited<ReturnType<typeof openEvidenceFile>>;
    try {
      file = await openEvidenceFile(this.uploadDir, before.fileName, expectedSha256);
    } catch {
      throw new ConflictException({ code: WARD_DOCS_ERROR.FILE_UNAVAILABLE, details: [] });
    }
    try {
      const chunks: Buffer[] = [];
      const hash = crypto.createHash('sha256');
      let byteLength = 0;
      for await (const chunk of file.handle.createReadStream({
        start: 0,
        autoClose: false,
      })) {
        chunks.push(chunk as Buffer);
        hash.update(chunk as Buffer);
        byteLength += (chunk as Buffer).length;
      }
      if (hash.digest('hex') !== file.sha256 || byteLength !== before.size)
        throw new ConflictException({ code: WARD_DOCS_ERROR.FILE_UNAVAILABLE, details: [] });
      await authorize();
      const after = await find();
      if (
        !after ||
        after.updatedAt.getTime() !== before.updatedAt.getTime() ||
        after.fileName !== before.fileName
      )
        throw new ConflictException({ code: WARD_DOCS_ERROR.FILE_UNAVAILABLE, details: [] });
      await this.audit.log({
        userId: actor.userId,
        action: 'DOCUMENT_DOWNLOADED',
        subject: 'Document',
        subjectId: id,
        metadata: { sha256: file.sha256, size: byteLength, wardAssignmentId },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
      return {
        stream: Readable.from(Buffer.concat(chunks)),
        originalName: before.originalName,
        mimeType: before.mimeType,
      };
    } finally {
      await file.handle.close();
    }
  }

  private assertServerFileName(name: string): void {
    if (
      /[\\/:]/.test(name) ||
      name.includes('\0') ||
      name === '.' ||
      name === '..'
    )
      throw new BadRequestException('Invalid server filename');
  }

  /** MAX_DOCUMENTS_PER_ENTITY: 0 = no limit; unset or malformed = 50 (fail closed). */
  private maxDocumentsPerEntity(): number {
    const rawMax = process.env.MAX_DOCUMENTS_PER_ENTITY;
    const parsed = rawMax !== undefined ? Number.parseInt(rawMax, 10) : 50;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 50;
  }

  // ─────────────────────────────────────────────
  // DOWNLOAD
  // ─────────────────────────────────────────────
  // Sprint 2 / S2.1: optional `actor` cho audit log. Caller (controller) pass
  // user.id + meta để log "ai download file gì khi nào" — fill gap audit
  // trước đây không track downloads.
  async getDownloadInfo(
    id: string,
    actor?: { userId: string; ipAddress?: string; userAgent?: string },
  ) {
    const record = await this.prisma.document.findFirst({
      where: { id, deletedAt: null },
    });

    if (!record) {
      throw new NotFoundException(`Tài liệu không tồn tại (id: ${id})`);
    }
    if (
      !record.fileName ||
      /[\\/:]/.test(record.fileName) ||
      record.fileName.includes('\0') ||
      record.fileName === '.' ||
      record.fileName === '..'
    )
      throw new BadRequestException('Invalid server filename');
    if (
      await this.prisma.caseAssetVersion.findUnique({
        where: { documentId: id },
      })
    )
      throw new ForbiddenException(
        'Registered original requires verified download hydration',
      );

    const fullPath = path.join(this.uploadDir, record.fileName);

    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('File không tồn tại trên hệ thống');
    }

    if (actor) {
      await this.audit.log({
        userId: actor.userId,
        action: 'DOCUMENT_DOWNLOADED',
        subject: 'Document',
        subjectId: id,
        metadata: {
          fileName: record.originalName,
          mimeType: record.mimeType,
          size: record.size,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }

    return {
      success: true,
      data: {
        filePath: fullPath,
        originalName: record.originalName,
        mimeType: record.mimeType,
      },
    };
  }

  // ─────────────────────────────────────────────
  // STORAGE HELPERS
  // ─────────────────────────────────────────────
  generateFileName(originalName: string): string {
    const timestamp = Date.now();
    // SEC: crypto.randomBytes thay vì Math.random — 128-bit entropy unguessable.
    const random = crypto.randomBytes(8).toString('hex');
    const ext = path.extname(originalName);
    return `${timestamp}-${random}${ext}`;
  }

  getUploadDir(): string {
    return this.uploadDir;
  }
  private async downloadRecord(
    id: string,
    actorId: string,
    dataScope?: DataScope | null,
    stepAttachment?: StepAttachmentRead,
  ) {
    const record = await this.prisma.document.findFirst({
      where: { id, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Document not found');
    if (stepAttachment)
      return {
        record,
        principal: await this.stepAttachmentPrincipal(
          record,
          actorId,
          stepAttachment,
        ),
      };
    const registered = await this.prisma.caseAssetVersion.findUnique({
      where: { documentId: id },
    });
    let principal: DownloadPrincipal;
    if (await this.readsAsReporter(this.prisma, actorId)) {
      const profile = await this.governance.accessProfile(this.prisma, {
        actorId,
      });
      // `getById` below refuses a file outside the petitions this person may read, and any registered item.
      if (registered)
        throw new ForbiddenException(
          'Bạn không có quyền truy cập tài liệu này',
        );
      principal = {
        mode: profile.caseAccessMode,
        revision: profile.caseAccessRevision,
      };
    } else if (registered)
      principal = await this.evidenceGovernance.authorizeDocumentDownload(
        this.prisma,
        record.caseId,
        id,
        { actorId },
      );
    else {
      const access = await this.evidenceGovernance.authorizeLegacyDocumentRead(
        this.prisma,
        id,
        { actorId },
      );
      if (record.caseId && access.caseVisible)
        principal = await this.evidenceGovernance.authorizeDocumentDownload(
          this.prisma,
          record.caseId,
          id,
          { actorId },
        );
      else {
        const profile = await this.governance.accessProfile(this.prisma, {
          actorId,
        });
        if (profile.caseAccessMode !== 'INTERNAL')
          throw new ForbiddenException(
            'Representation bytes require exact approved registered disclosure',
          );
        principal = {
          mode: profile.caseAccessMode,
          revision: profile.caseAccessRevision,
        };
      }
    }
    if (registered)
      await this.evidenceGovernance.authorizeAsset(
        this.prisma,
        registered.caseId,
        registered.id,
        { actorId },
        'download',
      );
    if (!registered) {
      const latest = await this.getById(id, dataScope, actorId);
      if (
        latest.data.updatedAt.getTime() !== record.updatedAt.getTime() ||
        latest.data.fileName !== record.fileName
      )
        throw new ConflictException(
          'Document changed during parent authorization',
        );
    }
    return { record, principal };
  }
  /**
   * Who may have the bytes of an attachment of a step report. The record is opened by the STEP, not by the reader's
   * scope over it, so the two scope questions of the ordinary path (`authorizeLegacyDocumentRead`, `getById`) are
   * replaced by the caller's rule (`authorize`: the step read rule and that the document belongs to a report of that
   * step). Everything else stays: a document of a CASE still passes the evidence governance of the case
   * (`authorizeDocumentDownload`: the access principal, the byte policy, the case's own download capability with its
   * sensitivity and representation rules, a registered original its asset rule); any other needs an INTERNAL
   * principal. The case's SCOPE requirement alone gives way to the step rule (`stepAttachment: { mayReadByStep }`):
   * this is the ONLY place that hands that capability to the evidence governance, and only after `authorize` has
   * passed (the document is a file of a report of that step of that record, and the step rule lets the reader in).
   */
  private async stepAttachmentPrincipal(
    record: {
      id: string;
      caseId: string | null;
      incidentId: string | null;
      petitionId: string | null;
      procStepReportId: string | null;
    },
    actorId: string,
    stepAttachment: StepAttachmentRead,
  ): Promise<DownloadPrincipal> {
    if (!record.procStepReportId)
      throw new NotFoundException('Document not found');
    await stepAttachment.authorize(record);
    if (record.caseId) {
      const principal = await this.evidenceGovernance.authorizeDocumentDownload(
        this.prisma,
        record.caseId,
        record.id,
        { actorId },
        {
          stepAttachment: {
            mayReadByStep: () => stepAttachment.mayReadByStep(),
          },
        },
      );
      const registered = await this.prisma.caseAssetVersion.findUnique({
        where: { documentId: record.id },
      });
      if (registered)
        await this.evidenceGovernance.authorizeAsset(
          this.prisma,
          registered.caseId,
          registered.id,
          { actorId },
          'download',
        );
      return principal;
    }
    const profile = await this.governance.accessProfile(this.prisma, {
      actorId,
    });
    if (profile.caseAccessMode !== 'INTERNAL')
      throw new ForbiddenException(
        'Representation bytes require exact approved registered disclosure',
      );
    return {
      mode: profile.caseAccessMode,
      revision: profile.caseAccessRevision,
    };
  }
  async openDownload(
    id: string,
    actor: { userId: string; ipAddress?: string; userAgent?: string },
    dataScope?: DataScope | null,
    stepAttachment?: StepAttachmentRead,
  ) {
    const { record: before, principal: beforePrincipal } =
      await this.downloadRecord(id, actor.userId, dataScope, stepAttachment);
    const asset = await this.prisma.caseAssetVersion.findUnique({
      where: { documentId: id },
    });
    const file = asset
      ? await this.evidenceGovernance.verifiedAsset(
          asset.caseId,
          asset.id,
          { actorId: actor.userId },
          'download',
        )
      : await openEvidenceFile(this.uploadDir, before.fileName);
    try {
      const chunks: Buffer[] = [];
      const hash = crypto.createHash('sha256');
      let byteLength = 0;
      for await (const chunk of file.handle.createReadStream({
        start: 0,
        autoClose: false,
      })) {
        chunks.push(chunk as Buffer);
        hash.update(chunk as Buffer);
        byteLength += (chunk as Buffer).length;
      }
      if (hash.digest('hex') !== file.sha256 || byteLength !== before.size)
        throw new ConflictException(
          'Document integrity changed during hydration',
        );
      const { record: after, principal: afterPrincipal } =
        await this.downloadRecord(id, actor.userId, dataScope, stepAttachment);
      if (
        after.updatedAt.getTime() !== before.updatedAt.getTime() ||
        after.caseId !== before.caseId ||
        after.incidentId !== before.incidentId ||
        after.petitionId !== before.petitionId ||
        after.fileName !== before.fileName ||
        afterPrincipal.mode !== beforePrincipal.mode ||
        afterPrincipal.revision !== beforePrincipal.revision ||
        afterPrincipal.viaStep !== beforePrincipal.viaStep
      )
        throw new ConflictException('Document authorization snapshot changed');
      if (asset)
        await this.evidenceGovernance.authorizeAsset(
          this.prisma,
          asset.caseId,
          asset.id,
          { actorId: actor.userId },
          'download',
        );
      await this.audit.log({
        userId: actor.userId,
        action: 'DOCUMENT_DOWNLOADED',
        subject: 'Document',
        subjectId: id,
        metadata: {
          assetVersionId: asset?.id ?? null,
          sha256: file.sha256,
          size: byteLength,
          // The case was outside the reader's own scope: a step being worked handed them this file.
          ...(afterPrincipal.viaStep ? { accessVia: 'STEP' } : {}),
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
      // Serve the verified byte snapshot: later in-place disk tamper cannot change these bytes.
      return {
        success: true,
        data: {
          stream: Readable.from(Buffer.concat(chunks)),
          originalName: before.originalName,
          mimeType: before.mimeType,
        },
      };
    } finally {
      await file.handle.close();
    }
  }
}
