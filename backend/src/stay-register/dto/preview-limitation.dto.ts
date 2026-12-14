import { CapDoToiPham } from '@prisma/client';
import { IsIn, IsOptional } from 'class-validator';
import { IsDay } from './create-stay-entry.dto';

/**
 * `POST /stay-register/limitation/preview`: the three cells the limitation is computed from, as the form holds them.
 * Every cell is optional (a form in the middle of being filled): what is missing comes back as the answer
 * ("Chưa đủ dữ liệu để tính"), not as a refusal. Days are calendar days `YYYY-MM-DD`.
 */
export class PreviewLimitationDto {
  @IsOptional()
  @IsIn(Object.values(CapDoToiPham))
  severity?: CapDoToiPham | null;
  @IsOptional() @IsDay() occurredOn?: string | null;
  @IsOptional() @IsDay() receivedOn?: string | null;
}
