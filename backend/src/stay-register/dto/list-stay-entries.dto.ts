import {
  CapDoToiPham,
  StayAlertLevel,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
  StayReviewPeriod,
  StaySource,
} from '@prisma/client';
import { applyDecorators } from '@nestjs/common';
import { OmitType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  registerDecorator,
  type ValidationArguments,
} from 'class-validator';
import { TheTimKiem } from '../../common/tim-kiem/the-tim-kiem.decorator';
import { IsNgayThat } from '../../common/validators/is-ngay-that.validator';
import {
  STAY_LIMITATION_STATES,
  STAY_MAX_PAGE_SIZE,
  STAY_SORT_FIELDS,
  type StayLimitationState,
} from '../stay-entry-query.service';

/** The most values one filter of the list takes (a pick of teams, officers, articles). */
const MAX_VALUES = 200;
/** The longest id a filter takes: ids are cuid/uuid, far shorter. */
const MAX_ID_LENGTH = 64;

/** `true` / `false` of a query string; anything else is left as it came, for the validation to refuse. */
function booleanOfQuery({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

/** A filter of several values: `?key=a&key=b`, one value is a list of one. */
function manyOfQuery({ value }: { value: unknown }): unknown {
  return value === undefined || Array.isArray(value) ? value : [value];
}

/** A filter of several values out of a fixed set (an enum). */
function ManyOf(values: readonly string[]): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    Transform(manyOfQuery),
    IsArray(),
    ArrayMaxSize(MAX_VALUES),
    IsIn(values, { each: true }),
  );
}

/** A filter of several ids of a chosen value (team, officer, article, directory entry, import batch). */
function ManyIds(): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    Transform(manyOfQuery),
    IsArray(),
    ArrayMaxSize(MAX_VALUES),
    IsString({ each: true }),
    MinLength(1, { each: true }),
    MaxLength(MAX_ID_LENGTH, { each: true }),
  );
}

/** A yes/no filter: `true` keeps the entries that are so, `false` those that are not. */
function YesNo(): PropertyDecorator {
  return applyDecorators(IsOptional(), Transform(booleanOfQuery), IsBoolean());
}

/** A bound of a range of calendar days, `YYYY-MM-DD`, a day that exists; the bound itself is in the range. */
function Day(): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    Matches(/^\d{4}-\d{2}-\d{2}$/),
    IsNgayThat(),
  );
}

/**
 * The end of a range of days, not before its start `fromKey` (a reversed range is a 400, never a silent empty list).
 * Days `YYYY-MM-DD` compare as text; a missing or malformed bound is left to its own checks.
 */
function NotBefore(fromKey: string): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'notBefore',
      target: target.constructor,
      propertyName: propertyName as string,
      options: {
        message: ({ property }) =>
          `${property}: the end of the range is before its start ${fromKey}`,
      },
      validator: {
        validate: (to: unknown, args: ValidationArguments) => {
          const from = (args.object as Record<string, unknown>)[fromKey];
          return (
            typeof from !== 'string' || typeof to !== 'string' || from <= to
          );
        },
      },
    });
  };
}

/**
 * `GET /stay-register/entries`: one register and one kind of record, a page at a time (AC-03), with the filters of
 * AC-06 and the sorting of AC-03/AC-05. Every field is a key of the URL, so the screen keeps the state there (AC-07).
 * Without a status the list shows the ACTIVE entries; without a sort, the nearest limitation date first.
 */
export class ListStayEntriesQueryDto {
  @IsIn(Object.values(StayRegisterKind)) register!: StayRegisterKind;
  @IsIn(Object.values(StayRecordKind)) recordKind!: StayRecordKind;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  /** Rows a page holds (20 unless asked): the screen reads the rows of "Chọn tất cả" 100 at a time. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(STAY_MAX_PAGE_SIZE)
  pageSize?: number;
  /** The "Đã lưu trữ" tab. */
  @IsOptional() @Transform(booleanOfQuery) @IsBoolean() archived?: boolean;
  /** Search tags `key~value`, `*` for every column (so-tam-dinh-chi.khai.ts). */
  @TheTimKiem() tk?: string[];
  /** The entries of one incident only (the register link on the incident's form, BR-39). */
  @IsOptional() @IsString() @MaxLength(64) incidentId?: string;
  /** The entries of one case only (the register link on the case, AC-35). */
  @IsOptional() @IsString() @MaxLength(64) caseId?: string;

