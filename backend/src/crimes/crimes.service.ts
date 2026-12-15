import { Injectable, NotFoundException } from '@nestjs/common';
import { CapDoToiPham, Crime } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { QueryCrimesDto } from './dto/query-crimes.dto';
import { abbreviateCrimeName } from './crime-abbreviation';
import { CRIME_DEFAULT_SEVERITY_CHANGED } from './crimes.constants';

/** Who edits, and from where (the audit line carries both). */
export interface CrimeEditActor {
  id: string;
  ipAddress?: string;
  userAgent?: string;
}

/** A crime article as the API returns it: the row plus the abbreviated name the register cell is filled with (AC-14). */
export type CrimeView = Crime & { abbreviation: string };

function toView(crime: Crime): CrimeView {
  return { ...crime, abbreviation: abbreviateCrimeName(crime.name) };
}

@Injectable()
export class CrimesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(query: QueryCrimesDto) {
    const {
      pc02Only = true,
      search,
      chapter,
      isActive = true,
      limit = 500,
      offset = 0,
    } = query;

    const where: Record<string, unknown> = {};
    if (isActive !== undefined) where.isActive = isActive;
    if (chapter) where.chapter = chapter;

    if (search) {
      // Khi tìm kiếm: BỎ lọc PC02 — tìm trên toàn bộ 316 điều để không "gõ đúng nhưng không ra".
      where.OR = [
        { code: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    } else if (pc02Only) {
      where.pc02Relevant = true;
    }

    const [rows, total] = await Promise.all([
      this.prisma.crime.findMany({
        where,
        orderBy: { order: 'asc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.crime.count({ where }),
    ]);

    return { data: rows.map(toView), total, limit, offset };
  }

  async findOne(id: string): Promise<CrimeView> {
    const crime = await this.prisma.crime.findUnique({ where: { id } });
    if (!crime) throw new NotFoundException(`Tội danh #${id} không tồn tại`);
    return toView(crime);
  }

  /**
   * Sets (`CapDoToiPham`) or clears (`null`) the default gravity of a crime article (BR-22, AC-14). Only the article's
   * own row changes: the register entries and incidents that already carry a gravity keep theirs, and only the entries
   * made after the edit are suggested the new value. An edit that changes nothing writes nothing.
   */
  async updateDefaultSeverity(
    id: string,
    defaultSeverity: CapDoToiPham | null,
    actor: CrimeEditActor,
  ): Promise<CrimeView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.crime.findUnique({ where: { id } });
      if (!before) throw new NotFoundException(`Tội danh #${id} không tồn tại`);
      if (before.defaultSeverity === defaultSeverity) return toView(before);

      const after = await tx.crime.update({
        where: { id },
        data: { defaultSeverity },
      });
      await this.audit.log(
        {
          userId: actor.id,
          action: CRIME_DEFAULT_SEVERITY_CHANGED,
          subject: 'Crime',
          subjectId: id,
          metadata: {
            code: before.code,
            from: before.defaultSeverity,
            to: defaultSeverity,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return toView(after);
    });
  }
}
