import {
  IsString,
  IsBoolean,
  IsOptional,
  IsArray,
  IsNotEmpty,
  IsIn,
  IsInt,
  IsDefined,
  Min,
  MaxLength,
  Matches,
  ArrayMinSize,
  ArrayMaxSize,
  ValidateNested,
  ValidateIf,
  registerDecorator,
  ValidationOptions,
  ValidationArguments,
} from 'class-validator';
import { Type } from 'class-transformer';
import { isValidYearStart } from '../period-key.util';

const VALID_DOCUMENT_TYPES = [
  'INCIDENT',
  'CASE',
  'PETITION',
  'PROPOSAL',
  'DELEGATION',
  'EVIDENCE',
  'WARD_ASSIGNMENT',
] as const;

const VALID_RESET_PERIODS = [
  'YEARLY',
  'MONTHLY',
  'WEEKLY',
  'NEVER',
  'MAX_NUMBER',
] as const;

function MinLessThanMax(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'MinLessThanMax',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(_: any, args: ValidationArguments) {
          const obj = args.object as CounterConfigDto;
          return typeof obj.minValue === 'number' &&
            typeof obj.maxValue === 'number'
            ? obj.minValue < obj.maxValue
            : true;
        },
        defaultMessage() {
          return 'minValue must be less than maxValue';
        },
      },
    });
}

/** A day of the year that exists every year (29/02 is refused), checked by `isValidYearStart`. */
function IsYearStart(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'IsYearStart',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(_: unknown, args: ValidationArguments) {
          const obj = args.object as YearStartDto;
          return isValidYearStart({ month: obj.month, day: obj.day });
        },
        defaultMessage() {
          return 'yearStartsOn must be a day that exists every year (month 1-12, 29/02 refused)';
        },
      },
    });
}

export class YearStartDto {
  @IsInt()
  month: number;

  @IsInt()
  @IsYearStart()
  day: number;
}

export class CounterConfigDto {
  @IsString()
  @IsIn(VALID_RESET_PERIODS)
  resetPeriod: string;

  /**
   * YEARLY only: the day the numbering year begins (absent = 1 January). Declared here because the validation pipe
   * refuses unknown keys: without it, saving a template from the admin screen would fail once the key is set.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => YearStartDto)
  yearStartsOn?: YearStartDto;

  @IsInt()
  @Min(1)
  minValue: number;

  @IsInt()
  @Min(1)
  @MinLessThanMax({ message: 'maxValue must be greater than minValue' })
  maxValue: number;

  @IsInt()
  @Min(1)
  padding: number;
}

export class SegmentDto {
  @IsString()
  @IsIn(['LITERAL', 'FORMULA', 'COUNTER'])
  type: string;

  @ValidateIf((o: SegmentDto) => o.type === 'LITERAL')
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  value?: string;

  @ValidateIf((o: SegmentDto) => o.type === 'FORMULA')
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  source?: string;

  @IsOptional()
  @IsString()
  fn?: string;

  @IsOptional()
  @IsString()
  pattern?: string;
}

function HasAtMostOneCounter(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'HasAtMostOneCounter',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(segments: unknown) {
          if (!Array.isArray(segments)) return true;
          return (
            segments.filter(
              (s) => (s as { type?: unknown } | null)?.type === 'COUNTER',
            ).length <= 1
          );
        },
        defaultMessage() {
          return 'segments must contain at most one COUNTER segment';
        },
      },
    });
}

export class CreateTemplateDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, {
    message: 'name must contain at least one non-whitespace character',
  })
  name: string;

  @IsString()
  @IsIn(VALID_DOCUMENT_TYPES)
  documentType: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  separator?: string;

  @IsOptional()
  @IsString()
  inputMode?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SegmentDto)
  @HasAtMostOneCounter()
  segments: SegmentDto[];

  @IsDefined({ message: 'counterConfig is required' })
  @ValidateNested()
  @Type(() => CounterConfigDto)
  counterConfig: CounterConfigDto;
}
