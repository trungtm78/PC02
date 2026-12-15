import { StayRegisterKind } from '@prisma/client';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * `GET /stay-register/limitation/previous-manual`: the record a dialog that suspends it again is opened on (AC-123).
 * Exactly one of the two ids: the route refuses none and both (`recordOfQuery`).
 */
export class PreviousManualLimitationQueryDto {
  @IsIn(Object.values(StayRegisterKind)) register!: StayRegisterKind;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(64) incidentId?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(64) caseId?: string;
}
