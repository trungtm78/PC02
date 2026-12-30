import { ArrayMaxSize, IsArray, IsString } from 'class-validator';

/** The whole set of units a person may see and update besides their own (SPEC BR-17). `update` implies `view`. */
export class SaveUserDataAccessDto {
  /** The `version` of the GET this set was edited from. */
  @IsString()
  version: string;

  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  view: string[];

  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  update: string[];
}
