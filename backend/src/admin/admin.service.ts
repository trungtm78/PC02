import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TeamsService } from '../teams/teams.service';
import { EnrollmentService } from '../auth/services/enrollment.service';
import { CreateUserDto, UserStatus } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { generateTempPassword } from '../auth/utils/temp-password.util';
import { hashPassword } from '../auth/utils/password-hash.util';
import { getBcryptCost } from '../auth/utils/password-hash.util';
import { canonicalizeVietnamPhone } from '../auth/utils/identifier-classifier';
import {
  UpdateRolePermissionsDto,
  UpdateRoleDto,
} from './dto/update-role-permissions.dto';
import { QueryUsersDto } from './dto/query-users.dto';
import { CreateDataGrantDto } from './dto/create-data-grant.dto';
import { assertGrantable } from './user-data-access.service';
import {
  ROLE_NAMES,
  VAI_TRO_HE_THONG,
} from '../common/constants/role.constants';
import { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { KHOA_TAT_CA, noiVaoWhere } from '../common/tim-kiem/dieu-kien';
import { KHAI_TIM_KIEM_NGUOI_DUNG } from '../common/tim-kiem/khai/nguoi-dung.khai';
import {
  guardCaseAuthority,
  authorityTransaction,
  businessCapabilities,
  businessCredentialInvalidation,
} from './case-authority.guard';

/** `search` cũ → thẻ "tất cả các cột" (mã cán bộ, họ tên, email). */
const THAM_SO_CU_NGUOI_DUNG = { search: KHOA_TAT_CA } as const;

/** Hình "tổ của một người" — khai ĐÚNG như `/auth/me` trả, để cả ứng dụng chỉ có một hình. */
export interface ToCuaCanBo {
  teamId: string;
  teamName: string;
  isLeader: boolean;
  /**
   * Tổ ĐỊA BÀN (công an phường/xã) hay tổ CHỨC NĂNG (tổ công tác trong đơn vị).
   *
   * Đo prod 20/09: 241 cán bộ hoạt động trải trên 207 tổ có người, nhưng 167 tổ trong đó là
   * công an phường/xã mỗi nơi đúng MỘT tài khoản — và trong 47.941 đơn thư, không một tài
   * khoản địa bàn nào từng được giao đơn. Không phân biệt hai loại thì ô chọn cán bộ mọc ra
   * 167 tiêu đề nhóm một người.
   *
   * Suy từ `Team.wardId` (khai từ v0.33), KHÔNG đoán theo tên tổ — tên là thứ sửa được.
   */
  laDiaBan: boolean;
}

/**
 * Gộp `userTeams` (hình của Prisma) thành `teams` (hình của API), rồi bỏ bản thô đi.
 *
 * Trả cả hai là mời người đọc sau này bám vào bản thô, và bản thô lồng thêm một tầng
 * `team` nữa nên mỗi nơi dùng lại phải tự mở — đúng kiểu lặp mà một hình duy nhất tránh được.
 */
export function withTeams<T extends Record<string, unknown>>(
  user: T,
): Omit<T, 'userTeams'> & { teams: ToCuaCanBo[] } {
  const { userTeams, ...phanConLai } = user as T & {
    userTeams?: {
      isLeader: boolean;
      team: { id: string; name: string; wardId?: string | null };
    }[];
  };
  return {
    ...(phanConLai as Omit<T, 'userTeams'>),
    teams: (userTeams ?? []).map((ut) => ({
      teamId: ut.team.id,
      teamName: ut.team.name,
      isLeader: ut.isLeader,
      laDiaBan: ut.team.wardId != null,
    })),
  };
}

@Injectable()
export class AdminService {
  private boTimKiem?: BoTimKiem;

  private get timKiem(): BoTimKiem {
    return (this.boTimKiem ??= new BoTimKiem(
      this.prisma,
      KHAI_TIM_KIEM_NGUOI_DUNG,
      THAM_SO_CU_NGUOI_DUNG,
    ));
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly teamsService: TeamsService,
    private readonly enrollmentService: EnrollmentService,
  ) {}

  // ──────────────────────────────────────────────────────
  // USER MANAGEMENT
  // ──────────────────────────────────────────────────────

  async getUsers(query: QueryUsersDto) {
    const { roleId, status, departmentId, limit = 20, offset = 0 } = query;

    const where: Record<string, unknown> = {};

    // Thẻ tìm kiếm (`tk` + `search` cũ) — bỏ dấu, chọn cột, khoá lạ → 400. Trước đây OR `contains`
    // thường trên năm cột: gõ "nguyen" không ra "Nguyễn".
    noiVaoWhere(where, await this.timKiem.dieuKien(query));
    if (roleId) where.roleId = roleId;
    if (status) where.isActive = status === UserStatus.ACTIVE;
    if (departmentId) where.departmentId = departmentId;

    const [data, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          username: true,
          email: true,
          firstName: true,
          lastName: true,
          workId: true,
          phone: true,
          departmentId: true,
          isActive: true,
          canDispatch: true,
          lastLoginAt: true,
          // Trạng thái khoá — thiếu nó thì màn quản lý KHÔNG hiện được ai đang bị khoá, và nút
          // mở khoá thành ra bấm mù. Thông báo đăng nhập cố ý không nói "đang bị khoá" (chống
          // dò tên đăng nhập), nên đây là chỗ DUY NHẤT nhìn thấy được.
          lockedUntil: true,
          failedLoginAttempts: true,
          createdAt: true,
          updatedAt: true,
          role: { select: { id: true, name: true } },
          // Tổ của cán bộ — ô chọn người trên form gom nhóm theo tổ. Không có nó thì trình
          // duyệt phải hỏi thêm `GET /teams` rồi tự ghép, tức hai lần hỏi và một lần lệch.
          userTeams: {
            select: {
              isLeader: true,
              team: { select: { id: true, name: true, wardId: true } },
            },
          },
        },
        // Accounts made by one import share an instant: the id keeps each on one page.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
      }),
      this.prisma.user.count({ where }),
    ]);

    return { data: data.map(withTeams), total, limit, offset };
  }

  /** Every active account as an option of an officer box. Whole: a page cut short would hide people silently. */
  async getUserOptions() {
    const data = await this.prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        userTeams: {
          select: {
            isLeader: true,
            team: { select: { id: true, name: true, wardId: true } },
          },
        },
      },
      orderBy: { id: 'asc' },
    });
    return { data: data.map(withTeams), total: data.length };
  }

  async getUserById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        email: true,
        firstName: true,
        lastName: true,
        workId: true,
        phone: true,
        departmentId: true,
        isActive: true,
        canDispatch: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        role: { select: { id: true, name: true } },
      },
    });
    if (!user) throw new NotFoundException(`User #${id} không tồn tại`);
    return user;
  }

  /**
   * Core create user logic — reusable bởi cả single create (admin.controller)
   * và bulk import (BulkImportProcessor). Caller chịu trách nhiệm transaction
   * boundary (per autoplan Eng E4).
   *
   * Enrollment link gen LUÔN outside transaction để tránh 25s tx timeout với
   * bulk × 100 user. Caller phải gọi `enrollmentService.generateEnrollmentLink`
   * riêng sau khi tx commit.
   */
  async createUserCore(
    dto: CreateUserDto,
    requesterId: string,
    tx: Prisma.TransactionClient,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ): Promise<{
    id: string;
    username: string;
    email: string | null;
    firstName: string | null;
    lastName: string | null;
    workId: string | null;
    phone: string | null;
    isActive: boolean;
    role: { id: string; name: string };
    createdAt: Date;
  }> {
    await guardCaseAuthority(tx, requesterId, { nextRoleId: dto.roleId });
    // Defensive: workId bắt buộc (DTO validator đã enforce, đây là safety net).
    if (!dto.workId) {
      throw new BadRequestException('Mã cán bộ (workId) là bắt buộc.');
    }

    // v0.27 canonicalize email + phone TRƯỚC duplicate check (đảm bảo case-insensitive
    // và format-insensitive uniqueness). Lưu vào canonicalEmail/canonicalPhone, dùng
    // xuyên suốt phần còn lại của method.
    const canonicalEmail = dto.email?.trim().toLowerCase() || null;
    const canonicalPhone = dto.phone
      ? canonicalizeVietnamPhone(dto.phone.replace(/[\s.-]/g, ''))
      : null;

    // EC-02: duplicate username/email check (dùng canonical email)
    const orClauses: Record<string, unknown>[] = [{ username: dto.username }];
    if (canonicalEmail) orClauses.push({ email: canonicalEmail });
    const existing = await tx.user.findFirst({ where: { OR: orClauses } });
    if (existing) {
      throw new ConflictException(
        existing.username === dto.username
          ? `Username "${dto.username}" đã tồn tại`
          : `Email "${canonicalEmail}" đã tồn tại`,
      );
    }

    const dupWorkId = await tx.user.findFirst({
      where: { workId: dto.workId },
    });
    if (dupWorkId) {
      throw new ConflictException(`Số hiệu ngành "${dto.workId}" đã tồn tại`);
    }

    const role = await tx.role.findUnique({ where: { id: dto.roleId } });
    if (!role) throw new NotFoundException(`Role #${dto.roleId} không tồn tại`);

    // Placeholder bcrypt hash — bcrypt.compare KHÔNG BAO GIỜ match. User phải
    // qua enrollment link để set password thật.
    const placeholderHash = await bcrypt.hash(
      crypto.randomBytes(32).toString('base64'),
      getBcryptCost(),
    );

    const created = await tx.user.create({
      data: {
        username: dto.username,
        email: canonicalEmail,
        passwordHash: placeholderHash,
        mustChangePassword: true,
        firstName: dto.firstName,
        lastName: dto.lastName,
        workId: dto.workId,
        phone: canonicalPhone,
        departmentId: dto.departmentId,
        roleId: dto.roleId,
        isActive: dto.status !== UserStatus.INACTIVE,
        canDispatch: dto.canDispatch ?? false, // v0.32.0.1
      },
      select: {
        id: true,
        username: true,
        email: true,
        firstName: true,
        lastName: true,
        workId: true,
        phone: true,
        isActive: true,
        canDispatch: true, // v0.32.0.1
        role: { select: { id: true, name: true } },
        createdAt: true,
      },
    });

    await this.audit.log(
      {
        userId: requesterId,
        action: 'USER_CREATED',
        subject: 'User',
        subjectId: created.id,
        metadata: {
          createdUsername: created.username,
          email: created.email,
          canDispatch: created.canDispatch, // v0.32.0.1
          enrollmentLinkGenerated: true,
        },
        ...meta,
      },
      tx,
    );

    return created;
  }

  async createUser(
    dto: CreateUserDto,
    requesterId: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    // Magic link enrollment (v0.24.0.0, NIST SP 800-63B compliant).
    // createUserCore extract pattern (autoplan Eng E4) — enrollment outside tx.
    const user = await authorityTransaction(this.prisma, (tx) =>
      this.createUserCore(dto, requesterId, tx, meta),
    );

    const enrollment = await this.enrollmentService.generateEnrollmentLink(
      user.id,
      requesterId,
      undefined,
    );

    return { ...user, enrollment };
  }

  async updateUser(
    id: string,
    dto: UpdateUserDto,
    requesterId: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException(`User #${id} không tồn tại`);

    // v0.27 canonicalize email + phone (nếu provided) cho consistency.
    const canonicalEmail =
      dto.email !== undefined
        ? dto.email?.trim().toLowerCase() || null
        : undefined;
    const canonicalPhone =
      dto.phone !== undefined
        ? dto.phone
          ? canonicalizeVietnamPhone(dto.phone.replace(/[\s.-]/g, ''))
          : null
        : undefined;

    // EC-02: Check uniqueness on change
    if (canonicalEmail && canonicalEmail !== user.email) {
      const dup = await this.prisma.user.findFirst({
        where: { email: canonicalEmail, id: { not: id } },
      });
      if (dup)
        throw new ConflictException(`Email "${canonicalEmail}" đã tồn tại`);
    }
    if (dto.username && dto.username !== user.username) {
      const dup = await this.prisma.user.findFirst({
        where: { username: dto.username, id: { not: id } },
      });
      if (dup)
        throw new ConflictException(`Username "${dto.username}" đã tồn tại`);
    }
    if (dto.workId && dto.workId !== user.workId) {
      const dup = await this.prisma.user.findFirst({
        where: { workId: dto.workId, id: { not: id } },
      });
      if (dup)
        throw new ConflictException(`Số hiệu ngành "${dto.workId}" đã tồn tại`);
    }

    const data: Record<string, unknown> = {
      ...(dto.username && { username: dto.username }),
      ...(canonicalEmail !== undefined && { email: canonicalEmail }),
      ...(dto.firstName !== undefined && { firstName: dto.firstName }),
      ...(dto.lastName !== undefined && { lastName: dto.lastName }),
      ...(dto.workId !== undefined && { workId: dto.workId }),
      ...(canonicalPhone !== undefined && { phone: canonicalPhone }),
      ...(dto.departmentId !== undefined && { departmentId: dto.departmentId }),
      ...(dto.roleId && { roleId: dto.roleId }),
      ...(dto.status !== undefined && {
        isActive: dto.status === UserStatus.ACTIVE,
      }),
    };

    // F1 + C3: admin reset path. Generate temp pw, force change on next login,
    // invalidate any active access tokens (tokenVersion bump).
    let tempPassword: string | undefined;
    if (dto.resetPassword) {
      tempPassword = generateTempPassword(16);
      data.passwordHash = await hashPassword(tempPassword);
      data.refreshTokenHash = null;
      data.mustChangePassword = true;
      data.passwordChangedAt = new Date();
      data.tokenVersion = { increment: 1 };
    }

    if (dto.canDispatch !== undefined) {
      data.canDispatch = dto.canDispatch;
      // tokenVersion already incremented above if reset; otherwise increment here.
      if (data.tokenVersion === undefined) {
        data.tokenVersion = { increment: 1 };
      }
    }

    // H2 + Codex #6: transactional update + audit. For password resets,
    // use updateMany with WHERE tokenVersion=expected as an optimistic lock
    // so concurrent admin resets don't both succeed (which would give two
    // admins different temp passwords, only one of which actually works).
    // v0.30: non-reset branch uses audit.wrapUpdate so audit row carries full
    // before/after snapshot (sanitized — passwordHash etc. stripped by wrapUpdate).
    const expectedVersion = user.tokenVersion;
    // v0.30.0.1 hot-fix: expand select to include ALL editable fields (workId,
    // phone, departmentId) so audit before/after capture diff for those fields.
    // Previously workId edits showed empty diff because both snapshots lacked the field.
    const userSelect = {
      id: true,
      username: true,
      email: true,
      firstName: true,
      lastName: true,
      workId: true,
      phone: true,
      departmentId: true,
      isActive: true,
      canDispatch: true,
      role: { select: { id: true, name: true } },
      updatedAt: true,
    } as const;
    let requiresBusinessEnrollment = false;
    let requiresReauthentication = false;
    const updated = await authorityTransaction(this.prisma, async (tx) => {
      const { target, rolePermissions } = await guardCaseAuthority(
        tx,
        requesterId,
        { targetUserId: id, nextRoleId: dto.roleId },
      );
      if (target!.updatedAt.getTime() !== user.updatedAt.getTime()) {
        throw new ConflictException('Account changed; reload before updating');
      }
      if (dto.roleId && dto.roleId !== target!.roleId) {
        const oldCaps = businessCapabilities(
          rolePermissions.get(target!.roleId) ?? [],
        );
        const newCaps = businessCapabilities(
          rolePermissions.get(dto.roleId) ?? [],
        );
        requiresBusinessEnrollment = [...newCaps].some(
          (cap) => !oldCaps.has(cap),
        );
        requiresReauthentication = oldCaps.size > 0 || newCaps.size > 0;
        if (requiresReauthentication)
          Object.assign(
            data,
            await businessCredentialInvalidation(requiresBusinessEnrollment),
          );
        if (requiresBusinessEnrollment) tempPassword = undefined;
      }
      if (dto.resetPassword && !requiresBusinessEnrollment) {
        const result = await tx.user.updateMany({
          where: { id, tokenVersion: expectedVersion },
          data,
        });
        if (result.count === 0) {
          throw new ConflictException(
            'User vừa được admin khác cập nhật hoặc reset lại — vui lòng tải lại trang và thử lại',
          );
        }
        const u = await tx.user.findUnique({
          where: { id },
          select: userSelect,
        });
        if (!u) {
          throw new NotFoundException(`User #${id} không tồn tại`);
        }
        await this.audit.log(
          {
            userId: requesterId,
            action: 'ADMIN_PASSWORD_RESET',
            subject: 'User',
            subjectId: id,
            metadata: {
              tempPasswordGenerated: true,
              targetUsername: u.username,
            },
            ...meta,
          },
          tx,
        );
        return u;
      }

      // v0.30: non-reset branch — wrapUpdate captures full before/after for diff UI.
      return this.audit.wrapUpdate({
        tx,
        fetchFn: () =>
          tx.user.findUnique({
            where: { id },
            select: userSelect,
          }) as Promise<unknown>,
        updateFn: () =>
          tx.user.update({
            where: { id },
            data,
            select: userSelect,
          }) as unknown as Promise<unknown>,
        action: 'USER_UPDATED',
        subject: 'User',
        subjectId: id,
        userId: requesterId,
        meta,
      }) as unknown as typeof userSelect extends never
        ? never
        : Awaited<ReturnType<typeof tx.user.findUnique>>;
    });

    if (requiresReauthentication)
      return {
        ...updated,
        requiresBusinessEnrollment,
        requiresReauthentication,
      };
    return tempPassword ? { ...updated, tempPassword } : updated;
  }

  async deleteUser(
    id: string,
    requesterId: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException(`User #${id} không tồn tại`);

    // Prevent self-delete
    if (id === requesterId) {
      throw new ForbiddenException(
        'Không thể xóa chính tài khoản đang đăng nhập',
      );
    }

    await authorityTransaction(this.prisma, async (tx) => {
      await guardCaseAuthority(tx, requesterId, { targetUserId: id });
      await tx.user.delete({ where: { id } });
      await this.audit.log(
        {
          userId: requesterId,
          action: 'USER_DELETED',
          subject: 'User',
          subjectId: id,
          metadata: { deletedUsername: user.username },
          ...meta,
        },
        tx,
      );
    });

    return { message: 'Đã xóa người dùng thành công' };
  }

  // ──────────────────────────────────────────────────────
  // ROLE MANAGEMENT
  // ──────────────────────────────────────────────────────

  async getRoles() {
    return this.prisma.role.findMany({
      include: {
        _count: { select: { users: true } },
        permissions: { include: { permission: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async getRoleById(id: string) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: {
        _count: { select: { users: true } },
        permissions: { include: { permission: true } },
      },
    });
    if (!role) throw new NotFoundException(`Role #${id} không tồn tại`);
    return role;
  }

  /** Các cặp (action, subject) của vai trò — nguồn cho ma trận ở màn "Vai trò & phân quyền". */
  async getRolePermissions(id: string) {
    const role = await this.getRoleById(id);
    return role.permissions
      .map(({ permission: p }) => ({ action: p.action, subject: p.subject }))
      .sort(
        (a, b) =>
          a.subject.localeCompare(b.subject) ||
          a.action.localeCompare(b.action),
      );
  }

  async updateRole(id: string, dto: UpdateRoleDto, requesterId: string) {
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException(`Role #${id} không tồn tại`);

    if (dto.name && dto.name !== role.name) {
      // Mã và seed so vai trò theo TÊN (`user.role === ROLE_NAMES.X`): đổi tên là gãy mọi phép so ấy.
      if (VAI_TRO_HE_THONG.includes(role.name)) {
        throw new BadRequestException(
          `Không đổi tên được vai trò hệ thống "${role.name}"`,
        );
      }
      // Chiếm tên hệ thống thì vai trò tự tạo được hưởng mọi đặc quyền mã dành cho tên ấy.
      if (
        VAI_TRO_HE_THONG.some(
          (t) => t.toUpperCase() === dto.name!.toUpperCase(),
        )
      ) {
        throw new ConflictException(
          `Tên "${dto.name}" dành cho vai trò hệ thống`,
        );
      }
      const dup = await this.prisma.role.findFirst({
        where: { name: dto.name, id: { not: id } },
      });
      if (dup) throw new ConflictException(`Tên role "${dto.name}" đã tồn tại`);
    }

    return authorityTransaction(this.prisma, async (tx) => {
      await guardCaseAuthority(tx, requesterId, { roleId: id });
      const sau = await tx.role.update({
        where: { id },
        data: {
          ...(dto.name && { name: dto.name }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
        },
      });
      await this.audit.log(
        {
          userId: requesterId,
          action: 'ROLE_UPDATED',
          subject: 'Role',
          subjectId: id,
          metadata: {
            truoc: { name: role.name, description: role.description },
            sau: {
              name: dto.name ?? role.name,
              description:
                dto.description !== undefined
                  ? dto.description
                  : role.description,
            },
          },
        },
        tx,
      );
      return sau;
    });
  }

  async deleteRole(id: string, requesterId: string) {
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException(`Role #${id} không tồn tại`);
    if (VAI_TRO_HE_THONG.includes(role.name)) {
      throw new BadRequestException(
        `Không xóa được vai trò hệ thống "${role.name}"`,
      );
    }
    // EC-01: Chặn xóa role đang có user
    const userCount = await this.prisma.user.count({ where: { roleId: id } });
    if (userCount > 0) {
      throw new BadRequestException(
        `Không thể xóa role này vì còn ${userCount} người dùng đang sử dụng. Hãy chuyển người dùng sang role khác trước.`,
      );
    }
    await authorityTransaction(this.prisma, async (tx) => {
      await guardCaseAuthority(tx, requesterId, { roleId: id });
      await tx.role.delete({ where: { id } });
      await this.audit.log(
        {
          userId: requesterId,
          action: 'ROLE_DELETED',
          subject: 'Role',
          subjectId: id,
          metadata: { roleName: role.name, description: role.description },
        },
        tx,
      );
    });
    return { message: 'Đã xóa role thành công' };
  }

  // ──────────────────────────────────────────────────────
  // PERMISSION MATRIX (AC-02: áp dụng ngay)
  // ──────────────────────────────────────────────────────

  async updateRolePermissions(
    roleId: string,
    dto: UpdateRolePermissionsDto,
    requesterId: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const role = await this.prisma.role.findUnique({ where: { id: roleId } });
    if (!role) throw new NotFoundException(`Role #${roleId} không tồn tại`);

    const khoa = (p: { action: string; subject: string }) =>
      `${p.action}:${p.subject}`;
    const yeuCau = [
      ...new Map(dto.permissions.map((p) => [khoa(p), p])).values(),
    ];

    // Rỗng = xoá SẠCH quyền — chỉ khi xác nhận rõ (màn cũ tải lỗi từng gửi rỗng mà không ai biết).
    if (yeuCau.length === 0 && !dto.choPhepRong) {
      throw new BadRequestException(
        'Danh sách quyền rỗng sẽ xoá toàn bộ quyền của vai trò — cần xác nhận (choPhepRong)',
      );
    }

    // Chỉ nhận quyền CÓ trong danh mục. Trước đây `upsert` biến mọi cặp gõ sai thành quyền mới.
    const danhMuc = yeuCau.length
      ? await this.prisma.permission.findMany({
          where: {
            OR: yeuCau.map((p) => ({ action: p.action, subject: p.subject })),
          },
        })
      : [];
    const idTheoKhoa = new Map(danhMuc.map((p) => [khoa(p), p.id]));
    const la = yeuCau.filter((p) => !idTheoKhoa.has(khoa(p))).map(khoa);
    if (la.length) {
      throw new BadRequestException(
        `Quyền không có trong danh mục: ${la.join(', ')}`,
      );
    }

    // EC-05: không để mất đường quản trị — vai trò ADMIN, hay chính vai trò của người đang sửa, phải còn
    // quyền xem và sửa người dùng/vai trò; thiếu là không ai (hoặc chính mình) mở lại được màn này.
    const nguoiSua = await this.prisma.user.findUnique({
      where: { id: requesterId },
      select: { roleId: true },
    });
    if (role.name === ROLE_NAMES.ADMIN || nguoiSua?.roleId === roleId) {
      // The administrator role also keeps the role administration: it is what opens the permission screen, where
      // permissions by team are switched OFF again.
      const canGiu =
        role.name === ROLE_NAMES.ADMIN
          ? ['read:User', 'write:User', 'read:Role', 'write:Role']
          : ['read:User', 'write:User'];
      const thieu = canGiu.filter((k) => !idTheoKhoa.has(k));
      if (thieu.length) {
        throw new BadRequestException(
          `Không được bỏ ${thieu.join(', ')} khỏi vai trò này — sẽ mất quyền quản trị phân quyền`,
        );
      }
    }

    let requiresBusinessEnrollment = false;
    let affectedPrincipalCount = 0;
    let requiresReauthentication = false;
    await authorityTransaction(this.prisma, async (tx) => {
      // Khoá dòng vai trò: hai lượt lưu cùng vai trò chạy NỐI TIẾP. Không khoá thì ở READ COMMITTED lượt sau
      // không thấy dòng lượt trước vừa chèn → hai bộ quyền trộn vào nhau, hoặc trùng khoá chính → 500.
      await guardCaseAuthority(tx, requesterId, {
        roleId,
        nextPermissions: yeuCau,
      });
      const truoc = await tx.rolePermission.findMany({
        where: { roleId },
        select: {
          permissionId: true,
          permission: { select: { action: true, subject: true } },
        },
      });
      const khoaTruoc = new Set(truoc.map((r) => khoa(r.permission)));
      const khoaSau = new Set(yeuCau.map(khoa));

      // Dấu phiên bản: bộ client đã tải phải đúng bộ đang có. Lệch = người khác vừa lưu, hoặc client bản cũ.
      const daTai = new Set(dto.truocKhiSua);
      if (
        daTai.size !== khoaTruoc.size ||
        [...khoaTruoc].some((k) => !daTai.has(k))
      ) {
        throw new ConflictException(
          'Phân quyền của vai trò vừa được thay đổi ở nơi khác — tải lại rồi sửa lại',
        );
      }

      // Chỉ bỏ phần bị bỏ, chỉ thêm phần mới: quyền giữ nguyên không mất mốc `assignedAt`.
      const bo = truoc.filter((r) => !khoaSau.has(khoa(r.permission)));
      if (bo.length) {
        await tx.rolePermission.deleteMany({
          where: {
            roleId,
            permissionId: { in: bo.map((r) => r.permissionId) },
          },
        });
      }
      const them = yeuCau.filter((p) => !khoaTruoc.has(khoa(p)));
      if (them.length) {
        await tx.rolePermission.createMany({
          data: them.map((p) => ({
            roleId,
            permissionId: idTheoKhoa.get(khoa(p))!,
          })),
        });
      }
      requiresBusinessEnrollment = them.some(
        (p) => p.subject === 'CaseGovernance',
      );
      requiresReauthentication =
        requiresBusinessEnrollment ||
        bo.some((row) => row.permission.subject === 'CaseGovernance');
      if (requiresReauthentication) {
        const invalidated = await tx.user.updateMany({
          where: { roleId },
          data: await businessCredentialInvalidation(
            requiresBusinessEnrollment,
          ),
        });
        affectedPrincipalCount = invalidated.count;
      }

      await this.audit.log(
        {
          userId: requesterId,
          action: 'ROLE_PERMISSIONS_UPDATED',
          subject: 'Role',
          subjectId: roleId,
          metadata: {
            roleName: role.name,
            truoc: khoaTruoc.size,
            sau: khoaSau.size,
            them: [...khoaSau].filter((k) => !khoaTruoc.has(k)).sort(),
            bo: [...khoaTruoc].filter((k) => !khoaSau.has(k)).sort(),
            requiresBusinessEnrollment,
            requiresReauthentication,
            affectedPrincipalCount,
          },
          ...meta,
        },
        tx,
      );
    });

    const result = await this.getRoleById(roleId);
    return requiresReauthentication
      ? {
          ...result,
          requiresBusinessEnrollment,
          requiresReauthentication,
          affectedPrincipalCount,
        }
      : result;
  }

  async getAllPermissions() {
    return this.prisma.permission.findMany({
      orderBy: [{ subject: 'asc' }, { action: 'asc' }],
    });
  }

  // ──────────────────────────────────────────────────────
  // DATA ACCESS GRANTS
  // ──────────────────────────────────────────────────────

  async createDataAccessGrant(
    dto: CreateDataGrantDto,
    granterId: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    return authorityTransaction(this.prisma, async (tx) => {
      // Without the unit first: a unit that cannot be granted is a wrong request (400), not a missing authority.
      await guardCaseAuthority(tx, granterId, { targetUserId: dto.granteeId });

      // Validate grantee exists
      const grantee = await tx.user.findUnique({
        where: { id: dto.granteeId },
      });
      if (!grantee)
        throw new NotFoundException('Người được cấp quyền không tồn tại');

      // Validate team exists
      const team = await tx.team.findUnique({
        where: { id: dto.teamId },
      });
      if (!team) throw new NotFoundException('Tổ/nhóm không tồn tại');
      await assertGrantable(tx, dto.granteeId, [dto.teamId]);
      await guardCaseAuthority(tx, granterId, {
        targetUserId: dto.granteeId,
        destinationTeamId: dto.teamId,
      });

      // Check granter is leader of the team or an ancestor team
      const granterTeams = await tx.userTeam.findMany({
        where: { userId: granterId, isLeader: true },
        include: { team: true },
      });

      let isAuthorized = false;
      for (const ut of granterTeams) {
        if (ut.teamId === dto.teamId) {
          isAuthorized = true;
          break;
        }
        // Check if team is a descendant of a team the granter leads
        const descendants = await this.teamsService.getDescendantIds(ut.teamId);
        if (descendants.includes(dto.teamId)) {
          isAuthorized = true;
          break;
        }
      }

      // Also allow admin role
      const granterUser = await tx.user.findUnique({
        where: { id: granterId },
        include: { role: true },
      });
      if (granterUser?.role?.name === ROLE_NAMES.ADMIN) isAuthorized = true;

      if (!isAuthorized) {
        throw new ForbiddenException(
          'Bạn không có quyền cấp quyền truy cập cho tổ/nhóm này',
        );
      }

      const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

      const grant = await tx.dataAccessGrant.upsert({
        where: {
          granteeId_teamId_accessLevel: {
            granteeId: dto.granteeId,
            teamId: dto.teamId,
            accessLevel: dto.accessLevel,
          },
        },
        update: { grantedById: granterId, expiresAt },
        create: {
          granteeId: dto.granteeId,
          teamId: dto.teamId,
          accessLevel: dto.accessLevel,
          grantedById: granterId,
          expiresAt,
        },
      });

      await this.audit.log(
        {
          userId: granterId,
          action: 'DATA_GRANT_CREATED',
          subject: 'DataAccessGrant',
          subjectId: grant.id,
          metadata: {
            granteeId: dto.granteeId,
            teamId: dto.teamId,
            accessLevel: dto.accessLevel,
          },
          ...meta,
        },
        tx,
      );

      return grant;
    });
  }

  async revokeDataAccessGrant(
    grantId: string,
    revokerId: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    return authorityTransaction(this.prisma, async (tx) => {
      const grant = await tx.dataAccessGrant.findUnique({
        where: { id: grantId },
      });
      if (!grant) throw new NotFoundException('Quyền truy cập không tồn tại');
      await guardCaseAuthority(tx, revokerId, {
        targetUserId: grant.granteeId,
        destinationTeamId: grant.teamId,
      });

      // Allow revoker if they are the granter or a team leader
      const isGranter = grant.grantedById === revokerId;

      let isLeader = false;
      if (!isGranter) {
        const leaderCheck = await tx.userTeam.findFirst({
          where: { userId: revokerId, teamId: grant.teamId, isLeader: true },
        });
        isLeader = !!leaderCheck;
      }

      // Also allow admin
      const revokerUser = await tx.user.findUnique({
        where: { id: revokerId },
        include: { role: true },
      });
      const isAdmin = revokerUser?.role?.name === ROLE_NAMES.ADMIN;

      if (!isGranter && !isLeader && !isAdmin) {
        throw new ForbiddenException(
          'Bạn không có quyền thu hồi quyền truy cập này',
        );
      }

      await tx.dataAccessGrant.delete({ where: { id: grantId } });

      await this.audit.log(
        {
          userId: revokerId,
          action: 'DATA_GRANT_REVOKED',
          subject: 'DataAccessGrant',
          subjectId: grantId,
          metadata: { granteeId: grant.granteeId, teamId: grant.teamId },
          ...meta,
        },
        tx,
      );

      return { message: 'Thu hồi quyền truy cập thành công' };
    });
  }

  async listDataAccessGrants() {
    return this.prisma.dataAccessGrant.findMany({
      include: {
        grantee: {
          select: { id: true, username: true, firstName: true, lastName: true },
        },
        team: { select: { id: true, name: true, code: true } },
        grantedBy: {
          select: { id: true, username: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ── 2FA Admin Reset ────────────────────────────────────────────────────────
  async adminResetTwoFa(targetUserId: string, adminUserId: string) {
    await authorityTransaction(this.prisma, async (tx) => {
      await guardCaseAuthority(tx, adminUserId, { targetUserId });
      await tx.user.update({
        where: { id: targetUserId },
        data: {
          totpSecret: null,
          totpEnabled: false,
          totpSetupPending: false,
          totpSetupPendingAt: null,
          backupCodes: [],
          backupCodeSalts: [],
          lastTotpCode: null,
          twoFaSetupAt: null,
          tokenVersion: { increment: 1 },
          refreshTokenHash: null,
        },
      });

      await this.audit.log(
        {
          userId: adminUserId,
          action: 'ADMIN_2FA_RESET',
          subject: 'User',
          subjectId: targetUserId,
          metadata: { targetUserId },
        },
        tx,
      );
    });

    return { success: true, message: 'Đã reset 2FA cho user thành công' };
  }

  /**
   * Mở khoá tài khoản bị khoá vì đăng nhập sai nhiều lần.
   *
   * ── Vì sao cần ──
   *
   * Sai 5 lần liên tiếp là khoá 15 phút. Thông báo trả về CỐ Ý giữ nguyên "Invalid credentials"
   * để không lộ rằng tài khoản có tồn tại (chống dò tên đăng nhập) — nên người bị khoá KHÔNG
   * biết mình bị khoá; họ tưởng gõ sai mật khẩu và thử mãi.
   *
   * Trước bản này cả hệ thống KHÔNG có đường mở khoá nào: chờ đủ 15 phút, hoặc vào tận CSDL.
   * Ngày 29/08/2026 chính tài khoản quản trị bị khoá và phải mở bằng SQL trên máy thật.
   *
   * Xoá CẢ HAI: chỉ gỡ mốc khoá mà để bộ đếm ở 5 thì lần gõ sai kế tiếp khoá lại ngay.
   */
  async moKhoaTaiKhoan(targetUserId: string, adminUserId: string) {
    await authorityTransaction(this.prisma, async (tx) => {
      const { target } = await guardCaseAuthority(tx, adminUserId, {
        targetUserId,
      });
      await tx.user.update({
        where: { id: targetUserId },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastFailedLoginAt: null,
        },
      });

      await this.audit.log(
        {
          userId: adminUserId,
          action: 'ADMIN_UNLOCK_ACCOUNT',
          subject: 'User',
          subjectId: targetUserId,
          metadata: { targetUserId, username: target!.username },
        },
        tx,
      );
    });

    return { success: true, message: 'Đã mở khoá tài khoản' };
  }
}