  // ── Filters of AC-06 ──
  /** "Trạng thái bản ghi"; replaces the default (ACTIVE). */
  @ManyOf(Object.values(StayEntryStatus)) status?: StayEntryStatus[];
  /** "Mức cảnh báo" (BR-10), computed at query time. */
  @ManyOf(Object.values(StayAlertLevel)) alertLevel?: StayAlertLevel[];
  /** "Còn thời hiệu" / "Đã hết thời hiệu" of the discontinuation register (S-03, AC-97). */
  @ManyOf(STAY_LIMITATION_STATES) limitationState?: StayLimitationState[];
  /** "Phân loại tội phạm". */
  @ManyOf(Object.values(CapDoToiPham)) severity?: CapDoToiPham[];
  /** "Nguồn". */
  @ManyOf(Object.values(StaySource)) source?: StaySource[];
  /** "Điều luật". */
  @ManyIds() crimeId?: string[];
  /** "Đơn vị lưu giữ". */
  @ManyIds() assignedTeamId?: string[];
  /** "Cán bộ quản lý hồ sơ". */
  @ManyIds() custodyOfficerId?: string[];
  /** "Tình trạng hồ sơ". */
  @ManyIds() fileStatusId?: string[];
  /** "Kết quả giải quyết". */
  @ManyIds() resolutionResultId?: string[];
  /** "Lượt nhập". */
  @ManyIds() importBatchId?: string[];
  /** "Đợt cảnh báo": the instants of the alert runs whose summary the reader opened (AC-104). */
  @ManyIds()
  @IsNgayThat({ each: true })
  alertRun?: string[];
  /** "Khoảng ngày QĐ". */
  @Day() decisionDateFrom?: string;
  @Day() @NotBefore('decisionDateFrom') decisionDateTo?: string;
  /** "Khoảng ngày hết thời hiệu". */
  @Day() limitationEndsFrom?: string;
  @Day() @NotBefore('limitationEndsFrom') limitationEndsTo?: string;
  /** "Có/chưa gắn hồ sơ gốc". */
  @YesNo() linked?: boolean;
  /** "Chưa tính được thời hiệu". */
  @YesNo() limitationUncomputed?: boolean;
  /** "Thiếu QĐ". */
  @YesNo() missingDecision?: boolean;
  /** "Thiếu thông tin". */
  @YesNo() missingInfo?: boolean;
  /** "Chưa gán cán bộ hoặc cán bộ đã ngừng". */
  @YesNo() officerMissing?: boolean;
  /** "Chưa có đơn vị lưu giữ". */
  @YesNo() noTeam?: boolean;
  /** "Quá kỳ rà soát" (BR-13, AC-54). */
  @YesNo() reviewOverdue?: boolean;
  /** "Kỳ của lần rà soát gần nhất" (AC-108). */
  @ManyOf(Object.values(StayReviewPeriod))
  lastReviewPeriod?: StayReviewPeriod[];

  // ── Sorting (AC-03, AC-05) ──
  @IsOptional() @IsIn(STAY_SORT_FIELDS) sortBy?: string;
  @IsOptional() @IsIn(['asc', 'desc']) sortOrder?: 'asc' | 'desc';
}

/**
 * `GET /stay-register/entries/list-stats` (AC-04): the filters and search tags of the list, without the page nor the
 * order. The filters the cards stand for (tab, status, alert level, linked) are taken too: each card replaces them, and
 * the two kinds of record count the list as it is filtered now.
 */
export class ListStayStatsQueryDto extends OmitType(ListStayEntriesQueryDto, [
  'page',
  'pageSize',
  'sortBy',
  'sortOrder',
] as const) {}
