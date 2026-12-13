import { CapDoToiPham } from '@prisma/client';
import { IsEnum, ValidateIf } from 'class-validator';

/**
 * The edit of the default gravity ("mức mặc định") of one crime article. `defaultSeverity` is required in the body:
 * a gravity sets it, `null` clears it (the article then suggests nothing, G-12).
 */
export class UpdateCrimeDefaultSeverityDto {
  @ValidateIf((_, value) => value !== null)
  @IsEnum(CapDoToiPham)
  defaultSeverity!: CapDoToiPham | null;
}
