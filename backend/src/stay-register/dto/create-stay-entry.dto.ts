import { CapDoToiPham, StayRecordKind, StayRegisterKind } from '@prisma/client';
import 'reflect-metadata';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { STAY_ACCUSED_MAX, STAY_ENTRY_TEXT_MAX } from '../stay-entry.limits';
import { IsDay } from './is-day';
import { StayAccusedDto } from './stay-accused.dto';

// Every importer of the day validator keeps taking it from here.
export { IsDay };

/**
 * Shapes only. Which cells are required, what makes sense and who may write where are the service's rules, answered
 * with a code the screen translates (`stay-register.codes.ts`). Every cell is optional here so that a blank required
 * cell comes back as `STAY_REQUIRED_FIELD_MISSING` naming it, next to the cell (AC-13), not as a generic 400.
 *
 * Dates are calendar days `YYYY-MM-DD`. `null` empties a cell; a cell left out is not touched (edit).
 */
export class StayEntryFieldsDto {
  @IsOptional() @IsString() @MaxLength(100) crimeId?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.crimeAbbreviation)
  crimeAbbreviation?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.content)
  content?: string | null;
  @IsOptional() @IsDay() receivedOn?: string | null;
  @IsOptional() @IsDay() occurredOn?: string | null;
  @IsOptional()
  @IsIn(Object.values(CapDoToiPham))
  severity?: CapDoToiPham | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.assignmentDecisionNumber)
  assignmentDecisionNumber?: string | null;
  @IsOptional() @IsDay() assignmentDecisionDate?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.prosecutionDecisionNumber)
  prosecutionDecisionNumber?: string | null;
  @IsOptional() @IsDay() prosecutionDecisionDate?: string | null;
  /** The 50-character limit is a rule of the register (AC-79), answered with its own code. */
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.decisionNumber)
  decisionNumber?: string | null;
  @IsOptional() @IsDay() decisionDate?: string | null;
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  @ArrayMaxSize(20)
  reasonCodes?: string[] | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.legalBasisClause)
  legalBasisClause?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.legalBasisContent)
  legalBasisContent?: string | null;
  @IsOptional() @IsString() @MaxLength(100) fileStatusId?: string | null;
  @IsOptional() @IsString() @MaxLength(100) resolutionResultId?: string | null;
  /** "Đơn vị lưu giữ". */
  @IsOptional() @IsString() @MaxLength(100) assignedTeamId?: string | null;
  /** "Cán bộ quản lý hồ sơ". */
  @IsOptional() @IsString() @MaxLength(100) custodyOfficerId?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ENTRY_TEXT_MAX.note)
  note?: string | null;
}

/** `POST /stay-register/entries`: an entry typed by hand (L3). The form has no cell for the record (AC-18). */
export class CreateStayEntryDto extends StayEntryFieldsDto {
  @IsIn(Object.values(StayRegisterKind)) register!: StayRegisterKind;
  @IsIn(Object.values(StayRecordKind)) recordKind!: StayRecordKind;
  /** Sent with every save of the same form: a second save (double F2, a resend after the network dropped) is the first. */
  @IsOptional() @IsString() @MaxLength(100) requestKey?: string | null;
  /** "Vẫn lưu": the person saw the entry that has the same decision and saves anyway (AC-17). */
  @IsOptional() @IsBoolean() confirmDuplicate?: boolean;
  /** The accused of an entry of a case, in order (AC-19): all new people, so no row carries an id. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(STAY_ACCUSED_MAX)
  @ValidateNested({ each: true })
  @Type(() => StayAccusedDto)
  accused?: StayAccusedDto[];
}
