import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class StartBackupDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class StartDrillDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  runId?: string;
}

export class DeleteBackupDto {
  @IsString()
  @MaxLength(200)
  confirm!: string;
}

export class ListBackupsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
