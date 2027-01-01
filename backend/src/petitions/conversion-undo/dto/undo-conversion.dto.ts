import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class UndoConversionDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Lý do hoàn tác phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Lý do hoàn tác là bắt buộc' })
  @MaxLength(500, { message: 'Lý do hoàn tác không được vượt quá 500 ký tự' })
  reason: string;
}
