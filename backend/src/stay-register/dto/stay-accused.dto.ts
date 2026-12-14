import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { STAY_ACCUSED_TEXT_MAX } from '../stay-entry.limits';
import { IsDay } from './is-day';

/**
 * One row of the accused list (AC-19). Shapes only, like the cells of the entry: the name being required and the
 * birth year being in range are the rules of the register, answered with their codes.
 */
export class StayAccusedDto {
  /** Present for a person already on the entry; a row without one is a new person. */
  @IsOptional() @IsString() @MaxLength(100) id?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ACCUSED_TEXT_MAX.fullName)
  fullName?: string | null;
  @IsOptional() @IsInt() birthYear?: number | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ACCUSED_TEXT_MAX.prosecutionDecisionNumber)
  prosecutionDecisionNumber?: string | null;
  @IsOptional() @IsDay() prosecutionDecisionDate?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(STAY_ACCUSED_TEXT_MAX.stayDecisionNumber)
  stayDecisionNumber?: string | null;
  @IsOptional() @IsDay() stayDecisionDate?: string | null;
  /** The subject of the entry's case the person is. */
  @IsOptional() @IsString() @MaxLength(100) subjectId?: string | null;
}
